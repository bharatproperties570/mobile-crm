import crypto from 'crypto';
import * as CrmCryptoBridge from '../../modules/crm-crypto';
import {
  AES_256_KEY_BYTES,
  AES_GCM_IV_BYTES,
  AES_GCM_TAG_BYTES,
  EncryptedCacheCryptoError,
  MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES,
  buildCanonicalAad,
  decodeBase64Strict,
  decodeUtf8Strict,
  decryptAes256GcmRaw,
  encodeBase64,
  encodeUtf8Strict,
  encryptAes256GcmRaw,
  generateRandomDek,
  generateRandomIv,
  openUtf8Envelope,
  parseAndValidateEnvelope,
  sealUtf8Envelope,
  sha256Hex,
} from '../crypto/nativeAesGcm';

function hexToBytes(hex: string): Uint8Array {
  if (!hex) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function createNodeAesGcmNativeMock(): CrmCryptoBridge.NativeCrmCryptoModule {
  return {
    encryptAes256Gcm: jest.fn(async (keyB64, ivB64, ptB64, aadB64) => {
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

describe('nativeAesGcm wrapper & NIST SP 800-38D AES-256-GCM contracts (M16-R2.27-P1)', () => {
  let bridgeSpy: jest.SpyInstance;

  beforeEach(() => {
    bridgeSpy = jest
      .spyOn(CrmCryptoBridge, 'getNativeCrmCryptoModule')
      .mockReturnValue(createNodeAesGcmNativeMock());
  });

  afterEach(() => {
    bridgeSpy.mockRestore();
  });

  it('matches NIST SP 800-38D AES-256-GCM Known-Answer Test vectors (TC14, TC15, TC16)', async () => {
    const vectors = [
      {
        name: 'NIST TC14 (empty plaintext, no AAD)',
        keyHex: '0000000000000000000000000000000000000000000000000000000000000000',
        ivHex: '000000000000000000000000',
        aadHex: '',
        ptHex: '',
        expectedCtHex: '',
        expectedTagHex: '530f8afbc74536b9a963b4f1c4cb738b',
      },
      {
        name: 'NIST TC15 (16B zero plaintext, no AAD)',
        keyHex: '0000000000000000000000000000000000000000000000000000000000000000',
        ivHex: '000000000000000000000000',
        aadHex: '',
        ptHex: '00000000000000000000000000000000',
        expectedCtHex: 'cea7403d4d606b6e074ec5d3baf39d18',
        expectedTagHex: 'd0d1c8a799996bf0265b98b5d48ab919',
      },
      {
        name: 'NIST TC16 (60B plaintext + 20B AAD)',
        keyHex: 'feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308',
        ivHex: 'cafebabefacedbaddecaf888',
        aadHex: 'feedfacedeadbeeffeedfacedeadbeefabaddad2',
        ptHex:
          'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
        expectedCtHex:
          '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662',
        expectedTagHex: '76fc6ece0f4e1768cddf8853bb2d551b',
      },
    ];

    for (const vec of vectors) {
      const keyBytes = hexToBytes(vec.keyHex);
      const ivBytes = hexToBytes(vec.ivHex);
      const plaintextBytes = hexToBytes(vec.ptHex);
      const aadBytes = vec.aadHex ? hexToBytes(vec.aadHex) : null;

      const sealed = await encryptAes256GcmRaw({
        keyBytes,
        ivBytes,
        plaintextBytes,
        aadBytes,
      });

      expect(bytesToHex(decodeBase64Strict(sealed.ciphertextBase64))).toBe(vec.expectedCtHex);
      expect(bytesToHex(decodeBase64Strict(sealed.tagBase64))).toBe(vec.expectedTagHex);

      const decrypted = await decryptAes256GcmRaw({
        keyBytes,
        ivBase64: encodeBase64(ivBytes),
        ciphertextBase64: sealed.ciphertextBase64,
        tagBase64: sealed.tagBase64,
        aadBytes,
      });
      expect(bytesToHex(decrypted)).toBe(vec.ptHex);
    }
  });

  it('generates 256-bit DEKs, 96-bit unique IVs, and 64-char SHA-256 hashes', async () => {
    const dek = await generateRandomDek();
    const iv1 = await generateRandomIv();
    const iv2 = await generateRandomIv();
    const digest = await sha256Hex('@cache_contact_detail_123');

    expect(dek).toHaveLength(AES_256_KEY_BYTES);
    expect(iv1).toHaveLength(AES_GCM_IV_BYTES);
    expect(iv2).toHaveLength(AES_GCM_IV_BYTES);
    expect(bytesToHex(iv1)).not.toBe(bytesToHex(iv2));
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
  });

  it('validates strict UTF-8, Base64, canonical AAD, and max payload size bounds', () => {
    const multilingual = 'Bharat Properties भारत प्रॉपर्टीज 🏠';
    const encoded = encodeUtf8Strict(multilingual);
    expect(decodeUtf8Strict(encoded)).toBe(multilingual);

    expect(() => encodeUtf8Strict('\ud800bad')).toThrow(EncryptedCacheCryptoError);
    expect(() => decodeUtf8Strict(new Uint8Array([0xff, 0xfe]))).toThrow(EncryptedCacheCryptoError);
    expect(() => decodeUtf8Strict(new Uint8Array([0xc0, 0xaf]))).toThrow(EncryptedCacheCryptoError);

    expect(() => decodeBase64Strict('not-valid-base64!')).toThrow(EncryptedCacheCryptoError);
    expect(() => decodeBase64Strict('AB==')).toThrow(EncryptedCacheCryptoError);
    expect(() => decodeBase64Strict('AQB=')).toThrow(EncryptedCacheCryptoError); // non-zero pad bits

    const validHash = 'a'.repeat(64);
    expect(
      buildCanonicalAad({
        kid: 'dek_1',
        userId: 'user-1',
        keyHash: validHash,
        exp: 1800000000000,
      })
    ).toBe(`enc-cache-v1|kid=dek_1|uid=user-1|keyHash=${validHash}|exp=1800000000000`);

    expect(() =>
      buildCanonicalAad({
        kid: 'bad|kid',
        userId: 'user-1',
        keyHash: validHash,
        exp: 1800000000000,
      })
    ).toThrow(EncryptedCacheCryptoError);
  });

  it('rejects oversized payloads, malformed envelopes, tampered ct/tag/iv, and wrong AAD context', async () => {
    const keyBytes = await generateRandomDek();
    const keyHash = await sha256Hex('contacts:p1');
    const exp = Date.now() + 60_000;

    // Oversized > 512 KB rejected fail-closed
    const oversized = 'x'.repeat(MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES + 1);
    await expect(
      sealUtf8Envelope({
        keyBytes,
        kid: 'dek_1',
        userId: 'user-a',
        keyHash,
        exp,
        plaintextUtf8: oversized,
      })
    ).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });

    const envelope = await sealUtf8Envelope({
      keyBytes,
      kid: 'dek_1',
      userId: 'user-a',
      keyHash,
      exp,
      plaintextUtf8: JSON.stringify({ mobile: '9876543210' }),
    });

    // Valid open succeeds
    const opened = await openUtf8Envelope({
      rawEnvelope: JSON.stringify(envelope),
      keyBytes,
      expectedKid: 'dek_1',
      userId: 'user-a',
      keyHash,
      nowMs: exp - 10_000,
    });
    expect(JSON.parse(opened.plaintextUtf8)).toEqual({ mobile: '9876543210' });

    // Tampered ciphertext byte fails GCM auth tag
    const ctBytes = decodeBase64Strict(envelope.ct);
    ctBytes[0] ^= 0x01;
    await expect(
      openUtf8Envelope({
        rawEnvelope: { ...envelope, ct: encodeBase64(ctBytes) },
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-a',
        keyHash,
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'AUTH_TAG_FAILED' });

    // Tampered tag fails GCM auth tag
    const tagBytes = decodeBase64Strict(envelope.tag);
    expect(tagBytes).toHaveLength(AES_GCM_TAG_BYTES);
    tagBytes[0] ^= 0xff;
    await expect(
      openUtf8Envelope({
        rawEnvelope: { ...envelope, tag: encodeBase64(tagBytes) },
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-a',
        keyHash,
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'AUTH_TAG_FAILED' });

    // Tampered IV fails GCM auth tag
    const ivBytes = decodeBase64Strict(envelope.iv);
    ivBytes[0] ^= 0x80;
    await expect(
      openUtf8Envelope({
        rawEnvelope: { ...envelope, iv: encodeBase64(ivBytes) },
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-a',
        keyHash,
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'AUTH_TAG_FAILED' });

    // Wrong user AAD fails
    await expect(
      openUtf8Envelope({
        rawEnvelope: envelope,
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-b',
        keyHash,
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'AUTH_TAG_FAILED' });

    // Wrong keyHash (key-swap attack) fails
    await expect(
      openUtf8Envelope({
        rawEnvelope: envelope,
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-a',
        keyHash: 'b'.repeat(64),
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'AUTH_TAG_FAILED' });

    // Wrong kid fails before decrypt
    await expect(
      openUtf8Envelope({
        rawEnvelope: envelope,
        keyBytes,
        expectedKid: 'dek_2',
        userId: 'user-a',
        keyHash,
        nowMs: exp - 10_000,
      })
    ).rejects.toMatchObject({ code: 'KEY_MISSING' });

    // Expired entry fails cleanly
    await expect(
      openUtf8Envelope({
        rawEnvelope: envelope,
        keyBytes,
        expectedKid: 'dek_1',
        userId: 'user-a',
        keyHash,
        nowMs: exp + 1,
      })
    ).rejects.toMatchObject({ code: 'EXPIRED' });

    // Malformed envelopes rejected
    expect(() => parseAndValidateEnvelope('{broken')).toThrow(EncryptedCacheCryptoError);
    expect(() => parseAndValidateEnvelope({ ...envelope, v: 2 })).toThrow(EncryptedCacheCryptoError);
    expect(() =>
      parseAndValidateEnvelope({ ...envelope, iv: encodeBase64(new Uint8Array(8)) })
    ).toThrow(EncryptedCacheCryptoError);
    expect(() =>
      parseAndValidateEnvelope({ ...envelope, tag: encodeBase64(new Uint8Array(12)) })
    ).toThrow(EncryptedCacheCryptoError);
  });

  it('fails closed with CRYPTO_UNAVAILABLE when native CrmCrypto module is absent', async () => {
    bridgeSpy.mockReturnValue(null);
    const keyBytes = await generateRandomDek();
    const ivBytes = await generateRandomIv();

    await expect(
      encryptAes256GcmRaw({
        keyBytes,
        ivBytes,
        plaintextBytes: encodeUtf8Strict('hello'),
      })
    ).rejects.toMatchObject({ code: 'CRYPTO_UNAVAILABLE' });
  });
});
