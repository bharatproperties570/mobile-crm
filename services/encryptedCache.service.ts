import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { storage } from './storage';
import { recordEvent } from './observability.service';
import {
  AES_256_KEY_BYTES,
  EncryptedCacheCryptoError,
  EncryptedCacheErrorCode,
  MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES,
  decodeBase64Strict,
  encodeBase64,
  encodeUtf8Strict,
  generateRandomDek,
  openUtf8Envelope,
  sealUtf8Envelope,
  sha256Hex,
} from './crypto/nativeAesGcm';

export const ENCRYPTED_CACHE_KEY_PREFIX = '@enc_cache_v1_';
export const ENCRYPTED_CACHE_INDEX_PREFIX = '@enc_cache_idx_v1_u_';
export const SECURE_DEK_KEY_PREFIX = 'enc_dek_u_';

export const DEFAULT_ENCRYPTED_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ENCRYPTED_CACHE_TTL_MS = 72 * 60 * 60 * 1000;
export const MAX_USER_ENCRYPTED_CACHE_BYTES = 3 * 1024 * 1024;

const SAFE_USER_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

const SECURE_DEK_OPTIONS: SecureStore.SecureStoreOptions | undefined =
  Platform.OS === 'ios'
    ? { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
    : undefined;

export interface CacheContextIdentity {
  userId: string;
  sessionGeneration: number;
}

export interface EncryptedCacheReadOptions {
  allowExpired?: boolean;
}

export interface EncryptedCacheWriteOptions {
  ttlMs?: number;
}

export interface EncryptedCacheSetResult {
  stored: boolean;
  reason?: EncryptedCacheErrorCode;
}

export interface EncryptedCacheServiceContract {
  activateSession(userId: string): Promise<{ sessionGeneration: number; kid: string }>;
  deactivateSession(expectedGeneration?: number): Promise<void>;
  destroyAccountKey(userId: string): Promise<void>;
  rotateAccountKey(identity: CacheContextIdentity): Promise<{ kid: string }>;
  getJson<T>(
    logicalKey: string,
    identity: CacheContextIdentity,
    options?: EncryptedCacheReadOptions
  ): Promise<T | null>;
  setJson<T>(
    logicalKey: string,
    value: T,
    identity: CacheContextIdentity,
    options?: EncryptedCacheWriteOptions
  ): Promise<EncryptedCacheSetResult>;
  remove(logicalKey: string, identity: CacheContextIdentity): Promise<void>;
  purgeUserNamespace(userId: string): Promise<{ removedKeys: string[] }>;
}

interface StoredDekRecord {
  v: 1;
  kid: string;
  uid: string;
  keyBase64: string;
  createdAt: number;
}

interface ActiveSessionKeyState {
  userId: string;
  kid: string;
  dekBytes: Uint8Array;
  sessionGeneration: number;
  keyEpoch: number;
}

interface LruIndexEntry {
  storageKey: string;
  ciphertextBytes: number;
  kid: string;
  updatedAt: number;
  lastAccessedAt: number;
  exp: number;
}

interface LruIndexDocument {
  v: 1;
  uid: string;
  entries: Record<string, LruIndexEntry>;
}

let activeSession: ActiveSessionKeyState | null = null;
let monotonicGeneration = 0;
let monotonicKeyEpoch = 0;

let sessionLockTail: Promise<void> = Promise.resolve();
const keyLocks = new Map<string, Promise<void>>();

const LRU_TOUCH_DEBOUNCE_MS = 5000;
const pendingLruTouches = new Map<string, Map<string, number>>();
const pendingLruFlushTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearPendingLruForUser(userId: string): void {
  const timer = pendingLruFlushTimers.get(userId);
  if (timer) {
    clearTimeout(timer);
    pendingLruFlushTimers.delete(userId);
  }
  pendingLruTouches.delete(userId);
}

async function flushPendingLruTouches(userId: string): Promise<void> {
  const timer = pendingLruFlushTimers.get(userId);
  if (timer) {
    clearTimeout(timer);
    pendingLruFlushTimers.delete(userId);
  }
  const touches = pendingLruTouches.get(userId);
  if (!touches || touches.size === 0) return;
  pendingLruTouches.delete(userId);

  const idxLockKey = buildUserIndexStorageKey(userId);
  await withKeyOpLock(idxLockKey, async () => {
    const doc = await readLruIndex(userId);
    let dirty = false;
    for (const [storageKey, ts] of touches.entries()) {
      if (doc.entries[storageKey] && doc.entries[storageKey].lastAccessedAt < ts) {
        doc.entries[storageKey].lastAccessedAt = ts;
        dirty = true;
      }
    }
    if (dirty) {
      await writeLruIndex(userId, doc).catch(() => {});
    }
  }).catch(() => {});
}

function scheduleLruTouch(userId: string, storageKey: string, ts: number): void {
  let map = pendingLruTouches.get(userId);
  if (!map) {
    map = new Map();
    pendingLruTouches.set(userId, map);
  }
  map.set(storageKey, ts);
  if (pendingLruFlushTimers.has(userId)) return;
  const timer = setTimeout(() => {
    flushPendingLruTouches(userId).catch(() => {});
  }, LRU_TOUCH_DEBOUNCE_MS);
  if (typeof (timer as any)?.unref === 'function') {
    (timer as any).unref();
  }
  pendingLruFlushTimers.set(userId, timer);
}

if (typeof AppState?.addEventListener === 'function') {
  AppState.addEventListener('change', (state) => {
    if (state === 'background' || state === 'inactive') {
      for (const uid of Array.from(pendingLruTouches.keys())) {
        flushPendingLruTouches(uid).catch(() => {});
      }
    }
  });
}

function withSessionKeyLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = sessionLockTail.then(fn, fn);
  sessionLockTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function withKeyOpLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyLocks.get(lockKey) || Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.then(
    () => {
      if (keyLocks.get(lockKey) === cleanup) {
        keyLocks.delete(lockKey);
      }
    },
    () => {
      if (keyLocks.get(lockKey) === cleanup) {
        keyLocks.delete(lockKey);
      }
    }
  );
  keyLocks.set(lockKey, cleanup);
  return next;
}

