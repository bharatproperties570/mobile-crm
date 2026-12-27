import * as Crypto from 'expo-crypto';
import { getNativeCrmCryptoModule } from '../../modules/crm-crypto';

export const AES_256_KEY_BYTES = 32;
export const AES_GCM_IV_BYTES = 12;
export const AES_GCM_TAG_BYTES = 16;
export const ENCRYPTED_ENVELOPE_VERSION = 1;
export const ENCRYPTED_ENVELOPE_ALG = 'A256GCM';
export const MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES = 512 * 1024;

export type EncryptedCacheErrorCode =
  | 'CRYPTO_UNAVAILABLE'
  | 'KEY_MISSING'
  | 'SESSION_MISMATCH'
  | 'AUTH_TAG_FAILED'
  | 'PAYLOAD_TOO_LARGE'
  | 'MALFORMED_ENVELOPE'
  | 'STORAGE_FAILURE'
  | 'EXPIRED';

export class EncryptedCacheCryptoError extends Error {
  readonly code: EncryptedCacheErrorCode;

  constructor(code: EncryptedCacheErrorCode, message: string) {
    super(message);
    this.name = 'EncryptedCacheCryptoError';
    this.code = code;
  }
}

export interface EncryptedCacheEnvelope {
  v: 1;
  alg: 'A256GCM';
  kid: string;
  iv: string;
  tag: string;
  ct: string;
  exp: number;
}

export interface CanonicalAadFields {
  kid: string;
  userId: string;
  keyHash: string;
  exp: number;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,96}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

export function encodeBase64(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Expected Uint8Array for Base64 encoding');
  }
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >>> 18) & 0x3f];
    out += BASE64_ALPHABET[(triplet >>> 12) & 0x3f];
    out += hasB1 ? BASE64_ALPHABET[(triplet >>> 6) & 0x3f] : '=';
    out += hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

export function decodeBase64Strict(encoded: unknown, fieldName = 'base64'): Uint8Array {
  if (typeof encoded !== 'string') {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', `Invalid ${fieldName}: expected Base64 string`);
  }
  if (encoded.length === 0) {
    return new Uint8Array(0);
  }
  if (encoded.length % 4 !== 0 || !STRICT_BASE64_RE.test(encoded)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', `Invalid Base64 formatting in ${fieldName}`);
  }

  let pad = 0;
  if (encoded.endsWith('==')) pad = 2;
  else if (encoded.endsWith('=')) pad = 1;

  const byteLen = (encoded.length / 4) * 3 - pad;
  const out = new Uint8Array(byteLen);
  let outIdx = 0;

  for (let i = 0; i < encoded.length; i += 4) {
    const c0 = BASE64_LOOKUP[encoded.charCodeAt(i)];
    const c1 = BASE64_LOOKUP[encoded.charCodeAt(i + 1)];
    const ch2 = encoded.charCodeAt(i + 2);
    const ch3 = encoded.charCodeAt(i + 3);
    const c2 = ch2 === 61 ? 0 : BASE64_LOOKUP[ch2];
    const c3 = ch3 === 61 ? 0 : BASE64_LOOKUP[ch3];

    if (c0 < 0 || c1 < 0 || (ch2 !== 61 && c2 < 0) || (ch3 !== 61 && c3 < 0)) {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', `Invalid Base64 character in ${fieldName}`);
    }

    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < byteLen) out[outIdx++] = (triplet >>> 16) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = (triplet >>> 8) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = triplet & 0xff;
  }

  // Verify canonical trailing zero bits on padded base64 final quantum
  if (pad === 1) {
    const lastC2 = BASE64_LOOKUP[encoded.charCodeAt(encoded.length - 2)];
    if ((lastC2 & 0x03) !== 0) {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', `Non-canonical Base64 padding bits in ${fieldName}`);
    }
  } else if (pad === 2) {
    const lastC1 = BASE64_LOOKUP[encoded.charCodeAt(encoded.length - 3)];
    if ((lastC1 & 0x0f) !== 0) {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', `Non-canonical Base64 padding bits in ${fieldName}`);
    }
  }

  return out;
}

const sharedTextEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const sharedTextDecoder = (() => {
  try {
    return typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: true }) : null;
  } catch {
    return null;
  }
})();

function isBrowserWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof globalThis?.crypto?.subtle !== 'undefined'
  );
}

export function encodeUtf8Strict(input: string): Uint8Array {
  if (typeof input !== 'string') {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Plaintext must be a UTF-8 string');
  }
  if (sharedTextEncoder) {
    for (let i = 0; i < input.length; i += 1) {
      const code = input.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
        if (next < 0xdc00 || next > 0xdfff) {
          throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid surrogate pair in UTF-8 input');
        }
        i += 1;
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Unexpected low surrogate in UTF-8 input');
      }
    }
    return sharedTextEncoder.encode(input);
  }
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= input.length) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Unpaired high surrogate in UTF-8 input');
      }
      const low = input.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid surrogate pair in UTF-8 input');
      }
      const cp = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Unexpected low surrogate in UTF-8 input');
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

export function decodeUtf8Strict(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Expected Uint8Array for UTF-8 decoding');
  }
  if (sharedTextDecoder) {
    try {
      return sharedTextDecoder.decode(bytes);
    } catch {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid UTF-8 byte sequence');
    }
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 >= bytes.length) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Truncated 2-byte UTF-8 sequence');
      }
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid UTF-8 continuation byte');
      }
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 2 >= bytes.length) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Truncated 3-byte UTF-8 sequence');
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid 3-byte UTF-8 sequence');
      }
      if (b0 === 0xe0 && b1 < 0xa0) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Overlong 3-byte UTF-8 sequence');
      }
      if (b0 === 0xed && b1 >= 0xa0) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'UTF-8 surrogate code point is invalid');
      }
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      out += String.fromCharCode(cp);
      i += 3;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (i + 3 >= bytes.length) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Truncated 4-byte UTF-8 sequence');
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid 4-byte UTF-8 sequence');
      }
      if (b0 === 0xf0 && b1 < 0x90) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Overlong 4-byte UTF-8 sequence');
      }
      if (b0 === 0xf4 && b1 > 0x8f) {
        throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Out-of-range UTF-8 code point');
      }
      const cp =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) -
        0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      i += 4;
    } else {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid UTF-8 lead byte');
    }
  }
  return out;
}

export function buildCanonicalAad(fields: CanonicalAadFields): string {
  if (!SAFE_ID_RE.test(fields.kid)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid key ID (kid) for AAD');
  }
  if (!SAFE_ID_RE.test(fields.userId)) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Invalid userId for AAD');
  }
  if (!SHA256_HEX_RE.test(fields.keyHash)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid keyHash for AAD');
  }
  if (!Number.isSafeInteger(fields.exp) || fields.exp <= 0) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid exp timestamp for AAD');
  }
  return `enc-cache-v1|kid=${fields.kid}|uid=${fields.userId}|keyHash=${fields.keyHash.toLowerCase()}|exp=${fields.exp}`;
}

export async function generateRandomDek(): Promise<Uint8Array> {
  try {
    const bytes = await Crypto.getRandomBytesAsync(AES_256_KEY_BYTES);
    if (!(bytes instanceof Uint8Array) || bytes.length !== AES_256_KEY_BYTES) {
      throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', 'CSPRNG returned invalid 256-bit DEK length');
    }
    return bytes;
  } catch (err: any) {
    if (err instanceof EncryptedCacheCryptoError) throw err;
    throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', err?.message || 'Unable to generate 256-bit DEK');
  }
}

export async function generateRandomIv(): Promise<Uint8Array> {
  try {
    const bytes = await Crypto.getRandomBytesAsync(AES_GCM_IV_BYTES);
    if (!(bytes instanceof Uint8Array) || bytes.length !== AES_GCM_IV_BYTES) {
      throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', 'CSPRNG returned invalid 96-bit IV length');
    }
    return bytes;
  } catch (err: any) {
    if (err instanceof EncryptedCacheCryptoError) throw err;
    throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', err?.message || 'Unable to generate 96-bit IV');
  }
}

