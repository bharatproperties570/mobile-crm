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
import { storage } from './storage';
import {
  AUTH_ASYNC_DIRTY_KEY,
  AUTH_ASYNC_TX_KEY,
  AUTH_CACHE_DIRTY_KEY,
  AUTH_CACHE_OWNER_KEY,
  AUTH_CREDENTIAL_TX_KEY,
  isSentinelBlocked,
  readFsDirtySentinel,
  readFsTxSentinel,
} from './authCacheKeys';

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

export type PilotCacheFailureReason =
  | EncryptedCacheErrorCode
  | 'READBACK_MISMATCH'
  | 'OWNERSHIP_UNVERIFIED';

export interface PilotCacheReadResult<T> {
  value: T | null;
  source: 'encrypted' | 'migrated' | 'miss' | 'skipped' | 'migration_failed' | 'ownership_rejected';
  reason?: PilotCacheFailureReason;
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
  users: {
    logicalKey: 'pilot.directory.users.v1',
    legacyKey: '@cache_users',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isLookupArray,
  } satisfies PilotCacheKeySpec<any[]>,
  teams: {
    logicalKey: 'pilot.directory.teams.v1',
    legacyKey: '@cache_teams',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isLookupArray,
  } satisfies PilotCacheKeySpec<any[]>,
  projects: {
    logicalKey: 'pilot.directory.projects.v1',
    legacyKey: '@cache_projects',
    ttlMs: DEFAULT_ENCRYPTED_CACHE_TTL_MS,
    validate: isLookupArray,
  } satisfies PilotCacheKeySpec<any[]>,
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

/**
 * Verifies durable SecureStore + sentinel evidence proving that any legacy AsyncStorage
 * cache entries belong strictly to `verified.userId` and did not survive an unverified
 * upgrade, incomplete logout/login, or cross-account transition.
 * Never relies solely on process-local flags; always reads durable SecureStore state.
 */
export async function verifyDurableLegacyOwnership(
  verified: CacheContextIdentity
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const [
      rawOwner,
      savedToken,
      savedUserRaw,
      dirtyFlag,
      asyncDirtyFlag,
      fsDirtyFlag,
      txFlag,
      asyncTxFlag,
      fsTxFlag,
    ] = await Promise.all([
      storage.getItemStrict(AUTH_CACHE_OWNER_KEY),
      storage.getItemStrict('authToken'),
      storage.getItemStrict('userData'),
      storage.getItemStrict(AUTH_CACHE_DIRTY_KEY),
      AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY),
      readFsDirtySentinel(),
      storage.getItemStrict(AUTH_CREDENTIAL_TX_KEY),
      AsyncStorage.getItem(AUTH_ASYNC_TX_KEY),
      readFsTxSentinel(),
    ]);

    const sentinelValues = [
      dirtyFlag,
      asyncDirtyFlag,
      fsDirtyFlag,
      txFlag,
      asyncTxFlag,
      fsTxFlag,
    ];
    if (sentinelValues.some(isSentinelBlocked)) {
      return { ok: false, reason: 'DIRTY_OR_TX_PENDING' };
    }

    if (typeof savedToken !== 'string' || !savedToken.trim()) {
      return { ok: false, reason: 'MISSING_AUTH_TOKEN' };
    }

    if (typeof savedUserRaw !== 'string' || !savedUserRaw.trim()) {
      return { ok: false, reason: 'MISSING_USER_DATA' };
    }

    let parsedUser: any;
    try {
      parsedUser = JSON.parse(savedUserRaw);
    } catch {
      return { ok: false, reason: 'MALFORMED_USER_DATA' };
    }

    if (!parsedUser || typeof parsedUser !== 'object' || Array.isArray(parsedUser)) {
      return { ok: false, reason: 'MALFORMED_USER_DATA' };
    }

    const rawSavedUid = parsedUser._id ?? parsedUser.id;
    const rawSavedUidStr =
      typeof rawSavedUid === 'string' || typeof rawSavedUid === 'number'
        ? String(rawSavedUid)
        : '';
    const canonicalSavedUid = rawSavedUidStr ? sanitizeEncryptedCacheUserId(rawSavedUidStr) : null;
    if (!canonicalSavedUid || canonicalSavedUid !== rawSavedUidStr || canonicalSavedUid !== verified.userId) {
      return { ok: false, reason: 'USER_DATA_MISMATCH' };
    }

    if (typeof rawOwner !== 'string' || !rawOwner) {
      return { ok: false, reason: 'MISSING_OWNER' };
    }
    if (rawOwner.trim() !== rawOwner) {
      return { ok: false, reason: 'MALFORMED_OWNER' };
    }
    const canonicalOwner = sanitizeEncryptedCacheUserId(rawOwner);
    if (!canonicalOwner || canonicalOwner !== rawOwner) {
      return { ok: false, reason: 'MALFORMED_OWNER' };
    }
    if (rawOwner !== verified.userId) {
      return { ok: false, reason: 'OWNER_MISMATCH' };
    }