export function sanitizeEncryptedCacheUserId(rawUserId: unknown): string | null {
  if (rawUserId === null || rawUserId === undefined) return null;
  const clean = String(rawUserId)
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 64);
  if (!clean || !SAFE_USER_ID_RE.test(clean)) return null;
  return clean;
}

export function buildSecureDekStorageKey(userId: string): string {
  const safeUid = sanitizeEncryptedCacheUserId(userId);
  if (!safeUid) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Valid userId is required for DEK key');
  }
  return `${SECURE_DEK_KEY_PREFIX}${safeUid}`;
}

export function buildUserEncryptedNamespacePrefix(userId: string): string {
  const safeUid = sanitizeEncryptedCacheUserId(userId);
  if (!safeUid) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Valid userId is required for namespace');
  }
  return `${ENCRYPTED_CACHE_KEY_PREFIX}u_${safeUid}_`;
}

export function buildUserIndexStorageKey(userId: string): string {
  const safeUid = sanitizeEncryptedCacheUserId(userId);
  if (!safeUid) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Valid userId is required for index');
  }
  return `${ENCRYPTED_CACHE_INDEX_PREFIX}${safeUid}`;
}

async function computeLogicalStorageKey(userId: string, logicalKey: string): Promise<{
  safeUid: string;
  keyHash: string;
  storageKey: string;
}> {
  const safeUid = sanitizeEncryptedCacheUserId(userId);
  if (!safeUid) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Invalid user identity');
  }
  if (typeof logicalKey !== 'string' || !logicalKey.trim()) {
    throw new EncryptedCacheCryptoError('MALFORMED_ENVELOPE', 'Cache logicalKey must be a non-empty string');
  }
  const keyHash = await sha256Hex(logicalKey.trim());
  return {
    safeUid,
    keyHash,
    storageKey: `${ENCRYPTED_CACHE_KEY_PREFIX}u_${safeUid}_${keyHash.slice(0, 24)}`,
  };
}

