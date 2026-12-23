import AsyncStorage from '@react-native-async-storage/async-storage';
import EncryptedCacheService, {
  CacheContextIdentity,
  DEFAULT_ENCRYPTED_CACHE_TTL_MS,
  MAX_ENCRYPTED_CACHE_TTL_MS,
  getActiveEncryptedCacheSessionInfo,
  sanitizeEncryptedCacheUserId,
} from './encryptedCache.service';
import { EncryptedCacheErrorCode } from './crypto/nativeAesGcm';
import { recordEvent } from './observability.service';

export interface PilotCacheSessionInput {
  isAuthenticated: boolean;
  userId?: string | null;
  sessionGeneration?: number | null;
  cleanupUncertain?: boolean;
}

export interface PilotCacheKeySpec<T = unknown> {
  logicalKey: string;
  legacyKey?: string;
  ttlMs?: number;
  validate?: (value: unknown) => value is T;
}

export interface PilotCacheReadResult<T> {
  value: T | null;
  source: 'encrypted' | 'migrated' | 'miss' | 'skipped' | 'migration_failed';
  reason?: EncryptedCacheErrorCode | 'READBACK_MISMATCH';
}

export interface PilotCacheWriteResult {
  stored: boolean;
  reason?: EncryptedCacheErrorCode;
}

const isLookupArray = (value: unknown): value is any[] => Array.isArray(value);
const isNonNullObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object';

/**
 * Controlled Pilot Cache Family:
 * Reference lookups & UI field schemas cached by LookupContext (zero PII, zero tokens, read-only reference config).
 */
export const PILOT_LOOKUP_CACHE_SPECS = {
  lookups: {
    logicalKey: 'pilot.lookups.catalog.v1',
    legacyKey: '@cache_lookups',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isLookupArray,
  } satisfies PilotCacheKeySpec<any[]>,
  propertyConfig: {
    logicalKey: 'pilot.lookups.property_config.v1',
    legacyKey: '@cache_property_config',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isNonNullObject,
  } satisfies PilotCacheKeySpec<Record<string, any>>,
  masterFields: {
    logicalKey: 'pilot.lookups.master_fields.v1',
    legacyKey: '@cache_master_fields',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isNonNullObject,
  } satisfies PilotCacheKeySpec<Record<string, any>>,
  leadMasterFields: {
    logicalKey: 'pilot.lookups.lead_master_fields.v1',
    legacyKey: '@cache_lead_master_fields',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isNonNullObject,
  } satisfies PilotCacheKeySpec<Record<string, any>>,
  dealMasterFields: {
    logicalKey: 'pilot.lookups.deal_master_fields.v1',
    legacyKey: '@cache_deal_master_fields',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isNonNullObject,
  } satisfies PilotCacheKeySpec<Record<string, any>>,
} as const;

interface ObservedSessionSnapshot {
  userId: string;
  kid: string;
}

interface MigrationMarkerDoc {
  v: 1;
  migratedAt: number;
}

let observedSession: ObservedSessionSnapshot | null = null;
let legacyFallbackBlockedByTransition = false;

function buildMigrationMarkerKey(logicalKey: string): string {
  return `${logicalKey}.__migrated`;
}

function observeActiveSessionTransition(active: {
  userId: string;
  kid: string;
  sessionGeneration: number;
}): boolean {
  if (!observedSession) {
    observedSession = { userId: active.userId, kid: active.kid };
    return legacyFallbackBlockedByTransition;
  }
  if (observedSession.userId !== active.userId || observedSession.kid !== active.kid) {
    legacyFallbackBlockedByTransition = true;
    observedSession = { userId: active.userId, kid: active.kid };
  }
  return legacyFallbackBlockedByTransition;
}

export function markPilotCacheLogoutOrSwitch(): void {
  legacyFallbackBlockedByTransition = true;
}

export function _resetPilotCacheAdapterForTests(): void {
  observedSession = null;
  legacyFallbackBlockedByTransition = false;
}

/**
 * Verifies authenticated session identity against the live EncryptedCacheService session key.
 * Returns null on missing/ambiguous userId, zero/stale sessionGeneration, inactive DEK, or account mismatch.
 */
export function resolveVerifiedPilotIdentity(
  session: PilotCacheSessionInput | null | undefined
): CacheContextIdentity | null {
  if (!session || session.isAuthenticated !== true || session.cleanupUncertain === true) {
    return null;
  }

  const safeUid = sanitizeEncryptedCacheUserId(session.userId);
  if (!safeUid) {
    return null;
  }

  const gen = session.sessionGeneration;
  if (typeof gen !== 'number' || !Number.isInteger(gen) || gen <= 0) {
    return null;
  }

  const active = getActiveEncryptedCacheSessionInfo();
  if (!active) {
    return null;
  }

  if (active.userId !== safeUid || active.sessionGeneration !== gen) {
    return null;
  }

  return {
    userId: safeUid,
    sessionGeneration: gen,
  };
}

function valuesMatchJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

async function hasCompletedMigrationMarker(
  logicalKey: string,
  identity: CacheContextIdentity
): Promise<boolean> {
  try {
    const marker = await EncryptedCacheService.getJson<MigrationMarkerDoc>(
      buildMigrationMarkerKey(logicalKey),
      identity,
      { allowExpired: true }
    );
    return Boolean(marker && marker.v === 1);
  } catch {
    return false;
  }
}

async function persistMigrationMarker(
  logicalKey: string,
  identity: CacheContextIdentity
): Promise<boolean> {
  try {
    const res = await EncryptedCacheService.setJson(
      buildMigrationMarkerKey(logicalKey),
      { v: 1, migratedAt: Date.now() } satisfies MigrationMarkerDoc,
      identity,
      { ttlMs: MAX_ENCRYPTED_CACHE_TTL_MS }
    );
    return res.stored === true;
  } catch {
    return false;
  }
}

/**
 * Reads an encrypted cache entry for the verified session, performing a single controlled
 * legacy-to-encrypted migration only when:
 *   - Identity and active encrypted session match strictly.
 *   - No logout or cross-account transition has occurred.
 *   - Migration has not already completed for this key/user.
 *   - Encrypted write + readback verification both succeed before deleting legacy plaintext.
 */
export async function readPilotCacheJson<T>(
  spec: PilotCacheKeySpec<T>,
  session: PilotCacheSessionInput | null | undefined,
  options?: { allowLegacyMigration?: boolean }
): Promise<PilotCacheReadResult<T>> {
  const verified = resolveVerifiedPilotIdentity(session);
  if (!verified) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  const activeBefore = getActiveEncryptedCacheSessionInfo();
  if (!activeBefore || activeBefore.userId !== verified.userId || activeBefore.sessionGeneration !== verified.sessionGeneration) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }
  const blockedByTransition = observeActiveSessionTransition(activeBefore);

  try {
    const encryptedValue = await EncryptedCacheService.getJson<T>(spec.logicalKey, verified);
    if (encryptedValue !== null) {
      if (!spec.validate || spec.validate(encryptedValue)) {
        return { value: encryptedValue, source: 'encrypted' };
      }
      await EncryptedCacheService.remove(spec.logicalKey, verified).catch(() => {});
    }
  } catch {
    // Fall through cleanly only if eligible for initial unmigrated legacy migration
  }

  const allowLegacy =
    options?.allowLegacyMigration !== false &&
    !blockedByTransition &&
    Boolean(spec.legacyKey);

  if (!allowLegacy || !spec.legacyKey) {
    return { value: null, source: 'miss' };
  }

  // Re-verify identity before checking migration marker or touching legacy storage
  if (!resolveVerifiedPilotIdentity(session)) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  const alreadyMigrated = await hasCompletedMigrationMarker(spec.logicalKey, verified);
  if (alreadyMigrated) {
    // Do not serve stale plaintext after a completed migration
    return { value: null, source: 'miss' };
  }

  let legacyRaw: string | null = null;
  try {
    legacyRaw = await AsyncStorage.getItem(spec.legacyKey);
  } catch {
    return { value: null, source: 'miss' };
  }

  if (!legacyRaw) {
    return { value: null, source: 'miss' };
  }

  let parsedLegacy: unknown;
  try {
    parsedLegacy = JSON.parse(legacyRaw);
  } catch {
    await AsyncStorage.removeItem(spec.legacyKey).catch(() => {});
    return { value: null, source: 'miss' };
  }

  if (spec.validate && !spec.validate(parsedLegacy)) {
    await AsyncStorage.removeItem(spec.legacyKey).catch(() => {});
    return { value: null, source: 'miss' };
  }

  const verifiedBeforeWrite = resolveVerifiedPilotIdentity(session);
  if (
    !verifiedBeforeWrite ||
    verifiedBeforeWrite.userId !== verified.userId ||
    verifiedBeforeWrite.sessionGeneration !== verified.sessionGeneration
  ) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  let writeRes: PilotCacheWriteResult;
  try {
    writeRes = await EncryptedCacheService.setJson(
      spec.logicalKey,
      parsedLegacy as T,
      verifiedBeforeWrite,
      { ttlMs: spec.ttlMs ?? DEFAULT_ENCRYPTED_CACHE_TTL_MS }
    );
  } catch {
    return { value: null, source: 'migration_failed', reason: 'STORAGE_FAILURE' };
  }

  if (!writeRes.stored) {
    // Critical zero-leak safety: never delete legacy entry if encryption or storage failed
    recordEvent('warn', 'offline', 'Pilot cache migration write failed; preserving legacy entry', {
      logicalKey: spec.logicalKey,
      reason: writeRes.reason || 'STORAGE_FAILURE',
    });
    return { value: null, source: 'migration_failed', reason: writeRes.reason || 'STORAGE_FAILURE' };
  }

  let readback: T | null = null;
  try {
    readback = await EncryptedCacheService.getJson<T>(spec.logicalKey, verifiedBeforeWrite);
  } catch {
    readback = null;
  }

  if (
    readback === null ||
    (spec.validate && !spec.validate(readback)) ||
    !valuesMatchJson(readback, parsedLegacy)
  ) {
    // Do not delete legacy entry if readback verification failed
    await EncryptedCacheService.remove(spec.logicalKey, verifiedBeforeWrite).catch(() => {});
    recordEvent('warn', 'offline', 'Pilot cache migration readback failed; preserving legacy entry', {
      logicalKey: spec.logicalKey,
    });
    return { value: null, source: 'migration_failed', reason: 'READBACK_MISMATCH' };
  }

  const markerStored = await persistMigrationMarker(spec.logicalKey, verifiedBeforeWrite);
  if (!markerStored) {
    await EncryptedCacheService.remove(spec.logicalKey, verifiedBeforeWrite).catch(() => {});
    return { value: null, source: 'migration_failed', reason: 'STORAGE_FAILURE' };
  }

  const verifiedBeforeDelete = resolveVerifiedPilotIdentity(session);
  if (
    !verifiedBeforeDelete ||
    verifiedBeforeDelete.userId !== verified.userId ||
    verifiedBeforeDelete.sessionGeneration !== verified.sessionGeneration
  ) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  // Only delete legacy plaintext after encrypted write, readback equality, and marker persistence succeed
  await AsyncStorage.removeItem(spec.legacyKey).catch(() => {});
  return { value: readback, source: 'migrated' };
}