    const active = getActiveEncryptedCacheSessionInfo();
    if (!active || active.userId !== verified.userId || active.sessionGeneration !== verified.sessionGeneration) {
      return { ok: false, reason: 'SESSION_MISMATCH' };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'STORAGE_UNREADABLE' };
  }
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
 *   1. Identity, active encrypted session, AND durable SecureStore cache ownership match strictly.
 *   2. Legacy plaintext value is read and schema-validated.
 *   3. Encrypted write persists cleanly.
 *   4. Encrypted readback matches the written value.
 *   5. Encrypted migration completion marker is persisted.
 *   6. Identity and durable ownership are revalidated after async steps.
 *   7. Legacy plaintext key is deleted.
 * If any check fails, legacy data is NEVER exposed to the caller.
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
    // Fall through cleanly only if eligible for initial verified legacy migration
  }

  const allowLegacy =
    options?.allowLegacyMigration !== false &&
    !blockedByTransition &&
    Boolean(spec.legacyKey);

  if (!allowLegacy || !spec.legacyKey) {
    return { value: null, source: 'miss' };
  }

  if (!resolveVerifiedPilotIdentity(session)) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  const alreadyMigrated = await hasCompletedMigrationMarker(spec.logicalKey, verified);
  if (alreadyMigrated) {
    // Do not serve stale plaintext after completed migration; opportunistically sweep undeleted legacy key if ownership holds
    const ownerStillValid = await verifyDurableLegacyOwnership(verified);
    if (ownerStillValid.ok) {
      await AsyncStorage.removeItem(spec.legacyKey).catch(() => {});
    }
    return { value: null, source: 'miss' };
  }

  // Step 1: Verify durable SecureStore cache ownership before touching legacy AsyncStorage key
  const ownership = await verifyDurableLegacyOwnership(verified);
  if (!ownership.ok) {
    recordEvent('warn', 'offline', 'Skipped legacy cache migration: ownership unverified', {
      logicalKey: spec.logicalKey,
      reason: ownership.reason || 'OWNERSHIP_UNVERIFIED',
    });
    return { value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' };
  }

  // Step 2: Read and validate legacy plaintext value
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

  const ownershipBeforeWrite = await verifyDurableLegacyOwnership(verifiedBeforeWrite);
  if (!ownershipBeforeWrite.ok) {
    return { value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' };
  }

  // Step 3: Encrypt and persist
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
    recordEvent('warn', 'offline', 'Pilot cache migration write failed; preserving legacy entry', {
      logicalKey: spec.logicalKey,
      reason: writeRes.reason || 'STORAGE_FAILURE',
    });
    return { value: null, source: 'migration_failed', reason: writeRes.reason || 'STORAGE_FAILURE' };
  }

  const verifiedAfterWrite = resolveVerifiedPilotIdentity(session);
  if (
    !verifiedAfterWrite ||
    verifiedAfterWrite.userId !== verified.userId ||
    verifiedAfterWrite.sessionGeneration !== verified.sessionGeneration
  ) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  // Step 4: Read back and verify
  let readback: T | null = null;
  try {
    readback = await EncryptedCacheService.getJson<T>(spec.logicalKey, verifiedBeforeWrite);
  } catch {
    readback = null;
  }

  const verifiedAfterReadback = resolveVerifiedPilotIdentity(session);
  if (
    !verifiedAfterReadback ||
    verifiedAfterReadback.userId !== verified.userId ||
    verifiedAfterReadback.sessionGeneration !== verified.sessionGeneration
  ) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  if (
    readback === null ||
    (spec.validate && !spec.validate(readback)) ||
    !valuesMatchJson(readback, parsedLegacy)
  ) {
    await EncryptedCacheService.remove(spec.logicalKey, verifiedBeforeWrite).catch(() => {});
    recordEvent('warn', 'offline', 'Pilot cache migration readback failed; preserving legacy entry', {
      logicalKey: spec.logicalKey,
    });
    return { value: null, source: 'migration_failed', reason: 'READBACK_MISMATCH' };
  }

  // Step 5: Persist migration completion marker
  const markerStored = await persistMigrationMarker(spec.logicalKey, verifiedBeforeWrite);
  if (!markerStored) {
    await EncryptedCacheService.remove(spec.logicalKey, verifiedBeforeWrite).catch(() => {});
    recordEvent('warn', 'offline', 'Pilot cache migration marker failed; preserving legacy entry', {
      logicalKey: spec.logicalKey,
    });
    return { value: null, source: 'migration_failed', reason: 'STORAGE_FAILURE' };
  }

  // Step 6: Revalidate identity and durable ownership before deleting legacy plaintext
  const verifiedBeforeDelete = resolveVerifiedPilotIdentity(session);
  if (
    !verifiedBeforeDelete ||
    verifiedBeforeDelete.userId !== verified.userId ||
    verifiedBeforeDelete.sessionGeneration !== verified.sessionGeneration
  ) {
    return { value: null, source: 'skipped', reason: 'SESSION_MISMATCH' };
  }

  const ownershipBeforeDelete = await verifyDurableLegacyOwnership(verifiedBeforeDelete);
  if (!ownershipBeforeDelete.ok) {
    return { value: null, source: 'ownership_rejected', reason: 'OWNERSHIP_UNVERIFIED' };
  }

  // Step 7: Delete legacy plaintext; even if delete throws transiently, encrypted value + marker are verified
  // so stale plaintext cannot become eligible for fallback on subsequent reads.
  try {
    await AsyncStorage.removeItem(spec.legacyKey);
  } catch {
    recordEvent('warn', 'offline', 'Legacy plaintext delete failed after verified migration; marker remains armed', {
      logicalKey: spec.logicalKey,
    });
  }

  return { value: readback, source: 'migrated' };
}

/**
 * Encrypts and stores fresh reference data under the verified user's namespace,
 * persisting the migration marker and removing any legacy plaintext key only after
 * encrypted persistence succeeds.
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

  // Always record migration completion & remove legacy plaintext after a completed encrypted write
  // so stale plaintext can never become eligible for fallback on later expiry/corruption.
  await persistMigrationMarker(spec.logicalKey, verified);
  if (spec.legacyKey) {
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
