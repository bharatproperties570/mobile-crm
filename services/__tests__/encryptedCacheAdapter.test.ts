import crypto from 'crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as CrmCryptoBridge from '../../modules/crm-crypto';
import EncryptedCacheService, {
  ENCRYPTED_CACHE_KEY_PREFIX,
  SECURE_DEK_KEY_PREFIX,
  _resetEncryptedCacheForTests,
} from '../encryptedCache.service';
import {
  PILOT_LOOKUP_CACHE_SPECS,
  _resetPilotCacheAdapterForTests,
  markPilotCacheLogoutOrSwitch,
  readPilotCacheJson,
  verifyDurableLegacyOwnership,
  writePilotCacheJson,
} from '../encryptedCacheAdapter';
import {
  AUTH_ASYNC_DIRTY_KEY,
  AUTH_ASYNC_TX_KEY,
  AUTH_CACHE_DIRTY_KEY,
  AUTH_CACHE_OWNER_KEY,
  AUTH_CREDENTIAL_TX_KEY,
  AUTH_FS_DIRTY_FILENAME,
  AUTH_FS_TX_FILENAME,
  classifySentinelValue,
  isSentinelBlocked,
} from '../authCacheKeys';
import { storage } from '../storage';

const mockFsFiles = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock-docs/',
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: mockFsFiles.has(uri),
    uri,
  })),
  readAsStringAsync: jest.fn(async (uri: string) => {
    if (!mockFsFiles.has(uri)) throw new Error('ENOENT');
    return mockFsFiles.get(uri)!;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockFsFiles.set(uri, String(content));
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFsFiles.delete(uri);
  }),
}));