function zeroBuffer(buf: Uint8Array | null | undefined): void {
  if (buf instanceof Uint8Array) {
    buf.fill(0);
  }
}

async function drainPendingKeyLocks(): Promise<void> {
  while (keyLocks.size > 0) {
    await Promise.allSettled(Array.from(keyLocks.values()));
  }
}

function clearInMemorySession(): void {
  if (activeSession) {
    zeroBuffer(activeSession.dekBytes);
    activeSession = null;
  }
}

async function generateKid(): Promise<string> {
  const suffixBytes = await generateRandomDek();
  let hex = '';
  for (let i = 0; i < 4; i += 1) {
    hex += suffixBytes[i].toString(16).padStart(2, '0');
  }
  zeroBuffer(suffixBytes);
  return `dek_${Date.now()}_${hex}`;
}

function parseStoredDekRecord(raw: string | null, expectedUid: string): {
  kid: string;
  dekBytes: Uint8Array;
} | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDekRecord>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.kid !== 'string' ||
      !parsed.kid ||
      parsed.uid !== expectedUid ||
      typeof parsed.keyBase64 !== 'string'
    ) {
      return null;
    }
    const dekBytes = decodeBase64Strict(parsed.keyBase64, 'dek');
    if (dekBytes.length !== AES_256_KEY_BYTES) {
      return null;
    }
    return { kid: parsed.kid, dekBytes };
  } catch {
    return null;
  }
}

async function persistDekRecord(uid: string, kid: string, dekBytes: Uint8Array): Promise<void> {
  const record: StoredDekRecord = {
    v: 1,
    kid,
    uid,
    keyBase64: encodeBase64(dekBytes),
    createdAt: Date.now(),
  };
  await storage.setItemStrict(
    buildSecureDekStorageKey(uid),
    JSON.stringify(record),
    5000,
    SECURE_DEK_OPTIONS
  );
}

async function purgeUserNamespaceUnlocked(userId: string): Promise<{ removedKeys: string[] }> {
  clearPendingLruForUser(userId);
  const nsPrefix = buildUserEncryptedNamespacePrefix(userId);
  const indexKey = buildUserIndexStorageKey(userId);
  const keys = await AsyncStorage.getAllKeys();
  const targetKeys = (Array.isArray(keys) ? keys : []).filter(
    (k) => k === indexKey || k.startsWith(nsPrefix)
  );
  if (targetKeys.length > 0) {
    await AsyncStorage.multiRemove(targetKeys);
  }
  return { removedKeys: targetKeys };
}

function assertSessionMatches(identity: CacheContextIdentity): ActiveSessionKeyState {
  const safeUid = sanitizeEncryptedCacheUserId(identity?.userId);
  if (!safeUid || !Number.isSafeInteger(identity?.sessionGeneration) || identity.sessionGeneration <= 0) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Invalid encrypted cache session identity');
  }
  if (
    !activeSession ||
    activeSession.userId !== safeUid ||
    activeSession.sessionGeneration !== identity.sessionGeneration
  ) {
    throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Session identity changed or inactive');
  }
  return activeSession;
}

function assertSameSnapshot(snapshot: {
  userId: string;
  sessionGeneration: number;
  kid: string;
  keyEpoch: number;
}): boolean {
  return Boolean(
    activeSession &&
      activeSession.userId === snapshot.userId &&
      activeSession.sessionGeneration === snapshot.sessionGeneration &&
      activeSession.kid === snapshot.kid &&
      activeSession.keyEpoch === snapshot.keyEpoch &&
      monotonicKeyEpoch === snapshot.keyEpoch
  );
}

async function readLruIndex(userId: string): Promise<LruIndexDocument> {
  const indexKey = buildUserIndexStorageKey(userId);
  try {
    const raw = await AsyncStorage.getItem(indexKey);
    if (!raw) {
      return { v: 1, uid: userId, entries: {} };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || parsed.uid !== userId || typeof parsed.entries !== 'object' || !parsed.entries) {
      return { v: 1, uid: userId, entries: {} };
    }
    return { v: 1, uid: userId, entries: { ...parsed.entries } };
  } catch {
    return { v: 1, uid: userId, entries: {} };
  }
}