export async function sha256Hex(input: string): Promise<string> {
  try {
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
      encoding: Crypto.CryptoEncoding.HEX,
    });
    if (!SHA256_HEX_RE.test(digest)) {
      throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', 'SHA-256 digest returned invalid format');
    }
    return digest.toLowerCase();
  } catch (err: any) {
    if (err instanceof EncryptedCacheCryptoError) throw err;
    throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', err?.message || 'SHA-256 digest unavailable');
  }
}

function assertValidKeyBytes(keyBytes: Uint8Array): void {
  if (!(keyBytes instanceof Uint8Array) || keyBytes.length !== AES_256_KEY_BYTES) {
    throw new EncryptedCacheCryptoError('KEY_MISSING', 'AES-256-GCM requires a 32-byte key');
  }
}

export function parseAndValidateEnvelope(raw: unknown): EncryptedCacheEnvelope {
  let obj: any = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Empty encrypted cache envelope');
    }
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Corrupted JSON in encrypted cache envelope');
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Encrypted cache envelope must be an object');
  }
  if (obj.v !== ENCRYPTED_ENVELOPE_VERSION || obj.alg !== ENCRYPTED_ENVELOPE_ALG) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Unsupported encrypted cache envelope version/algorithm');
  }
  if (typeof obj.kid !== 'string' || !SAFE_ID_RE.test(obj.kid)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid kid in encrypted cache envelope');
  }
  if (!Number.isSafeInteger(obj.exp) || obj.exp <= 0) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Invalid exp in encrypted cache envelope');
  }

  const ivBytes = decodeBase64Strict(obj.iv, 'iv');
  if (ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Envelope IV must be exactly 12 bytes');
  }

  const tagBytes = decodeBase64Strict(obj.tag, 'tag');
  if (tagBytes.length !== AES_GCM_TAG_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Envelope tag must be exactly 16 bytes');
  }

  const ctBytes = decodeBase64Strict(obj.ct, 'ct');
  if (ctBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
    throw new EncryptedCacheCryptoError('PAYLOAD_TOO_LARGE', 'Encrypted cache ciphertext exceeds size ceiling');
  }

  return {
    v: ENCRYPTED_ENVELOPE_VERSION,
    alg: ENCRYPTED_ENVELOPE_ALG,
    kid: obj.kid,
    iv: obj.iv,
    tag: obj.tag,
    ct: obj.ct,
    exp: obj.exp,
  };
}

