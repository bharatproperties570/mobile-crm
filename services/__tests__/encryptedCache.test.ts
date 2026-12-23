import crypto from 'crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as CrmCryptoBridge from '../../modules/crm-crypto';
import { storage } from '../storage';
import EncryptedCacheService, {
  ENCRYPTED_CACHE_INDEX_PREFIX,
  ENCRYPTED_CACHE_KEY_PREFIX,
  MAX_USER_ENCRYPTED_CACHE_BYTES,
  SECURE_DEK_KEY_PREFIX,
  _resetEncryptedCacheForTests,
  buildSecureDekStorageKey,
  getActiveEncryptedCacheSessionInfo,
} from '../encryptedCache.service';
import {
  MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES,
  decodeBase64Strict,
  encodeBase64,
} from '../crypto/nativeAesGcm';

function createNativeBridgeMock(hooks?: {
  onEncrypt?: () => Promise<void> | void;
  onDecrypt?: () => Promise<void> | void;
}): CrmCryptoBridge.NativeCrmCryptoModule {
  return {
    encryptAes256Gcm: jest.fn(async (keyB64, ivB64, ptB64, aadB64) => {
      if (hooks?.onEncrypt) {
        await hooks.onEncrypt();
      }
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const pt = Buffer.from(ptB64, 'base64');
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      if (aadB64) {
        cipher.setAAD(Buffer.from(aadB64, 'base64'));
      }
      const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
      const tag = cipher.getAuthTag();
      return {
        ciphertextBase64: ct.toString('base64'),
        tagBase64: tag.toString('base64'),
      };
    }),
    decryptAes256Gcm: jest.fn(async (keyB64, ivB64, ctB64, tagB64, aadB64) => {
      if (hooks?.onDecrypt) {
        await hooks.onDecrypt();
      }
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const ct = Buffer.from(ctB64, 'base64');
      const tag = Buffer.from(tagB64, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      if (aadB64) {
        decipher.setAAD(Buffer.from(aadB64, 'base64'));
      }
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      return pt.toString('base64');
    }),
  };
}

describe('EncryptedCacheService lifecycle, tamper, race & LRU tests (M16-R2.27-P1 WP2/WP4)', () => {
  let bridgeSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    _resetEncryptedCacheForTests();
    await AsyncStorage.clear();
    const allKeys = await AsyncStorage.getAllKeys();
    if (allKeys.length > 0) await AsyncStorage.multiRemove(allKeys);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-a`);
    await storage.deleteItem(`${SECURE_DEK_KEY_PREFIX}user-b`);
    bridgeSpy = jest
      .spyOn(CrmCryptoBridge, 'getNativeCrmCryptoModule')
      .mockReturnValue(createNativeBridgeMock());
  });

  afterEach(() => {
    bridgeSpy.mockRestore();
  });

  it('encrypts CRM payloads at rest with no plaintext leakage and binds strictly to user/generation/kid', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    expect(sessA.sessionGeneration).toBeGreaterThan(0);
    expect(sessA.kid).toMatch(/^dek_/);

    const secretContact = {
      _id: 'c-101',
      name: 'Priya Sharma',
      mobile: '9876543210',
      email: 'priya@bharatproperties.co',
    };

    const setRes = await EncryptedCacheService.setJson('contact_detail:c-101', secretContact, {
      userId: 'user-a',
      sessionGeneration: sessA.sessionGeneration,
    });
    expect(setRes).toEqual({ stored: true });

    // Confirm raw AsyncStorage has zero plaintext PII or entity key leakage
    const allKeys = await AsyncStorage.getAllKeys();
    const dataKeys = allKeys.filter((k) => k.startsWith(ENCRYPTED_CACHE_KEY_PREFIX));
    expect(dataKeys).toHaveLength(1);
    expect(dataKeys[0]).toContain(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`);
    expect(dataKeys[0]).not.toContain('contact_detail');
    expect(dataKeys[0]).not.toContain('c-101');

    const rawDiskValue = await AsyncStorage.getItem(dataKeys[0]);
    expect(rawDiskValue).toBeTruthy();
    expect(rawDiskValue).not.toContain('9876543210');
    expect(rawDiskValue).not.toContain('Priya');
    expect(rawDiskValue).not.toContain('priya@bharatproperties.co');

    // Authorized read succeeds
    const loaded = await EncryptedCacheService.getJson<typeof secretContact>('contact_detail:c-101', {
      userId: 'user-a',
      sessionGeneration: sessA.sessionGeneration,
    });
    expect(loaded).toEqual(secretContact);

    // Wrong generation or wrong user identity rejected without returning plaintext
    expect(
      await EncryptedCacheService.getJson('contact_detail:c-101', {
        userId: 'user-a',
        sessionGeneration: sessA.sessionGeneration + 99,
      })
    ).toBeNull();
    expect(
      await EncryptedCacheService.getJson('contact_detail:c-101', {
        userId: 'user-b',
        sessionGeneration: sessA.sessionGeneration,
      })
    ).toBeNull();
  });

  it('prevents cross-account ciphertext transplantation via AAD userId binding and self-heals tampered entries', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await EncryptedCacheService.setJson(
      'lead:l-1',
      { leadPhone: '9811112222' },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    const keysA = (await AsyncStorage.getAllKeys()).filter((k) =>
      k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`)
    );
    const envelopeA = JSON.parse((await AsyncStorage.getItem(keysA[0]))!);

    // Tamper tag in place -> getJson fails closed (null) and deletes corrupted entry
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const badTag = decodeBase64Strict(envelopeA.tag);
    badTag[0] ^= 0x0f;
    await AsyncStorage.setItem(keysA[0], JSON.stringify({ ...envelopeA, tag: encodeBase64(badTag) }));

    const tamperedRead = await EncryptedCacheService.getJson('lead:l-1', {
      userId: 'user-a',
      sessionGeneration: sessA.sessionGeneration,
    });
    expect(tamperedRead).toBeNull();
    expect(await AsyncStorage.getItem(keysA[0])).toBeNull();

    // Activate User B and attempt cross-account ciphertext copy under User B's storage key (even with kid updated)
    await EncryptedCacheService.setJson(
      'lead:l-1',
      { leadPhone: '9811112222' },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );
    const envARaw = (await AsyncStorage.getItem(keysA[0]))!;
    const sessB = await EncryptedCacheService.activateSession('user-b');
    await EncryptedCacheService.setJson(
      'lead:l-1',
      { leadPhone: '0000000000' },
      { userId: 'user-b', sessionGeneration: sessB.sessionGeneration }
    );
    const keysB = (await AsyncStorage.getAllKeys()).filter((k) =>
      k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-b_`)
    );
    const envAObj = JSON.parse(envARaw);
    await AsyncStorage.setItem(keysB[0], JSON.stringify({ ...envAObj, kid: sessB.kid }));

    const crossRead = await EncryptedCacheService.getJson('lead:l-1', {
      userId: 'user-b',
      sessionGeneration: sessB.sessionGeneration,
    });
    expect(crossRead).toBeNull();
    expect(await AsyncStorage.getItem(keysB[0])).toBeNull();
    warnSpy.mockRestore();
  });

  it('aborts in-flight encrypt on logout/account-switch without committing ciphertext to AsyncStorage', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');

    let releaseEncrypt!: () => void;
    let enteredEncrypt!: () => void;
    const encryptGate = new Promise<void>((res) => {
      releaseEncrypt = res;
    });
    const encryptStarted = new Promise<void>((res) => {
      enteredEncrypt = res;
    });

    bridgeSpy.mockReturnValue(
      createNativeBridgeMock({
        onEncrypt: async () => {
          enteredEncrypt();
          await encryptGate;
        },
      })
    );

    const writePromise = EncryptedCacheService.setJson(
      'deal:d-9',
      { amount: 9500000 },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    await encryptStarted;
    // Logout / switch occurs while encryption is in-flight
    const deactivatePromise = EncryptedCacheService.deactivateSession();
    expect(getActiveEncryptedCacheSessionInfo()).toBeNull();

    releaseEncrypt();
    const [writeRes] = await Promise.all([writePromise, deactivatePromise]);
    expect(writeRes).toEqual({ stored: false, reason: 'SESSION_MISMATCH' });

    const remainingDataKeys = (await AsyncStorage.getAllKeys()).filter((k) =>
      k.startsWith(ENCRYPTED_CACHE_KEY_PREFIX)
    );
    expect(remainingDataKeys).toEqual([]);
  });

  it('discards plaintext if logout occurs mid-decrypt (after native decrypt resolves)', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await EncryptedCacheService.setJson(
      'contact:c-5',
      { phone: '9822223333' },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    let releaseDecrypt!: () => void;
    let enteredDecrypt!: () => void;
    const decryptGate = new Promise<void>((res) => {
      releaseDecrypt = res;
    });
    const decryptStarted = new Promise<void>((res) => {
      enteredDecrypt = res;
    });

    bridgeSpy.mockReturnValue(
      createNativeBridgeMock({
        onDecrypt: async () => {
          enteredDecrypt();
          await decryptGate;
        },
      })
    );

    const readPromise = EncryptedCacheService.getJson('contact:c-5', {
      userId: 'user-a',
      sessionGeneration: sessA.sessionGeneration,
    });
    await decryptStarted;

    // Logout synchronously invalidates session before decrypt returns
    const deactivatePromise = EncryptedCacheService.deactivateSession();
    releaseDecrypt();

    const [readVal] = await Promise.all([readPromise, deactivatePromise]);
    expect(readVal).toBeNull();
  });

  it('handles key rotation, aborts stale writes across rotation, and purges orphaned entries on missing DEK', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await EncryptedCacheService.setJson(
      'lead:old',
      { name: 'Old Lead' },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    // Concurrent rotation completes cleanly and purges old-kid ciphertext
    const rotated = await EncryptedCacheService.rotateAccountKey({
      userId: 'user-a',
      sessionGeneration: sessA.sessionGeneration,
    });
    expect(rotated.kid).not.toBe(sessA.kid);
    expect(
      await EncryptedCacheService.getJson('lead:old', {
        userId: 'user-a',
        sessionGeneration: sessA.sessionGeneration,
      })
    ).toBeNull();

    // Write something under new kid, then simulate SecureStore DEK deletion/loss before app restart
    await EncryptedCacheService.setJson(
      'lead:new',
      { name: 'Before Keystore Reset' },
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );
    await storage.deleteItem(buildSecureDekStorageKey('user-a'));

    // Re-activating session after missing DEK purges orphaned ciphertext cleanly & provisions fresh DEK
    const reactivated = await EncryptedCacheService.activateSession('user-a');
    expect(reactivated.kid).not.toBe(rotated.kid);
    expect(
      await EncryptedCacheService.getJson('lead:new', {
        userId: 'user-a',
        sessionGeneration: reactivated.sessionGeneration,
      })
    ).toBeNull();

    // Stale write in-flight across rotation aborts with SESSION_MISMATCH
    let releaseEncrypt!: () => void;
    let enteredEncrypt!: () => void;
    const encryptGate = new Promise<void>((res) => {
      releaseEncrypt = res;
    });
    const encryptStarted = new Promise<void>((res) => {
      enteredEncrypt = res;
    });

    bridgeSpy.mockReturnValue(
      createNativeBridgeMock({
        onEncrypt: async () => {
          enteredEncrypt();
          await encryptGate;
        },
      })
    );

    const staleWrite = EncryptedCacheService.setJson(
      'lead:race',
      { name: 'Stale' },
      { userId: 'user-a', sessionGeneration: reactivated.sessionGeneration }
    );
    await encryptStarted;
    const rotPromise = EncryptedCacheService.rotateAccountKey({
      userId: 'user-a',
      sessionGeneration: reactivated.sessionGeneration,
    });
    releaseEncrypt();
    const [staleRes] = await Promise.all([staleWrite, rotPromise]);
    expect(staleRes).toEqual({ stored: false, reason: 'SESSION_MISMATCH' });
  });

  it('enforces concurrent key writes, payload ceiling (> 512 KB), and LRU budget eviction', async () => {
    const sessA = await EncryptedCacheService.activateSession('user-a');
    const identity = { userId: 'user-a', sessionGeneration: sessA.sessionGeneration };

    // Oversized single entry (> 512 KB) is rejected without touching storage
    const huge = { blob: 'A'.repeat(MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES + 64) };
    expect(await EncryptedCacheService.setJson('oversized', huge, identity)).toEqual({
      stored: false,
      reason: 'PAYLOAD_TOO_LARGE',
    });

    // Serializes concurrent updates to the same key deterministically
    await Promise.all([
      EncryptedCacheService.setJson('same-key', { v: 1 }, identity),
      EncryptedCacheService.setJson('same-key', { v: 2 }, identity),
      EncryptedCacheService.setJson('same-key', { v: 3 }, identity),
    ]);
    expect(await EncryptedCacheService.getJson('same-key', identity)).toEqual({ v: 3 });

    // Fill near the 3 MB LRU budget (10 x 350 KB entries = 3.5 MB > 3 MB) -> oldest evicted cleanly
    const chunkPayload = { data: 'Z'.repeat(350 * 1024) };
    for (let i = 0; i < 10; i += 1) {
      const res = await EncryptedCacheService.setJson(`bulk:${i}`, chunkPayload, identity);
      expect(res.stored).toBe(true);
    }

    const idxRaw = await AsyncStorage.getItem(`${ENCRYPTED_CACHE_INDEX_PREFIX}user-a`);
    const idxDoc = JSON.parse(idxRaw!);
    const totalTrackedBytes = Object.values(idxDoc.entries).reduce(
      (sum: number, e: any) => sum + (e?.ciphertextBytes || 0),
      0
    );
    expect(totalTrackedBytes).toBeLessThanOrEqual(MAX_USER_ENCRYPTED_CACHE_BYTES);
    // Earliest key (bulk:0) was evicted while newest key (bulk:9) remains readable
    expect(await EncryptedCacheService.getJson('bulk:0', identity)).toBeNull();
    expect(await EncryptedCacheService.getJson('bulk:9', identity)).toEqual(chunkPayload);
  });

  it('destroys DEK and encrypted namespace via destroyAccountKey without touching unrelated keys', async () => {
    await AsyncStorage.setItem('@samsung_recording_folder_uri', 'content://rec');
    const sessA = await EncryptedCacheService.activateSession('user-a');
    await EncryptedCacheService.setJson(
      'contacts:p1',
      [{ _id: '1' }],
      { userId: 'user-a', sessionGeneration: sessA.sessionGeneration }
    );

    await EncryptedCacheService.destroyAccountKey('user-a');
    expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeNull();
    const allKeys = await AsyncStorage.getAllKeys();
    expect(allKeys.some((k) => k.startsWith(ENCRYPTED_CACHE_KEY_PREFIX))).toBe(false);
    expect(allKeys.some((k) => k.startsWith(ENCRYPTED_CACHE_INDEX_PREFIX))).toBe(false);
    expect(await AsyncStorage.getItem('@samsung_recording_folder_uri')).toBe('content://rec');
  });
});