async function writeLruIndex(userId: string, doc: LruIndexDocument): Promise<void> {
  const pending = pendingLruTouches.get(userId);
  if (pending && pending.size > 0) {
    for (const [k, ts] of pending.entries()) {
      if (doc.entries[k] && doc.entries[k].lastAccessedAt < ts) {
        doc.entries[k].lastAccessedAt = ts;
      }
    }
    clearPendingLruForUser(userId);
  }
  await AsyncStorage.setItem(buildUserIndexStorageKey(userId), JSON.stringify(doc));
}

async function evictIfOverBudget(
  userId: string,
  incomingKey: string,
  incomingBytes: number,
  currentKid: string,
  nowMs: number
): Promise<LruIndexDocument> {
  const doc = await readLruIndex(userId);
  const toRemove: string[] = [];

  for (const [key, entry] of Object.entries(doc.entries)) {
    if (
      !entry ||
      entry.kid !== currentKid ||
      entry.exp <= nowMs ||
      key === incomingKey
    ) {
      if (key !== incomingKey && entry) {
        toRemove.push(key);
      }
      delete doc.entries[key];
    }
  }

  let totalBytes =
    incomingBytes +
    Object.values(doc.entries).reduce((sum, entry) => sum + (entry?.ciphertextBytes || 0), 0);

  if (totalBytes > MAX_USER_ENCRYPTED_CACHE_BYTES) {
    const sorted = Object.entries(doc.entries).sort(
      ([, a], [, b]) => (a.lastAccessedAt || a.updatedAt || 0) - (b.lastAccessedAt || b.updatedAt || 0)
    );
    for (const [victimKey, victimEntry] of sorted) {
      if (totalBytes <= MAX_USER_ENCRYPTED_CACHE_BYTES) break;
      totalBytes -= victimEntry.ciphertextBytes || 0;
      delete doc.entries[victimKey];
      toRemove.push(victimKey);
    }
  }

  if (toRemove.length > 0) {
    await AsyncStorage.multiRemove(toRemove).catch(() => {});
  }
  return doc;
}

export function getActiveEncryptedCacheSessionInfo(): {
  userId: string;
  kid: string;
  sessionGeneration: number;
} | null {
  if (!activeSession) return null;
  return {
    userId: activeSession.userId,
    kid: activeSession.kid,
    sessionGeneration: activeSession.sessionGeneration,
  };
}