/**
 * Encrypts and stores fresh reference data under the verified user's namespace,
 * removing any legacy plaintext key only after encrypted persistence succeeds.
 */
export async function writePilotCacheJson<T>(
  spec: PilotCacheKeySpec<T>,
  value: T,
  session: PilotCacheSessionInput | null | undefined,
  options?: { ttlMs?: number }
): Promise<PilotCacheWriteResult> {
  const verified = resolveVerifiedPilotIdentity(session);
  if (!verified) {
    return { stored: false, reason: 'SESSION_MISMATCH' };
  }

  const active = getActiveEncryptedCacheSessionInfo();
  if (!active || active.userId !== verified.userId || active.sessionGeneration !== verified.sessionGeneration) {
    return { stored: false, reason: 'SESSION_MISMATCH' };
  }
  observeActiveSessionTransition(active);

  if (spec.validate && !spec.validate(value)) {
    return { stored: false, reason: 'MALFORMED_ENVELOPE' };
  }

  let res: PilotCacheWriteResult;
  try {
    res = await EncryptedCacheService.setJson(spec.logicalKey, value, verified, {
      ttlMs: options?.ttlMs ?? spec.ttlMs ?? DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    });
  } catch {
    res = { stored: false, reason: 'STORAGE_FAILURE' };
  }

  if (!res.stored) {
    recordEvent('warn', 'offline', 'Pilot cache encrypted write skipped or failed', {
      logicalKey: spec.logicalKey,
      reason: res.reason || 'STORAGE_FAILURE',
    });
    return res;
  }

  const markerStored = await persistMigrationMarker(spec.logicalKey, verified);
  if (markerStored && spec.legacyKey) {
    const stillVerified = resolveVerifiedPilotIdentity(session);
    if (
      stillVerified &&
      stillVerified.userId === verified.userId &&
      stillVerified.sessionGeneration === verified.sessionGeneration
    ) {
      await AsyncStorage.removeItem(spec.legacyKey).catch(() => {});
    }
  }

  return res;
}

export async function removePilotCacheJson<T>(
  spec: PilotCacheKeySpec<T>,
  session: PilotCacheSessionInput | null | undefined
): Promise<void> {
  const verified = resolveVerifiedPilotIdentity(session);
  if (!verified) return;
  await EncryptedCacheService.remove(spec.logicalKey, verified).catch(() => {});
  await EncryptedCacheService.remove(buildMigrationMarkerKey(spec.logicalKey), verified).catch(() => {});
}