export async function encryptAes256GcmRaw(params: {
  keyBytes: Uint8Array;
  ivBytes: Uint8Array;
  plaintextBytes: Uint8Array;
  aadBytes?: Uint8Array | null;
}): Promise<{ ciphertextBase64: string; tagBase64: string }> {
  assertValidKeyBytes(params.keyBytes);
  if (!(params.ivBytes instanceof Uint8Array) || params.ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'AES-256-GCM requires a 12-byte IV');
  }
  if (!(params.plaintextBytes instanceof Uint8Array)) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Plaintext must be Uint8Array');
  }
  if (params.plaintextBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
    throw new EncryptedCacheCryptoError(
      'PAYLOAD_TOO_LARGE',
      `Encrypted cache payload exceeds ${MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES} bytes`
    );
  }

  const native = getNativeCrmCryptoModule();
  if (!native || typeof native.encryptAes256Gcm !== 'function') {
    if (isBrowserWebCryptoAvailable()) {
      const subtle = globalThis.crypto.subtle;
      const cryptoKey = await subtle.importKey('raw', params.keyBytes as any, { name: 'AES-GCM' }, false, ['encrypt']);
      const algo: AesGcmParams = { name: 'AES-GCM', iv: params.ivBytes as any, tagLength: 128 };
      if (params.aadBytes && params.aadBytes.length > 0) algo.additionalData = params.aadBytes as any;
      const sealedBuf = new Uint8Array(await subtle.encrypt(algo, cryptoKey, params.plaintextBytes as any));
      const ctEnd = sealedBuf.length - AES_GCM_TAG_BYTES;
      return {
        ciphertextBase64: encodeBase64(sealedBuf.subarray(0, ctEnd)),
        tagBase64: encodeBase64(sealedBuf.subarray(ctEnd)),
      };
    }
    throw new EncryptedCacheCryptoError(
      'CRYPTO_UNAVAILABLE',
      'Native CrmCrypto AES-256-GCM module is unavailable in this binary'
    );
  }

  const keyBase64 = encodeBase64(params.keyBytes);
  const ivBase64 = encodeBase64(params.ivBytes);
  const plaintextBase64 = encodeBase64(params.plaintextBytes);
  const aadBase64 = params.aadBytes ? encodeBase64(params.aadBytes) : null;

  try {
    const result = await native.encryptAes256Gcm(keyBase64, ivBase64, plaintextBase64, aadBase64);
    const ctBytes = decodeBase64Strict(result?.ciphertextBase64, 'ciphertextBase64');
    const tagBytes = decodeBase64Strict(result?.tagBase64, 'tagBase64');
    if (tagBytes.length !== AES_GCM_TAG_BYTES) {
      throw new EncryptedCacheCryptoError('AUTH_TAG_FAILED', 'Native AES-GCM returned invalid tag size');
    }
    if (ctBytes.length !== params.plaintextBytes.length) {
      throw new EncryptedCacheCryptoError('AUTH_TAG_FAILED', 'Native AES-GCM ciphertext length mismatch');
    }
    return {
      ciphertextBase64: result.ciphertextBase64,
      tagBase64: result.tagBase64,
    };
  } catch (err: any) {
    if (err instanceof EncryptedCacheCryptoError) throw err;
    throw new EncryptedCacheCryptoError('CRYPTO_UNAVAILABLE', err?.message || 'Native AES-256-GCM encryption failed');
  }
}

export async function decryptAes256GcmRaw(params: {
  keyBytes: Uint8Array;
  ivBase64: string;
  ciphertextBase64: string;
  tagBase64: string;
  aadBytes?: Uint8Array | null;
}): Promise<Uint8Array> {
  assertValidKeyBytes(params.keyBytes);
  const ivBytes = decodeBase64Strict(params.ivBase64, 'iv');
  if (ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'AES-256-GCM requires a 12-byte IV');
  }
  const ctBytes = decodeBase64Strict(params.ciphertextBase64, 'ct');
  if (ctBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
    throw new EncryptedCacheCryptoError('PAYLOAD_TOO_LARGE', 'Encrypted cache ciphertext exceeds size ceiling');
  }
  const tagBytes = decodeBase64Strict(params.tagBase64, 'tag');
  if (tagBytes.length !== AES_GCM_TAG_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'AES-256-GCM requires a 16-byte tag');
  }

  const native = getNativeCrmCryptoModule();
  if (!native || typeof native.decryptAes256Gcm !== 'function') {
    if (isBrowserWebCryptoAvailable()) {
      try {
        const subtle = globalThis.crypto.subtle;
        const cryptoKey = await subtle.importKey('raw', params.keyBytes as any, { name: 'AES-GCM' }, false, ['decrypt']);
        const combined = new Uint8Array(ctBytes.length + tagBytes.length);
        combined.set(ctBytes, 0);
        combined.set(tagBytes, ctBytes.length);
        const algo: AesGcmParams = { name: 'AES-GCM', iv: ivBytes as any, tagLength: 128 };
        if (params.aadBytes && params.aadBytes.length > 0) algo.additionalData = params.aadBytes as any;
        const plainBuf = new Uint8Array(await subtle.decrypt(algo, cryptoKey, combined));
        if (plainBuf.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
          throw new EncryptedCacheCryptoError('PAYLOAD_TOO_LARGE', 'Decrypted plaintext exceeds maximum size');
        }
        return plainBuf;
      } catch (err: any) {
        if (err instanceof EncryptedCacheCryptoError) throw err;
        throw new EncryptedCacheCryptoError('AUTH_TAG_FAILED', err?.message || 'WebCrypto AES-256-GCM authentication verification failed');
      }
    }
    throw new EncryptedCacheCryptoError(
      'CRYPTO_UNAVAILABLE',
      'Native CrmCrypto AES-256-GCM module is unavailable in this binary'
    );
  }

  const keyBase64 = encodeBase64(params.keyBytes);
  const aadBase64 = params.aadBytes ? encodeBase64(params.aadBytes) : null;

  try {
    const plaintextBase64 = await native.decryptAes256Gcm(
      keyBase64,
      params.ivBase64,
      params.ciphertextBase64,
      params.tagBase64,
      aadBase64
    );
    const plaintextBytes = decodeBase64Strict(plaintextBase64, 'plaintextBase64');
    if (plaintextBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
      throw new EncryptedCacheCryptoError('PAYLOAD_TOO_LARGE', 'Decrypted plaintext exceeds maximum size');
    }
    return plaintextBytes;
  } catch (err: any) {
    if (err instanceof EncryptedCacheCryptoError) throw err;
    throw new EncryptedCacheCryptoError(
      'AUTH_TAG_FAILED',
      err?.message || 'AES-256-GCM authentication verification failed'
    );
  }
}