export const EncryptedCacheService: EncryptedCacheServiceContract = {
  async activateSession(userId: string): Promise<{ sessionGeneration: number; kid: string }> {
    const safeUid = sanitizeEncryptedCacheUserId(userId);
    if (!safeUid) {
      throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Cannot activate encrypted cache without valid userId');
    }

    monotonicKeyEpoch += 1;
    clearInMemorySession();

    return withSessionKeyLock(async () => {
      monotonicGeneration += 1;
      monotonicKeyEpoch += 1;
      const nextGeneration = monotonicGeneration;
      const nextKeyEpoch = monotonicKeyEpoch;
      clearInMemorySession();

      const dekStorageKey = buildSecureDekStorageKey(safeUid);
      const rawExisting = await storage.getItemStrict(dekStorageKey, 3000, SECURE_DEK_OPTIONS);
      const existing = parseStoredDekRecord(rawExisting, safeUid);

      if (existing) {
        activeSession = {
          userId: safeUid,
          kid: existing.kid,
          dekBytes: existing.dekBytes,
          sessionGeneration: nextGeneration,
          keyEpoch: nextKeyEpoch,
        };
        return { sessionGeneration: nextGeneration, kid: existing.kid };
      }

      // Missing or invalid DEK: fail closed on any orphaned ciphertext before minting a fresh DEK
      await purgeUserNamespaceUnlocked(safeUid);
      const dekBytes = await generateRandomDek();
      const kid = await generateKid();
      try {
        await persistDekRecord(safeUid, kid, dekBytes);
      } catch (err: any) {
        zeroBuffer(dekBytes);
        throw new EncryptedCacheCryptoError(
          'STORAGE_FAILURE',
          err?.message || 'Unable to store per-account cache key securely'
        );
      }

      activeSession = {
        userId: safeUid,
        kid,
        dekBytes,
        sessionGeneration: nextGeneration,
        keyEpoch: nextKeyEpoch,
      };
      return { sessionGeneration: nextGeneration, kid };
    });
  },

  async deactivateSession(expectedGeneration?: number): Promise<void> {
    const uidToFlush = activeSession?.userId;
    if (expectedGeneration === undefined || activeSession?.sessionGeneration === expectedGeneration) {
      monotonicGeneration += 1;
      monotonicKeyEpoch += 1;
      clearInMemorySession();
    }
    if (uidToFlush) {
      await flushPendingLruTouches(uidToFlush).catch(() => {});
    }
    return withSessionKeyLock(async () => {
      if (expectedGeneration === undefined || activeSession?.sessionGeneration === expectedGeneration) {
        monotonicKeyEpoch += 1;
        clearInMemorySession();
      }
    });
  },

  async destroyAccountKey(userId: string): Promise<void> {
    const safeUid = sanitizeEncryptedCacheUserId(userId);
    if (!safeUid) return;

    if (activeSession?.userId === safeUid) {
      monotonicGeneration += 1;
      monotonicKeyEpoch += 1;
      clearInMemorySession();
    }

    return withSessionKeyLock(async () => {
      if (activeSession?.userId === safeUid) {
        monotonicGeneration += 1;
        monotonicKeyEpoch += 1;
        clearInMemorySession();
      }
      await drainPendingKeyLocks();
      await storage.deleteItemStrict(buildSecureDekStorageKey(safeUid), 5000, SECURE_DEK_OPTIONS);
      await purgeUserNamespaceUnlocked(safeUid);
    });
  },

  async rotateAccountKey(identity: CacheContextIdentity): Promise<{ kid: string }> {
    assertSessionMatches(identity);
    monotonicKeyEpoch += 1;

    return withSessionKeyLock(async () => {
      const current = assertSessionMatches(identity);
      const nextKeyEpoch = ++monotonicKeyEpoch;
      const newDek = await generateRandomDek();
      const newKid = await generateKid();

      try {
        await persistDekRecord(current.userId, newKid, newDek);
      } catch (err: any) {
        zeroBuffer(newDek);
        throw new EncryptedCacheCryptoError(
          'STORAGE_FAILURE',
          err?.message || 'Unable to persist rotated cache key'
        );
      }

      zeroBuffer(current.dekBytes);
      activeSession = {
        userId: current.userId,
        kid: newKid,
        dekBytes: newDek,
        sessionGeneration: current.sessionGeneration,
        keyEpoch: nextKeyEpoch,
      };

      await drainPendingKeyLocks();
      // Disposable warm-start caches under old kid are purged cleanly upon rotation
      await purgeUserNamespaceUnlocked(current.userId);
      return { kid: newKid };
    });
  },

  async getJson<T>(
    logicalKey: string,
    identity: CacheContextIdentity,
    options: EncryptedCacheReadOptions = {}
  ): Promise<T | null> {
    let keyInfo: { safeUid: string; keyHash: string; storageKey: string };
    try {
      keyInfo = await computeLogicalStorageKey(identity?.userId, logicalKey);
    } catch {
      return null;
    }

    return withKeyOpLock(keyInfo.storageKey, async () => {
      let snapshot: {
        userId: string;
        kid: string;
        dekBytes: Uint8Array;
        sessionGeneration: number;
        keyEpoch: number;
      };
      try {
        const s = assertSessionMatches(identity);
        snapshot = {
          userId: s.userId,
          kid: s.kid,
          dekBytes: new Uint8Array(s.dekBytes),
          sessionGeneration: s.sessionGeneration,
          keyEpoch: s.keyEpoch,
        };
      } catch {
        return null;
      }

      try {
        const rawEnvelope = await AsyncStorage.getItem(keyInfo.storageKey);
        if (!rawEnvelope) return null;

        const { plaintextUtf8 } = await openUtf8Envelope({
          rawEnvelope,
          keyBytes: snapshot.dekBytes,
          expectedKid: snapshot.kid,
          userId: snapshot.userId,
          keyHash: keyInfo.keyHash,
          allowExpired: Boolean(options.allowExpired),
        });

        // Re-verify active session identity, generation, and kid AFTER async decrypt before returning plaintext
        if (!assertSameSnapshot(snapshot)) {
          return null;
        }

        const parsed = JSON.parse(plaintextUtf8) as T;

        // Debounced in-memory LRU touch (flushed every 5s or on background/write instead of rewriting full index on every read)
        if (assertSameSnapshot(snapshot)) {
          scheduleLruTouch(snapshot.userId, keyInfo.storageKey, Date.now());
        }

        return parsed;
      } catch (err: any) {
        const code: EncryptedCacheErrorCode =
          err instanceof EncryptedCacheCryptoError ? err.code : 'MALFORMED_ENVELOPE';

        recordEvent('warn', 'offline', 'Encrypted cache entry invalidated', {
          code,
          keyPrefix: logicalKey.slice(0, 24),
        });

        // Self-heal corrupted, tampered, expired, or wrong-kid entries
        await AsyncStorage.removeItem(keyInfo.storageKey).catch(() => {});
        const idxLockKey = buildUserIndexStorageKey(snapshot.userId);
        await withKeyOpLock(idxLockKey, async () => {
          const doc = await readLruIndex(snapshot.userId);
          if (doc.entries[keyInfo.storageKey]) {
            delete doc.entries[keyInfo.storageKey];
            await writeLruIndex(snapshot.userId, doc).catch(() => {});
          }
        }).catch(() => {});
        return null;
      } finally {
        zeroBuffer(snapshot.dekBytes);
      }
    });
  },

  async setJson<T>(
    logicalKey: string,
    value: T,
    identity: CacheContextIdentity,
    options: EncryptedCacheWriteOptions = {}
  ): Promise<EncryptedCacheSetResult> {
    if (value === undefined) {
      return { stored: false, reason: 'MALFORMED_ENVELOPE' };
    }

    let serialized = '';
    try {
      serialized = JSON.stringify(value);
    } catch {
      return { stored: false, reason: 'MALFORMED_ENVELOPE' };
    }
    if (!serialized) {
      return { stored: false, reason: 'MALFORMED_ENVELOPE' };
    }

    let plaintextBytes: Uint8Array;
    try {
      plaintextBytes = encodeUtf8Strict(serialized);
    } catch {
      return { stored: false, reason: 'MALFORMED_ENVELOPE' };
    }

    if (plaintextBytes.length > MAX_ENCRYPTED_CACHE_PLAINTEXT_BYTES) {
      return { stored: false, reason: 'PAYLOAD_TOO_LARGE' };
    }

    let keyInfo: { safeUid: string; keyHash: string; storageKey: string };
    try {
      keyInfo = await computeLogicalStorageKey(identity?.userId, logicalKey);
    } catch (err: any) {
      return {
        stored: false,
        reason: err instanceof EncryptedCacheCryptoError ? err.code : 'SESSION_MISMATCH',
      };
    }

    const requestedTtl =
      typeof options.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs > 0
        ? Math.min(Math.floor(options.ttlMs), MAX_ENCRYPTED_CACHE_TTL_MS)
        : DEFAULT_ENCRYPTED_CACHE_TTL_MS;

    return withKeyOpLock(keyInfo.storageKey, async () => {
      let snapshot: {
        userId: string;
        kid: string;
        dekBytes: Uint8Array;
        sessionGeneration: number;
        keyEpoch: number;
      };
      try {
        const s = assertSessionMatches(identity);
        snapshot = {
          userId: s.userId,
          kid: s.kid,
          dekBytes: new Uint8Array(s.dekBytes),
          sessionGeneration: s.sessionGeneration,
          keyEpoch: s.keyEpoch,
        };
      } catch {
        return { stored: false, reason: 'SESSION_MISMATCH' };
      }

      try {
        const now = Date.now();
        const exp = now + requestedTtl;

        const envelope = await sealUtf8Envelope({
          keyBytes: snapshot.dekBytes,
          kid: snapshot.kid,
          userId: snapshot.userId,
          keyHash: keyInfo.keyHash,
          exp,
          plaintextUtf8: serialized,
        });

        const encodedEnvelope = JSON.stringify(envelope);

        // Critical race guard: re-verify active userId, generation, and kid immediately before commit
        if (!assertSameSnapshot(snapshot)) {
          return { stored: false, reason: 'SESSION_MISMATCH' };
        }

        const envelopeBytes = encodeUtf8Strict(encodedEnvelope).length;
        const idxLockKey = buildUserIndexStorageKey(snapshot.userId);
        await withKeyOpLock(idxLockKey, async () => {
          if (!assertSameSnapshot(snapshot)) {
            throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Session became stale before index commit');
          }
          const updatedIndex = await evictIfOverBudget(
            snapshot.userId,
            keyInfo.storageKey,
            envelopeBytes,
            snapshot.kid,
            now
          );
          if (!assertSameSnapshot(snapshot)) {
            throw new EncryptedCacheCryptoError('SESSION_MISMATCH', 'Session became stale before cache write');
          }
          await AsyncStorage.setItem(keyInfo.storageKey, encodedEnvelope);
          updatedIndex.entries[keyInfo.storageKey] = {
            storageKey: keyInfo.storageKey,
            ciphertextBytes: envelopeBytes,
            kid: snapshot.kid,
            updatedAt: now,
            lastAccessedAt: now,
            exp,
          };
          await writeLruIndex(snapshot.userId, updatedIndex).catch(() => {});
        });

        return { stored: true };
      } catch (err: any) {
        const reason: EncryptedCacheErrorCode =
          err instanceof EncryptedCacheCryptoError ? err.code : 'STORAGE_FAILURE';
        return { stored: false, reason };
      } finally {
        zeroBuffer(snapshot.dekBytes);
      }
    });
  },

  async remove(logicalKey: string, identity: CacheContextIdentity): Promise<void> {
    let keyInfo: { safeUid: string; keyHash: string; storageKey: string };
    try {
      keyInfo = await computeLogicalStorageKey(identity?.userId, logicalKey);
    } catch {
      return;
    }

    await withKeyOpLock(keyInfo.storageKey, async () => {
      try {
        assertSessionMatches(identity);
      } catch {
        return;
      }
      await AsyncStorage.removeItem(keyInfo.storageKey).catch(() => {});
      const idxLockKey = buildUserIndexStorageKey(keyInfo.safeUid);
      await withKeyOpLock(idxLockKey, async () => {
        const doc = await readLruIndex(keyInfo.safeUid);
        if (doc.entries[keyInfo.storageKey]) {
          delete doc.entries[keyInfo.storageKey];
          await writeLruIndex(keyInfo.safeUid, doc).catch(() => {});
        }
      }).catch(() => {});
    });
  },

  async purgeUserNamespace(userId: string): Promise<{ removedKeys: string[] }> {
    const safeUid = sanitizeEncryptedCacheUserId(userId);
    if (!safeUid) return { removedKeys: [] };
    return withSessionKeyLock(() => purgeUserNamespaceUnlocked(safeUid));
  },
};

export function _resetEncryptedCacheForTests(): void {
  for (const uid of Array.from(pendingLruFlushTimers.keys())) {
    clearPendingLruForUser(uid);
  }
  pendingLruTouches.clear();
  monotonicGeneration = 0;
  monotonicKeyEpoch = 0;
  clearInMemorySession();
  keyLocks.clear();
  sessionLockTail = Promise.resolve();
}

export default EncryptedCacheService;