function createNativeBridgeMock(): CrmCryptoBridge.NativeCrmCryptoModule {
  return {
    encryptAes256Gcm: jest.fn(async (keyB64, ivB64, ptB64, aadB64) => {
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const pt = Buffer.from(ptB64, 'base64');
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      if (aadB64) cipher.setAAD(Buffer.from(aadB64, 'base64'));
      const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
      const tag = cipher.getAuthTag();
      return { ciphertextBase64: ct.toString('base64'), tagBase64: tag.toString('base64') };
    }),
    decryptAes256Gcm: jest.fn(async (keyB64, ivB64, ctB64, tagB64, aadB64) => {
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const ct = Buffer.from(ctB64, 'base64');
      const tag = Buffer.from(tagB64, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      if (aadB64) decipher.setAAD(Buffer.from(aadB64, 'base64'));
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      return pt.toString('base64');
    }),
  };
}

async function seedDurableOwnerSession(userId: string) {
  await storage.setItem('authToken', `jwt-${userId}`);
  await storage.setItem('userData', JSON.stringify({ _id: userId, name: `Agent ${userId}` }));
  await storage.setItem(AUTH_CACHE_OWNER_KEY, userId);
}

describe('encryptedCacheAdapter — Durable Ownership, Atomicity & Isolation (M16-R2.28.1)', () => {
  let bridgeSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    _resetPilotCacheAdapterForTests();
    _resetEncryptedCacheForTests();
    mockFsFiles.clear();
    await AsyncStorage.clear();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    await storage.deleteItem('authToken');
    await storage.deleteItem('refreshToken');
    await storage.deleteItem('userData');
    await storage.deleteItem(AUTH_CACHE_OWNER_KEY);
    await storage.deleteItem(AUTH_CACHE_DIRTY_KEY);
    await storage.deleteItem(AUTH_CREDENTIAL_TX_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-a`);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-b`);
    bridgeSpy = jest
      .spyOn(CrmCryptoBridge, 'getNativeCrmCryptoModule')
      .mockReturnValue(createNativeBridgeMock());
  });

  afterEach(() => {
    bridgeSpy.mockRestore();
  });

  it('rejects missing, malformed, stale, dirty, or cross-user ownership metadata without exposing legacy data', async () => {
    const legacy = [{ _id: '1', lookup_type: 'City', lookup_value: 'Previous User City' }];
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify(legacy));

    const sessA = await EncryptedCacheService.activateSession('user-a');
    const idA = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sessA.sessionGeneration };

    // 1. Missing all durable owner/auth records
    let res = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
    expect(res).toEqual({ value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' });

    // 2. authToken + userData exist, but AUTH_CACHE_OWNER_KEY missing
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a' }));
    res = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
    expect(res).toEqual({ value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' });

    // 3. Malformed owner values (whitespace, invalid chars, JSON string, mismatch)
    for (const badOwner of [' user-a ', 'user-a/../evil', '{"uid":"user-a"}', 'user-b']) {
      await storage.setItem(AUTH_CACHE_OWNER_KEY, badOwner);
      res = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
      expect(res).toEqual({ value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' });
    }

    // 4. Malformed userData or missing authToken
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await storage.setItem('userData', '{not-json');
    res = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
    expect(res).toEqual({ value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' });

    await storage.setItem('userData', JSON.stringify({ _id: 'user-b' }));
    res = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
    expect(res).toEqual({ value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' });

    // 5. Dirty or TX sentinels across SecureStore / AsyncStorage / FileSystem reject migration
    await seedDurableOwnerSession('user-a');
    await storage.setItem(AUTH_CACHE_DIRTY_KEY, '1');
    expect(await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA)).toEqual({
      value: null,
      source: 'ownership_rejected',
      reason: 'OWNERSHIP_UNVERIFIED',
    });
    await storage.deleteItem(AUTH_CACHE_DIRTY_KEY);

    mockFsFiles.set(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`, '1');
    expect(await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA)).toEqual({
      value: null,
      source: 'ownership_rejected',
      reason: 'OWNERSHIP_UNVERIFIED',
    });
    mockFsFiles.delete(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`);

    mockFsFiles.set(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`, '1');
    expect(await verifyDurableLegacyOwnership({ userId: 'user-a', sessionGeneration: sessA.sessionGeneration })).toEqual({
      ok: false,
      reason: 'DIRTY_OR_TX_PENDING',
    });
  });

  it('migrates only when durable ownership matches strictly, preserves warm encrypted reads, and blocks stale plaintext', async () => {
    const legacyLookups = [{ _id: 'loc-1', lookup_type: 'Location', lookup_value: 'Golf Course Road' }];
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify(legacyLookups));

    const sess = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    const migrated = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, identity);
    expect(migrated).toEqual({ value: legacyLookups, source: 'migrated' });
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    // Verify encrypted cache warm read hits directly without plaintext
    const warm = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, identity);
    expect(warm).toEqual({ value: legacyLookups, source: 'encrypted' });

    const allKeys = await AsyncStorage.getAllKeys();
    const encKeys = allKeys.filter((k) => k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`));
    expect(encKeys.length).toBeGreaterThanOrEqual(2);
    for (const k of encKeys) {
      expect((await AsyncStorage.getItem(k)) || '').not.toContain('Golf Course Road');
    }
  });

  it('never serves stale plaintext after completed migration even when encrypted cache expires', async () => {
    const shortSpec = {
      logicalKey: 'pilot.lookups.short_ttl.v1',
      legacyKey: '@cache_lookups',
      ttlMs: 30,
      validate: (v: unknown): v is any[] => Array.isArray(v),
    };

    const sess = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '1', lookup_value: 'Legacy Old' }]));
    const first = await readPilotCacheJson(shortSpec, identity);
    expect(first.source).toBe('migrated');
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    await new Promise((r) => setTimeout(r, 60));
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '999', lookup_value: 'Injected Stale' }]));

    const afterExpiry = await readPilotCacheJson(shortSpec, identity);
    expect(afterExpiry).toEqual({ value: null, source: 'miss' });
  });

  it('handles marker persistence failure, interrupted migration restart, and legacy delete failure safely', async () => {
    const legacyCfg = { unitTypes: ['Plot', 'Flat'] };
    await AsyncStorage.setItem('@cache_property_config', JSON.stringify(legacyCfg));
    const sess = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    // A. Marker persistence failure (2nd setJson call during migration) -> rolls back data key & keeps legacy intact
    const origSetJson = EncryptedCacheService.setJson;
    let setCalls = 0;
    const setSpy = jest.spyOn(EncryptedCacheService, 'setJson').mockImplementation(async (...args) => {
      setCalls += 1;
      if (setCalls === 2) {
        return { stored: false, reason: 'STORAGE_FAILURE' };
      }
      return origSetJson.apply(EncryptedCacheService, args as any);
    });

    const markerFailRes = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, identity);
    setSpy.mockRestore();

    expect(markerFailRes).toEqual({ value: null, source: 'migration_failed', reason: 'STORAGE_FAILURE' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));
    expect(await EncryptedCacheService.getJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig.logicalKey, identity)).toBeNull();

    // B. Simulated restart after interrupted migration -> recovers & completes migration cleanly
    await EncryptedCacheService.deactivateSession();
    const restartedSess = await EncryptedCacheService.activateSession('user-a');
    const restartedIdentity = {
      isAuthenticated: true,
      userId: 'user-a',
      sessionGeneration: restartedSess.sessionGeneration,
    };

    // Simulate legacy deletion failure on Step 7
    (AsyncStorage.removeItem as jest.Mock).mockRejectedValueOnce(new Error('IO remove error'));
    const delFailRes = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, restartedIdentity);
    // Returns authenticated decrypted readback and arms marker so legacy cannot be reused
    expect(delFailRes).toEqual({ value: legacyCfg, source: 'migrated' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));

    // Advance clock past 24h TTL without tampering AAD-bound envelope JSON
    const futureNow = Date.now() + 25 * 60 * 60 * 1000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(futureNow);
    const postExpiry = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, restartedIdentity);
    nowSpy.mockRestore();
    expect(postExpiry).toEqual({ value: null, source: 'miss' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBeNull();
  });

  it('aborts migration without exposing or deleting legacy data if account switches or logout occurs mid-flight', async () => {
    const legacy = [{ _id: '1', lookup_value: 'User A Confidential' }];
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify(legacy));
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const idA = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sessA.sessionGeneration };

    // Account switch in the middle of Step 3 (setJson)
    const origSetJson = EncryptedCacheService.setJson;
    const switchSpy = jest.spyOn(EncryptedCacheService, 'setJson').mockImplementationOnce(async (...args) => {
      const result = await origSetJson.apply(EncryptedCacheService, args as any);
      await EncryptedCacheService.activateSession('user-b');
      await seedDurableOwnerSession('user-b');
      return result;
    });

    const switchRes = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, idA);
    switchSpy.mockRestore();
    expect(switchRes).toEqual({ value: null, source: 'skipped', reason: 'SESSION_MISMATCH' });
    expect(await AsyncStorage.getItem('@cache_lookups')).toBe(JSON.stringify(legacy));

    // Re-seed User A on another key and simulate logout mid-flight (deactivateSession during setJson)
    _resetPilotCacheAdapterForTests();
    const legacyCfg = { unitTypes: ['Plot'] };
    await AsyncStorage.setItem('@cache_property_config', JSON.stringify(legacyCfg));
    const sessA2 = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const idA2 = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sessA2.sessionGeneration };

    const logoutSpy = jest.spyOn(EncryptedCacheService, 'setJson').mockImplementationOnce(async (...args) => {
      const result = await origSetJson.apply(EncryptedCacheService, args as any);
      await EncryptedCacheService.deactivateSession();
      await storage.deleteItem('authToken');
      return result;
    });

    const logoutRes = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, idA2);
    logoutSpy.mockRestore();
    expect(logoutRes).toEqual({ value: null, source: 'skipped', reason: 'SESSION_MISMATCH' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));
  });

  it('never uses plaintext fallback after account switch or explicit logout', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    await writePilotCacheJson(
      PILOT_LOOKUP_CACHE_SPECS.masterFields,
      { sections: ['A-only'] },
      { isAuthenticated: true, userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    await AsyncStorage.setItem('@cache_master_fields', JSON.stringify({ sections: ['UserA Plaintext Leak'] }));
    const sessB = await EncryptedCacheService.activateSession('user-b');
    await seedDurableOwnerSession('user-b');
    const idB = { isAuthenticated: true, userId: 'user-b', sessionGeneration: sessB.sessionGeneration };

    const readB = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, idB);
    expect(readB).toEqual({ value: null, source: 'miss' });

    markPilotCacheLogoutOrSwitch();
    await AsyncStorage.setItem('@cache_lead_master_fields', JSON.stringify({ stale: true }));
    const readAfterLogout = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.leadMasterFields, idB);
    expect(readAfterLogout).toEqual({ value: null, source: 'miss' });
  });

  it('strictly validates all six sentinel sources against malformed, pending, and unreadable values (M16-R2.29 WP1)', async () => {
    expect(classifySentinelValue(null)).toBe('clear');
    expect(classifySentinelValue('1')).toBe('pending');
    expect(classifySentinelValue('__READ_ERROR__')).toBe('unreadable');
    for (const bad of ['', '0', 'false', 'true', ' 1 ', 'corrupt', undefined, 1, {}]) {
      expect(classifySentinelValue(bad)).toBe('malformed');
      expect(isSentinelBlocked(bad)).toBe(true);
    }
    expect(isSentinelBlocked(null)).toBe(false);

    const sessA = await EncryptedCacheService.activateSession('user-a');
    await seedDurableOwnerSession('user-a');
    const identity = { userId: 'user-a', sessionGeneration: sessA.sessionGeneration };
    expect(await verifyDurableLegacyOwnership(identity)).toEqual({ ok: true });

    const cases: Array<{ name: string; set: (v: string) => Promise<void>; clear: () => Promise<void> }> = [
      {
        name: 'SecureStore dirty',
        set: (v) => storage.setItem(AUTH_CACHE_DIRTY_KEY, v),
        clear: () => storage.deleteItem(AUTH_CACHE_DIRTY_KEY),
      },
      {
        name: 'AsyncStorage dirty',
        set: (v) => AsyncStorage.setItem(AUTH_ASYNC_DIRTY_KEY, v),
        clear: () => AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY),
      },
      {
        name: 'FS dirty',
        set: async (v) => { mockFsFiles.set(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`, v); },
        clear: async () => { mockFsFiles.delete(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`); },
      },
      {
        name: 'SecureStore tx',
        set: (v) => storage.setItem(AUTH_CREDENTIAL_TX_KEY, v),
        clear: () => storage.deleteItem(AUTH_CREDENTIAL_TX_KEY),
      },
      {
        name: 'AsyncStorage tx',
        set: (v) => AsyncStorage.setItem(AUTH_ASYNC_TX_KEY, v),
        clear: () => AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY),
      },
      {
        name: 'FS tx',
        set: async (v) => { mockFsFiles.set(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`, v); },
        clear: async () => { mockFsFiles.delete(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`); },
      },
    ];

    const baseAsyncGetImpl = (AsyncStorage.getItem as jest.Mock).getMockImplementation();
    for (const c of cases) {
      for (const badVal of ['0', 'false', '', ' 1 ', '__READ_ERROR__', '1']) {
        await c.set(badVal);
        // Official AsyncStorage Jest mock coerces '' -> null on read; stub exact '' return to test production validation
        const isAsyncEmpty =
          badVal === '' && (c.name === 'AsyncStorage dirty' || c.name === 'AsyncStorage tx');
        const targetKey = c.name === 'AsyncStorage dirty' ? AUTH_ASYNC_DIRTY_KEY : AUTH_ASYNC_TX_KEY;
        if (isAsyncEmpty) {
          (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) =>
            k === targetKey ? '' : baseAsyncGetImpl ? baseAsyncGetImpl(k) : null
          );
        }
        try {
          const res = await verifyDurableLegacyOwnership(identity);
          expect({ source: c.name, badVal, res }).toEqual({
            source: c.name,
            badVal,
            res: { ok: false, reason: 'DIRTY_OR_TX_PENDING' },
          });
        } finally {
          if (isAsyncEmpty && baseAsyncGetImpl) {
            (AsyncStorage.getItem as jest.Mock).mockImplementation(baseAsyncGetImpl);
          }
        }
      }
      await c.clear();
    }

    expect(await verifyDurableLegacyOwnership(identity)).toEqual({ ok: true });
  });
});
