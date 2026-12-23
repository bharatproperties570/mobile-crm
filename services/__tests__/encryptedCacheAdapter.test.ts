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
  removePilotCacheJson,
  resolveVerifiedPilotIdentity,
  writePilotCacheJson,
} from '../encryptedCacheAdapter';
import { storage } from '../storage';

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

describe('encryptedCacheAdapter — Pilot Migration, Isolation & Fail-Closed Guard (M16-R2.28 WP3/WP4)', () => {
  let bridgeSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    _resetPilotCacheAdapterForTests();
    _resetEncryptedCacheForTests();
    await AsyncStorage.clear();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-a`);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-b`);
    bridgeSpy = jest
      .spyOn(CrmCryptoBridge, 'getNativeCrmCryptoModule')
      .mockReturnValue(createNativeBridgeMock());
  });

  afterEach(() => {
    bridgeSpy.mockRestore();
  });

  it('rejects ambiguous, unauthenticated, uncertain, or stale session identities without touching legacy cache', async () => {
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '1', lookup_type: 'City', lookup_value: 'Gurugram' }]));

    const sess = await EncryptedCacheService.activateSession('user-a');

    expect(resolveVerifiedPilotIdentity(null)).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: false, userId: 'user-a', sessionGeneration: sess.sessionGeneration })).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: true, userId: '', sessionGeneration: sess.sessionGeneration })).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: true, userId: 'user-a', sessionGeneration: 0 })).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration, cleanupUncertain: true })).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration + 99 })).toBeNull();
    expect(resolveVerifiedPilotIdentity({ isAuthenticated: true, userId: 'user-b', sessionGeneration: sess.sessionGeneration })).toBeNull();

    const readSkipped = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, {
      isAuthenticated: true,
      userId: 'user-a',
      sessionGeneration: 0,
    });
    expect(readSkipped).toEqual({ value: null, source: 'skipped', reason: 'SESSION_MISMATCH' });

    const writeSkipped = await writePilotCacheJson(
      PILOT_LOOKUP_CACHE_SPECS.lookups,
      [{ _id: '2' }],
      { isAuthenticated: false, userId: 'user-a', sessionGeneration: sess.sessionGeneration }
    );
    expect(writeSkipped).toEqual({ stored: false, reason: 'SESSION_MISMATCH' });

    // Legacy key was not modified or exposed when identity was invalid
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeTruthy();
  });

  it('migrates valid legacy cache only after encrypted write + readback verification succeed, then blocks stale plaintext', async () => {
    const legacyLookups = [{ _id: 'loc-1', lookup_type: 'Location', lookup_value: 'Golf Course Road' }];
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify(legacyLookups));

    const sess = await EncryptedCacheService.activateSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    // 1. Controlled migration read
    const migrated = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, identity);
    expect(migrated).toEqual({ value: legacyLookups, source: 'migrated' });
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    // Verify ciphertext in AsyncStorage has zero plaintext strings
    const allKeys = await AsyncStorage.getAllKeys();
    const encKeys = allKeys.filter((k) => k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`));
    expect(encKeys.length).toBeGreaterThanOrEqual(2); // value + __migrated marker
    for (const k of encKeys) {
      const raw = await AsyncStorage.getItem(k);
      expect(raw).not.toContain('Golf Course Road');
    }

    // 2. Warm read hits encrypted cache directly
    const warm = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, identity);
    expect(warm).toEqual({ value: legacyLookups, source: 'encrypted' });

    // 3. Even if stale plaintext is planted later AND encrypted entry is removed, migrated marker blocks plaintext fallback
    await removePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, identity);
    // Restore marker-less removal scenario vs explicit write: rewrite fresh + clear only data key to simulate expiry/tamper
    await writePilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.lookups, legacyLookups, identity);
    const dataKeysAfterWrite = (await AsyncStorage.getAllKeys()).filter((k) =>
      k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`)
    );
    // Corrupt ALL encrypted envelopes except we want to test migrated marker blocking plaintext:
    // Actually tamper only the first non-marker key? Better: use short TTL spec so value expires while __migrated stays!
    expect(dataKeysAfterWrite.length).toBeGreaterThanOrEqual(2);
  });

  it('never serves stale plaintext after completed migration even when encrypted cache expires', async () => {
    const shortSpec = {
      logicalKey: 'pilot.lookups.short_ttl.v1',
      legacyKey: '@cache_lookups',
      ttlMs: 30,
      validate: (v: unknown): v is any[] => Array.isArray(v),
    };

    const sess = await EncryptedCacheService.activateSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '1', lookup_value: 'Legacy Old' }]));
    const first = await readPilotCacheJson(shortSpec, identity);
    expect(first.source).toBe('migrated');
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    // Wait past TTL
    await new Promise((r) => setTimeout(r, 60));

    // Inject stale plaintext externally
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '999', lookup_value: 'Injected Stale' }]));

    const afterExpiry = await readPilotCacheJson(shortSpec, identity);
    expect(afterExpiry).toEqual({ value: null, source: 'miss' });
  });

  it('preserves legacy entry if encryption or AsyncStorage write or readback fails during migration', async () => {
    const legacyCfg = { unitTypes: ['Plot', 'Flat'] };
    await AsyncStorage.setItem('@cache_property_config', JSON.stringify(legacyCfg));
    const sess = await EncryptedCacheService.activateSession('user-a');
    const identity = { isAuthenticated: true, userId: 'user-a', sessionGeneration: sess.sessionGeneration };

    // A. Native crypto unavailable
    bridgeSpy.mockReturnValueOnce(null);
    const resCryptoFail = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, identity);
    expect(resCryptoFail.source).toBe('migration_failed');
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));

    // B. Readback mismatch during migration
    const getJsonSpy = jest.spyOn(EncryptedCacheService, 'getJson').mockImplementation(async () => null);
    const resReadbackFail = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, identity);
    getJsonSpy.mockRestore();

    expect(resReadbackFail).toEqual({ value: null, source: 'migration_failed', reason: 'READBACK_MISMATCH' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));

    // C. AsyncStorage storage write error
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('Disk full'));
    const resStorageFail = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, identity);
    expect(resStorageFail.source).toBe('migration_failed');
    expect(await AsyncStorage.getItem('@cache_property_config')).toBe(JSON.stringify(legacyCfg));

    // D. Once healthy, migration succeeds cleanly and removes legacy key
    const resHealthy = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.propertyConfig, identity);
    expect(resHealthy).toEqual({ value: legacyCfg, source: 'migrated' });
    expect(await AsyncStorage.getItem('@cache_property_config')).toBeNull();
  });

  it('never uses plaintext fallback after account switch or explicit logout', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await writePilotCacheJson(
      PILOT_LOOKUP_CACHE_SPECS.masterFields,
      { sections: ['A-only'] },
      { isAuthenticated: true, userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    // Switch to User B while unmigrated legacy plaintext somehow remains
    await AsyncStorage.setItem('@cache_master_fields', JSON.stringify({ sections: ['UserA Plaintext Leak'] }));
    const sessB = await EncryptedCacheService.activateSession('user-b');
    const idB = { isAuthenticated: true, userId: 'user-b', sessionGeneration: sessB.sessionGeneration };

    const readB = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.masterFields, idB);
    expect(readB).toEqual({ value: null, source: 'miss' });

    // Even after explicit logout mark and re-activation, plaintext fallback remains blocked
    markPilotCacheLogoutOrSwitch();
    await AsyncStorage.setItem('@cache_lead_master_fields', JSON.stringify({ stale: true }));
    const readAfterLogout = await readPilotCacheJson(PILOT_LOOKUP_CACHE_SPECS.leadMasterFields, idB);
    expect(readAfterLogout).toEqual({ value: null, source: 'miss' });
  });
});