export async function sealUtf8Envelope(params: {
  keyBytes: Uint8Array;
  kid: string;
  userId: string;
  keyHash: string;
  exp: number;
  plaintextUtf8: string;
  ivBytes?: Uint8Array;
}): Promise<EncryptedCacheEnvelope> {
  assertValidKeyBytes(params.keyBytes);
  const plaintextBytes = encodeUtf8Strict(params.plaintextUtf8);
  if (plaintextBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
    throw new EncryptedCacheCryptoError(
      'PAYLOAD_TOO_LARGE',
      `Encrypted cache payload (${plaintextBytes.length} bytes) exceeds ${MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES} bytes`
    );
  }

  const aadStr = buildCanonicalAad({
    kid: params.kid,
    userId: params.userId,
    keyHash: params.keyHash,
    exp: params.exp,
  });
  const aadBytes = encodeUtf8Strict(aadStr);
  const ivBytes = params.ivBytes ?? (await generateRandomIv());
  if (!(ivBytes instanceof Uint8Array) || ivBytes.length !== AES_GCM_IV_BYTES) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'IV must be exactly 12 bytes');
  }

  const { ciphertextBase64, tagBase64 } = await encryptAes256GcmRaw({
    keyBytes: params.keyBytes,
    ivBytes,
    plaintextBytes,
    aadBytes,
  });

  return {
    v: ENCRYPTED_ENVELOPE_VERSION,
    alg: ENCRYPTED_ENVELOPE_ALG,
    kid: params.kid,
    iv: encodeBase64(ivBytes),
    tag: tagBase64,
    ct: ciphertextBase64,
    exp: params.exp,
  };
}

export async function openUtf8Envelope(params: {
  rawEnvelope: unknown;
  keyBytes: Uint8Array;
  expectedKid: string;
  userId: string;
  keyHash: string;
  nowMs?: number;
  allowExpired?: boolean;
}): Promise<{ envelope: EncryptedCacheEnvelope; plaintextUtf8: string }> {
  assertValidKeyBytes(params.keyBytes);
  const envelope = parseAndValidateEnvelope(params.rawEnvelope);

  if (envelope.kid !== params.expectedKid) {
    throw new EncryptedCacheCryptoError('KEY_MISSING', 'Encrypted cache key ID mismatch');
  }

  const now = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  if (!params.allowExpired && envelope.exp <= now) {
    throw new EncryptedCacheCryptoError('EXPIRED', 'Encrypted cache entry has expired');
  }

  const aadStr = buildCanonicalAad({
    kid: envelope.kid,
    userId: params.userId,
    keyHash: params.keyHash,
    exp: envelope.exp,
  });
  const aadBytes = encodeUtf8Strict(aadStr);

  const plaintextBytes = await decryptAes256GcmRaw({
    keyBytes: params.keyBytes,
    ivBase64: envelope.iv,
    ciphertextBase64: envelope.ct,
    tagBase64: envelope.tag,
    aadBytes,
  });

  const plaintextUtf8 = decodeUtf8Strict(plaintextBytes);
  return { envelope, plaintextUtf8 };
}
