import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';
import { storage } from './storage';
import { recordEvent, reportError } from './observability.service';

// Legacy AsyncStorage keys retained strictly for zero-loss migration & logout purge
export const OFFLINE_QUEUE_STORAGE_KEY = '@offline_mutation_queue';
export const LEGACY_RENTAL_OUTBOX_STORAGE_KEY = '@rental_field_offline_outbox_v1';
export const SECURE_QUEUE_INDEX_KEY = 'offline_mutation_index';
export const SECURE_MUTATION_KEY_PREFIX = 'offline_mut_';

export const MAX_OFFLINE_QUEUE_SIZE = 25;
export const MAX_OFFLINE_ATTEMPTS = 5;
export const OFFLINE_QUEUE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const SECURE_ITEM_SOFT_LIMIT_BYTES = 1800;
export const MAX_CHUNKS_PER_SECURE_ITEM = 8;
export const MAX_INDEX_CHUNKS = Math.max(MAX_CHUNKS_PER_SECURE_ITEM, 16);
export const MAX_PROTECTED_ITEM_BYTES = SECURE_ITEM_SOFT_LIMIT_BYTES * MAX_CHUNKS_PER_SECURE_ITEM;

export class RollbackVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RollbackVerificationError';
  }
}

export interface OfflineMigrationStatus {
  status: 'idle' | 'ok' | 'blocked' | 'corrupted';
  migratedCount: number;
  capacityExceeded: boolean;
  unmigratedKeys: string[];
  rollbackFailed?: boolean;
  error?: string;
}

let lastMigrationStatus: OfflineMigrationStatus = {
  status: 'idle',
  migratedCount: 0,
  capacityExceeded: false,
  unmigratedKeys: [],
  rollbackFailed: false,
};

export function getLastOfflineMigrationStatus(): OfflineMigrationStatus {
  return { ...lastMigrationStatus, unmigratedKeys: [...lastMigrationStatus.unmigratedKeys] };
}

export type OfflineMutationMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type OfflineMutationStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface QueuedMutation {
  id: string;
  method: OfflineMutationMethod;
  url: string;
  payload: Record<string, any>;
  idempotencyKey: string;
  actionType?: string;
  entityLabel?: string;
  createdAt: string;
  attempts: number;
  status: OfflineMutationStatus;
  lastError?: string;
  httpStatus?: number;
}

export interface OfflineFlushSummary {
  synced: number;
  conflicts: number;
  failed: number;
  remaining: number;
  abortedForAuth: boolean;
}

let inFlightFlush: Promise<OfflineFlushSummary> | null = null;
let queueMutex: Promise<void> = Promise.resolve();

function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = queueMutex;
  let release!: () => void;
  queueMutex = new Promise<void>((res) => {
    release = res;
  });
  return prev.then(fn).finally(() => release());
}

export function createIdempotencyKey(prefix = 'crm'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function isNetworkOfflineError(error: any): boolean {
  if (!error) return false;
  if (!error.response && (error.request || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED')) {
    return true;
  }
  const msg = String(error.message || '').toLowerCase();
  return msg.includes('network error') || msg.includes('timeout') || msg.includes('offline');
}

function sanitizeFlatPrimitives(obj: any, maxKeys = 15, maxStrLen = 80): Record<string, any> | undefined {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const out: Record<string, any> = {};
  let count = 0;
  for (const [k, v] of Object.entries(obj)) {
    if (count >= maxKeys) break;
    if (/token|password|secret|phone|email|mobile/i.test(k)) continue;
    if (typeof v === 'string') {
      out[k] = v.slice(0, maxStrLen);
      count += 1;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
      count += 1;
    } else if (typeof v === 'boolean') {
      out[k] = v;
      count += 1;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizePhotoEvidenceList(arr: any): Array<{ category?: string; roomOrCategory?: string; url: string; caption?: string }> | undefined {
  if (!Array.isArray(arr)) return undefined;
  const cleaned = arr
    .filter((p) => p && typeof p.url === 'string' && !p.url.includes('X-Amz-'))
    .slice(0, 10)
    .map((p) => ({
      ...(p.category ? { category: String(p.category).slice(0, 50) } : {}),
      ...(p.roomOrCategory ? { roomOrCategory: String(p.roomOrCategory).slice(0, 50) } : {}),
      url: String(p.url).slice(0, 280),
      ...(p.caption ? { caption: String(p.caption).slice(0, 100) } : {}),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Minimize offline mutation payload to exclude sensitive PII (phones/emails), tokens,
 * binary blobs, and bulky nested entity trees before persisting locally.
 *
 * Server-side X-Idempotency-Key enforcement is active on POST /api/activities
 * (actor-scoped partial unique index) and POST /api/bookings/:id/payments.
 * Client key reuse + single-flight lock + server deduplication prevent duplicates across retries/restarts.
 */
export function minimizeOfflinePayload(raw: Record<string, any>, url?: string): Record<string, any> {
  if (!raw || typeof raw !== 'object') return {};

  const normalizedUrl = String(url || '').trim();
  if (normalizedUrl.startsWith('/rental/')) {
    const safeRental: Record<string, any> = {};
    if (raw.idempotencyKey !== undefined) safeRental.idempotencyKey = String(raw.idempotencyKey).slice(0, 120);
    if (raw.capturedAt !== undefined) safeRental.capturedAt = String(raw.capturedAt).slice(0, 60);
    if (raw.status !== undefined) safeRental.status = String(raw.status).slice(0, 40);
    if (raw.tenancyId !== undefined) safeRental.tenancyId = String(raw.tenancyId).slice(0, 80);
    if (typeof raw.overallRating === 'number' && Number.isFinite(raw.overallRating)) safeRental.overallRating = raw.overallRating;
    if (typeof raw.readyToList === 'boolean') safeRental.readyToList = raw.readyToList;
    if (typeof raw.repairsRequired === 'boolean') safeRental.repairsRequired = raw.repairsRequired;
    if (raw.repairDetails !== undefined) safeRental.repairDetails = String(raw.repairDetails).slice(0, 400);
    if (typeof raw.estimatedRepairCost === 'number' && Number.isFinite(raw.estimatedRepairCost)) safeRental.estimatedRepairCost = raw.estimatedRepairCost;
    if (typeof raw.recommendedRent === 'number' && Number.isFinite(raw.recommendedRent)) safeRental.recommendedRent = raw.recommendedRent;
    if (raw.remarks !== undefined) safeRental.remarks = String(raw.remarks).slice(0, 400);
    if (raw.failureReason !== undefined) safeRental.failureReason = String(raw.failureReason).slice(0, 300);
    if (raw.rescheduleDate !== undefined) safeRental.rescheduleDate = String(raw.rescheduleDate).slice(0, 60);
    if (raw.actualMoveInDate !== undefined) safeRental.actualMoveInDate = String(raw.actualMoveInDate).slice(0, 60);
    if (raw.actualMoveOutDate !== undefined) safeRental.actualMoveOutDate = String(raw.actualMoveOutDate).slice(0, 60);

    for (const secKey of ['structural', 'electrical', 'plumbing', 'fixtures', 'safety', 'meterReadings', 'keysAndAccess', 'keysReturned', 'gpsVerification', 'gpsCheckIn']) {
      const cleanedSec = sanitizeFlatPrimitives(raw[secKey], 15, 60);
      if (cleanedSec) safeRental[secKey] = cleanedSec;
    }

    if (raw.tenantFeedback && typeof raw.tenantFeedback === 'object') {
      const cleanedFeedback = sanitizeFlatPrimitives(raw.tenantFeedback, 8, 250);
      if (cleanedFeedback) safeRental.tenantFeedback = cleanedFeedback;
    }

    if (Array.isArray(raw.roomChecklist)) {
      const cleanedRooms = raw.roomChecklist
        .slice(0, 15)
        .map((r) => sanitizeFlatPrimitives(r, 8, 120))
        .filter(Boolean);
      if (cleanedRooms.length > 0) safeRental.roomChecklist = cleanedRooms;
    }

    if (Array.isArray(raw.furnitureApplianceInventory)) {
      const cleanedFurn = raw.furnitureApplianceInventory
        .slice(0, 20)
        .map((f) => sanitizeFlatPrimitives(f, 8, 100))
        .filter(Boolean);
      if (cleanedFurn.length > 0) safeRental.furnitureApplianceInventory = cleanedFurn;
    }

    const photos = sanitizePhotoEvidenceList(raw.photos);
    if (photos) safeRental.photos = photos;
    const evidencePhotos = sanitizePhotoEvidenceList(raw.evidencePhotos);
    if (evidencePhotos) safeRental.evidencePhotos = evidencePhotos;

    return safeRental;
  }

  const safe: Record<string, any> = {};
  if (raw.type !== undefined) safe.type = String(raw.type).slice(0, 60);
  if (raw.subject !== undefined) safe.subject = String(raw.subject).slice(0, 160);
  if (raw.entityType !== undefined) safe.entityType = String(raw.entityType).slice(0, 40);
  if (raw.entityId !== undefined) safe.entityId = String(raw.entityId).slice(0, 80);
  if (raw.priority !== undefined) safe.priority = String(raw.priority).slice(0, 30);
  if (raw.status !== undefined) safe.status = String(raw.status).slice(0, 40);
  if (raw.dueDate !== undefined) safe.dueDate = raw.dueDate;
  if (raw.dueTime !== undefined) safe.dueTime = raw.dueTime;
  if (raw.completedAt !== undefined) safe.completedAt = raw.completedAt;
  if (raw.completionResult !== undefined) safe.completionResult = String(raw.completionResult).slice(0, 120);
  if (typeof raw.isRentalBatch === 'boolean') safe.isRentalBatch = raw.isRentalBatch;

  if (Array.isArray(raw.relatedTo)) {
    safe.relatedTo = raw.relatedTo
      .filter((r) => r && (r.id || r._id))
      .slice(0, 5)
      .map((r) => ({
        id: String(r.id || r._id),
        ...(r.model || r.entityType ? { model: String(r.model || r.entityType) } : {}),
      }));
  }

  if (raw.details && typeof raw.details === 'object') {
    const d = raw.details;
    const safeDetails: Record<string, any> = {};
    if (d.meetingOutcomeStatus !== undefined) safeDetails.meetingOutcomeStatus = String(d.meetingOutcomeStatus).slice(0, 80);
    if (d.callDirection !== undefined) safeDetails.callDirection = String(d.callDirection).slice(0, 40);
    if (d.completionResult !== undefined) safeDetails.completionResult = String(d.completionResult).slice(0, 120);
    if (d.clientFeedback !== undefined) safeDetails.clientFeedback = String(d.clientFeedback).slice(0, 500);
    if (d.completionDate !== undefined) safeDetails.completionDate = d.completionDate;
    if (d.completionTime !== undefined) safeDetails.completionTime = d.completionTime;
    if (typeof d.audioUrl === 'string' && !d.audioUrl.includes('X-Amz-')) {
      safeDetails.audioUrl = d.audioUrl.slice(0, 300);
    }
    if (Object.keys(safeDetails).length > 0) {
      safe.details = safeDetails;
    }
  }

  return safe;
}

export const MAX_JS_DATE_MS = 8_640_000_000_000_000;

function resolveSafeFallbackIso(fallbackIso?: string): string {
  if (typeof fallbackIso === 'string') {
    const trimmed = fallbackIso.trim();
    if (trimmed) {
      const parsedMs = Date.parse(trimmed);
      if (Number.isFinite(parsedMs) && Math.abs(parsedMs) <= MAX_JS_DATE_MS) {
        try {
          new Date(parsedMs).toISOString();
          return trimmed;
        } catch {
          // Fall through to current time
        }
      }
    }
  }
  return new Date().toISOString();
}

export function normalizeTimestampSafe(rawTs: unknown, fallbackIso?: string): string {
  const safeFallback = resolveSafeFallbackIso(fallbackIso);

  if (typeof rawTs === 'string') {
    const trimmed = rawTs.trim();
    if (trimmed) {
      const parsedMs = Date.parse(trimmed);
      if (Number.isFinite(parsedMs) && Math.abs(parsedMs) <= MAX_JS_DATE_MS) {
        try {
          new Date(parsedMs).toISOString();
          return trimmed;
        } catch {
          return safeFallback;
        }
      }
    }
    return safeFallback;
  }

  if (typeof rawTs === 'number') {
    if (Number.isFinite(rawTs) && Math.abs(rawTs) <= MAX_JS_DATE_MS) {
      try {
        return new Date(rawTs).toISOString();
      } catch {
        return safeFallback;
      }
    }
    return safeFallback;
  }

  return safeFallback;
}

/**
 * Diagnostic threshold check only — never used to delete queued mutations automatically.
 */
export function isOlderThanRetentionThreshold(item: QueuedMutation, nowMs = Date.now()): boolean {
  const createdMs = Date.parse(item.createdAt || '');
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs > OFFLINE_QUEUE_RETENTION_MS;
}

function sanitizeMutationKeyId(id: string): string {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}

interface SecureChunkManifest {
  __chunked: true;
  chunks: number;
  totalLength: number;
  checksum: string;
}

/**
 * Deterministic 64-bit dual-hash integrity digest (FNV-1a + DJB2) for verifying
 * chunked SecureStore reassembly without native crypto dependencies.
 */
export function computeIntegrityHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2, 33) ^ code;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function parseChunkManifestStrict(raw: string, baseKey: string): SecureChunkManifest | null {
  if (!raw.includes('"__chunked"')) return null;

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Protected offline queue entry "${baseKey}" has corrupt chunk manifest JSON`);
  }

  if (!parsed || typeof parsed !== 'object' || parsed.__chunked === undefined) {
    return null;
  }

  if (
    parsed.__chunked !== true ||
    typeof parsed.chunks !== 'number' ||
    !Number.isInteger(parsed.chunks) ||
    parsed.chunks <= 0 ||
    typeof parsed.totalLength !== 'number' ||
    !Number.isInteger(parsed.totalLength) ||
    parsed.totalLength <= 0 ||
    typeof parsed.checksum !== 'string' ||
    !parsed.checksum
  ) {
    throw new Error(`Protected offline queue entry "${baseKey}" has invalid chunk manifest structure`);
  }

  return parsed as SecureChunkManifest;
}

async function readProtectedValueStrict(baseKey: string): Promise<string | null> {
  const raw = await storage.getItemStrict(baseKey);
  if (raw === null) return null;

  const manifest = parseChunkManifestStrict(raw, baseKey);
  if (!manifest) return raw;

  const parts: string[] = [];
  for (let i = 0; i < manifest.chunks; i += 1) {
    const part = await storage.getItemStrict(`${baseKey}_c${i}`);
    if (typeof part !== 'string') {
      throw new Error(`Protected offline queue entry "${baseKey}" is missing chunk ${i}`);
    }
    parts.push(part);
  }

  const reconstructed = parts.join('');
  if (
    reconstructed.length !== manifest.totalLength ||
    computeIntegrityHash(reconstructed) !== manifest.checksum
  ) {
    throw new Error(`Protected offline queue entry "${baseKey}" failed checksum/length verification`);
  }

  return reconstructed;
}

async function deleteProtectedValueStrict(baseKey: string, maxSweepChunks = MAX_CHUNKS_PER_SECURE_ITEM): Promise<void> {
  const raw = await storage.getItemStrict(baseKey);
  let chunksToDelete = 0;
  if (raw !== null) {
    try {
      const manifest = parseChunkManifestStrict(raw, baseKey);
      if (manifest) {
        chunksToDelete = manifest.chunks;
      }
    } catch {
      // Corrupt manifest during explicit cleanup: sweep bounded chunk range safely
      chunksToDelete = maxSweepChunks;
    }
  }
  for (let i = 0; i < chunksToDelete; i += 1) {
    await storage.deleteItemStrict(`${baseKey}_c${i}`);
  }
  await storage.deleteItemStrict(baseKey);
}

interface ProtectedKeySnapshot {
  exists: boolean;
  baseRaw: string | null;
  reconstructed: string | null;
  checksum: string | null;
  chunks: Array<{ key: string; value: string }>;
}

/**
 * Strictly capture and validate the complete existing state of a SecureStore key
 * (including manifest & every chunk) before allowing any overwrite.
 * Aborts immediately on storage read errors, timeouts, missing chunks, or corrupt manifests.
 */
async function captureKeySnapshotStrict(baseKey: string): Promise<ProtectedKeySnapshot> {
  const baseRaw = await storage.getItemStrict(baseKey);
  if (baseRaw === null) {
    return {
      exists: false,
      baseRaw: null,
      reconstructed: null,
      checksum: null,
      chunks: [],
    };
  }

  const manifest = parseChunkManifestStrict(baseRaw, baseKey);
  if (!manifest) {
    return {
      exists: true,
      baseRaw,
      reconstructed: baseRaw,
      checksum: computeIntegrityHash(baseRaw),
      chunks: [],
    };
  }

  const chunks: Array<{ key: string; value: string }> = [];
  const parts: string[] = [];
  for (let i = 0; i < manifest.chunks; i += 1) {
    const chunkKey = `${baseKey}_c${i}`;
    const chunkVal = await storage.getItemStrict(chunkKey);
    if (typeof chunkVal !== 'string') {
      throw new Error(`Cannot snapshot protected key "${baseKey}": missing chunk ${i}`);
    }
    chunks.push({ key: chunkKey, value: chunkVal });
    parts.push(chunkVal);
  }

  const reconstructed = parts.join('');
  if (
    reconstructed.length !== manifest.totalLength ||
    computeIntegrityHash(reconstructed) !== manifest.checksum
  ) {
    throw new Error(`Cannot snapshot protected key "${baseKey}": existing chunks failed integrity verification`);
  }

  return {
    exists: true,
    baseRaw,
    reconstructed,
    checksum: manifest.checksum,
    chunks,
  };
}

/**
 * Restore a pre-write snapshot and verify exact readback equality of chunks,
 * manifest/base value, and checksum/length. Never swallows rollback failures.
 */
async function restoreKeySnapshotStrict(
  baseKey: string,
  snapshot: ProtectedKeySnapshot,
  maxCleanChunks = MAX_CHUNKS_PER_SECURE_ITEM
): Promise<void> {
  if (!snapshot.exists || snapshot.baseRaw === null) {
    await storage.deleteItemStrict(baseKey);
    for (let i = 0; i < maxCleanChunks; i += 1) {
      await storage.deleteItemStrict(`${baseKey}_c${i}`);
    }
    const checkBase = await storage.getItemStrict(baseKey);
    if (checkBase !== null) {
      throw new Error(`Rollback verification failed: "${baseKey}" still exists after deletion`);
    }
    for (let i = 0; i < maxCleanChunks; i += 1) {
      const checkChunk = await storage.getItemStrict(`${baseKey}_c${i}`);
      if (checkChunk !== null) {
        throw new Error(`Rollback verification failed: chunk "${baseKey}_c${i}" still exists after deletion`);
      }
    }
    return;
  }

  for (const chunk of snapshot.chunks) {
    await storage.setItemStrict(chunk.key, chunk.value);
  }
  await storage.setItemStrict(baseKey, snapshot.baseRaw);

  // Verify exact restored base/manifest and every restored chunk via strict readback
  const restoredBase = await storage.getItemStrict(baseKey);
  if (restoredBase !== snapshot.baseRaw) {
    throw new Error(`Rollback verification failed: "${baseKey}" base/manifest readback mismatch`);
  }

  for (const chunk of snapshot.chunks) {
    const restoredChunk = await storage.getItemStrict(chunk.key);
    if (restoredChunk !== chunk.value) {
      throw new Error(`Rollback verification failed: chunk "${chunk.key}" readback mismatch`);
    }
  }

  const reconstructed = await readProtectedValueStrict(baseKey);
  if (
    reconstructed !== snapshot.reconstructed ||
    (reconstructed !== null && computeIntegrityHash(reconstructed) !== snapshot.checksum)
  ) {
    throw new Error(`Rollback verification failed: reconstructed content mismatch for "${baseKey}"`);
  }

  // Clean any extra newly written chunks beyond restored snapshot chunk count
  for (let i = snapshot.chunks.length; i < maxCleanChunks; i += 1) {
    await storage.deleteItemStrict(`${baseKey}_c${i}`);
  }
}

async function writeProtectedValueStrict(
  baseKey: string,
  value: string,
  maxChunks = MAX_CHUNKS_PER_SECURE_ITEM,
  preCapturedSnapshot?: ProtectedKeySnapshot
): Promise<{ oldChunksToPrune: number; chunkKeysWritten: string[] }> {
  let priorChunkCount = 0;
  if (preCapturedSnapshot) {
    priorChunkCount = preCapturedSnapshot.chunks.length;
  } else {
    const priorRaw = await storage.getItemStrict(baseKey);
    if (priorRaw !== null) {
      const priorManifest = parseChunkManifestStrict(priorRaw, baseKey);
      if (priorManifest) priorChunkCount = priorManifest.chunks;
    }
  }

  const chunkKeysWritten: string[] = [];

  if (value.length <= SECURE_ITEM_SOFT_LIMIT_BYTES) {
    await storage.setItemStrict(baseKey, value);
    return { oldChunksToPrune: priorChunkCount, chunkKeysWritten };
  }

  const chunkCount = Math.ceil(value.length / SECURE_ITEM_SOFT_LIMIT_BYTES);
  if (chunkCount > maxChunks) {
    throw new Error(
      `Offline mutation exceeds protected SecureStore limit (${maxChunks * SECURE_ITEM_SOFT_LIMIT_BYTES} bytes). Shorten notes and retry.`
    );
  }

  for (let i = 0; i < chunkCount; i += 1) {
    const chunkKey = `${baseKey}_c${i}`;
    const slice = value.slice(i * SECURE_ITEM_SOFT_LIMIT_BYTES, (i + 1) * SECURE_ITEM_SOFT_LIMIT_BYTES);
    await storage.setItemStrict(chunkKey, slice);
    chunkKeysWritten.push(chunkKey);
  }

  const manifest: SecureChunkManifest = {
    __chunked: true,
    chunks: chunkCount,
    totalLength: value.length,
    checksum: computeIntegrityHash(value),
  };
  await storage.setItemStrict(baseKey, JSON.stringify(manifest));

  return {
    oldChunksToPrune: priorChunkCount > chunkCount ? priorChunkCount - chunkCount : 0,
    chunkKeysWritten,
  };
}

async function readProtectedIndexStrict(): Promise<string[]> {
  const raw = await readProtectedValueStrict(SECURE_QUEUE_INDEX_KEY);
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Protected offline queue index contains corrupt JSON');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Protected offline queue index has unexpected non-array format');
  }
  return parsed.map(String);
}

function parseLegacyQueueRecords(
  legacyRaw: string,
  legacyKey: string,
  batchFallbackIso?: string
): { empty: boolean; records: QueuedMutation[] } {
  const fallbackIso = resolveSafeFallbackIso(batchFallbackIso);
  let legacyParsed: unknown;
  try {
    legacyParsed = JSON.parse(legacyRaw);
  } catch {
    throw new Error(`Legacy offline queue "${legacyKey}" contains corrupt JSON`);
  }
  if (!Array.isArray(legacyParsed)) {
    throw new Error(`Legacy offline queue "${legacyKey}" has unexpected non-array format`);
  }
  if (legacyParsed.length === 0) {
    return { empty: true, records: [] };
  }

  const records: QueuedMutation[] = [];
  for (let idx = 0; idx < legacyParsed.length; idx += 1) {
    const rawItem: any = legacyParsed[idx];
    if (!rawItem || typeof rawItem !== 'object' || !rawItem.idempotencyKey) {
      throw new Error(`Legacy offline queue "${legacyKey}" contains invalid record at index ${idx}`);
    }
    const resolvedUrl = String(rawItem.url || rawItem.endpoint || '').trim();
    if (!resolvedUrl) {
      throw new Error(`Legacy offline queue "${legacyKey}" contains record without endpoint at index ${idx}`);
    }
    const rawStatus = rawItem.status === 'error' ? 'failed' : rawItem.status;
    const normalizedStatus: OfflineMutationStatus =
      rawStatus === 'conflict' || rawStatus === 'failed' || rawStatus === 'syncing'
        ? rawStatus
        : 'pending';
    const normalized: QueuedMutation = {
      ...rawItem,
      id: sanitizeMutationKeyId(rawItem.id || `mut_${Date.now()}_${idx}`),
      url: resolvedUrl,
      method: (rawItem.method || 'POST') as OfflineMutationMethod,
      payload: minimizeOfflinePayload(rawItem.payload || {}, resolvedUrl),
      actionType: rawItem.actionType ? String(rawItem.actionType).slice(0, 60) : undefined,
      entityLabel: rawItem.entityLabel ? String(rawItem.entityLabel).slice(0, 120) : undefined,
      createdAt: normalizeTimestampSafe(rawItem.createdAt ?? rawItem.capturedAt, fallbackIso),
      attempts: Number(rawItem.attempts ?? rawItem.retryCount ?? 0) || 0,
      status: normalizedStatus,
    };
    records.push(normalized);
  }

  return { empty: false, records };
}

function evaluateRetainedQueue(allItems: QueuedMutation[]): {
  retained: QueuedMutation[];
  capacityExceeded: boolean;
} {
  // Zero-loss retention: never silently discard pending, syncing, failed, or conflict mutations.
  return {
    retained: allItems,
    capacityExceeded: allItems.length > MAX_OFFLINE_QUEUE_SIZE,
  };
}

function mergeAndSortChronologically(
  entries: Array<{ item: QueuedMutation; seq: number }>
): QueuedMutation[] {
  return [...entries]
    .sort((a, b) => {
      const aMs = Date.parse(a.item.createdAt || '');
      const bMs = Date.parse(b.item.createdAt || '');
      const aValid = Number.isFinite(aMs);
      const bValid = Number.isFinite(bMs);
      if (aValid && bValid && aMs !== bMs) {
        return aMs - bMs;
      }
      if (aValid && !bValid) return -1;
      if (!aValid && bValid) return 1;
      return a.seq - b.seq;
    })
    .map((e) => e.item);
}

async function readQueueWithSerializedUnsafe(): Promise<{
  queue: QueuedMutation[];
  unchangedSerializedById: Map<string, string>;
}> {
  const itemsByKey = new Map<string, { item: QueuedMutation; seq: number }>();
  const existingSerializedById = new Map<string, string>();
  const batchFallbackIso = new Date().toISOString();
  let seqCounter = 0;

  // 1. Strictly read protected SecureStore index & entries (never convert read errors/corrupt chunks to empty queue)
  const indexIds = await readProtectedIndexStrict();
  for (const rawId of indexIds) {
    const safeId = sanitizeMutationKeyId(rawId);
    if (!safeId) {
      throw new Error(`Protected offline queue index contains invalid id "${rawId}"`);
    }
    const key = `${SECURE_MUTATION_KEY_PREFIX}${safeId}`;
    const itemRaw = await readProtectedValueStrict(key);
    if (itemRaw === null) {
      throw new Error(`Missing protected offline mutation "${safeId}" referenced by queue index`);
    }
    let item: QueuedMutation;
    try {
      item = JSON.parse(itemRaw) as QueuedMutation;
    } catch {
      throw new Error(`Corrupted JSON in protected offline mutation "${safeId}"`);
    }
    if (!item || !item.idempotencyKey) {
      throw new Error(`Invalid protected offline mutation "${safeId}"`);
    }
    const normalizedItem: QueuedMutation = {
      ...item,
      createdAt: normalizeTimestampSafe(item.createdAt, batchFallbackIso),
    };
    if (!itemsByKey.has(normalizedItem.idempotencyKey)) {
      itemsByKey.set(normalizedItem.idempotencyKey, { item: normalizedItem, seq: seqCounter });
      seqCounter += 1;
    }
    existingSerializedById.set(safeId, itemRaw);
  }

  // 2. Absorb & migrate any legacy AsyncStorage queue/outbox items with zero data loss
  const legacyKeysWithData: string[] = [];
  const emptyLegacyKeys: string[] = [];
  let newlyAddedLegacy = 0;

  for (const legacyKey of [OFFLINE_QUEUE_STORAGE_KEY, LEGACY_RENTAL_OUTBOX_STORAGE_KEY]) {
    const legacyRaw = await AsyncStorage.getItem(legacyKey);
    if (!legacyRaw) continue;

    try {
      const parsed = parseLegacyQueueRecords(legacyRaw, legacyKey, batchFallbackIso);
      if (parsed.empty) {
        emptyLegacyKeys.push(legacyKey);
        continue;
      }
      legacyKeysWithData.push(legacyKey);
      for (const normalized of parsed.records) {
        if (!itemsByKey.has(normalized.idempotencyKey)) {
          itemsByKey.set(normalized.idempotencyKey, { item: normalized, seq: seqCounter });
          seqCounter += 1;
          newlyAddedLegacy += 1;
        }
      }
    } catch (err: any) {
      const msg = err?.message || `Failed to migrate legacy queue "${legacyKey}"`;
      lastMigrationStatus = {
        status: 'blocked',
        migratedCount: 0,
        capacityExceeded: false,
        unmigratedKeys: [legacyKey],
        rollbackFailed: false,
        error: msg,
      };
      reportError('offline', err, { action: 'migrate_legacy_queue', legacyKey });
      throw new Error(`Offline queue migration failed: ${msg}`);
    }
  }

  const orderedItems = mergeAndSortChronologically(Array.from(itemsByKey.values()));

  if (legacyKeysWithData.length === 0) {
    for (const emptyKey of emptyLegacyKeys) {
      await AsyncStorage.removeItem(emptyKey).catch(() => {});
    }
    return { queue: orderedItems, unchangedSerializedById: existingSerializedById };
  }

  const { retained, capacityExceeded } = evaluateRetainedQueue(orderedItems);

  if (capacityExceeded) {
    recordEvent('warn', 'offline', 'Migrated offline queue exceeds configured capacity limit', {
      totalCount: retained.length,
      maxCapacity: MAX_OFFLINE_QUEUE_SIZE,
    });
  }

  try {
    await writeProtectedQueueUnsafe(retained, indexIds, existingSerializedById);
  } catch (err: any) {
    const msg = err?.message || 'SecureStore persistence failed during migration';
    const isCorruptedRollback = err instanceof RollbackVerificationError;
    lastMigrationStatus = {
      status: isCorruptedRollback ? 'corrupted' : 'blocked',
      migratedCount: 0,
      capacityExceeded,
      unmigratedKeys: [...legacyKeysWithData],
      rollbackFailed: isCorruptedRollback,
      error: msg,
    };
    reportError('offline', err, { action: 'persist_migrated_queue', rollbackFailed: isCorruptedRollback });
    // Legacy AsyncStorage sources remain untouched when persistence or rollback fails
    throw new Error(
      isCorruptedRollback
        ? `Offline queue migration and rollback verification failed: ${msg}`
        : `Offline queue migration failed: ${msg}`
    );
  }

  // Only remove legacy AsyncStorage keys after every retained item & index passed strict readback verification
  for (const doneKey of [...legacyKeysWithData, ...emptyLegacyKeys]) {
    await AsyncStorage.removeItem(doneKey);
  }

  const updatedSerializedById = new Map<string, string>();
  for (const item of retained) {
    const safeId = sanitizeMutationKeyId(item.id);
    if (existingSerializedById.has(safeId)) {
      updatedSerializedById.set(safeId, existingSerializedById.get(safeId)!);
    }
  }

  lastMigrationStatus = {
    status: 'ok',
    migratedCount: newlyAddedLegacy,
    capacityExceeded,
    unmigratedKeys: [],
    rollbackFailed: false,
  };

  return { queue: retained, unchangedSerializedById: updatedSerializedById };
}

async function readQueueUnsafe(): Promise<QueuedMutation[]> {
  const { queue } = await readQueueWithSerializedUnsafe();
  return queue;
}

async function writeProtectedQueueUnsafe(
  queue: QueuedMutation[],
  previousIndexIds?: string[],
  unchangedSerializedById?: Map<string, string>
): Promise<void> {
  const priorIds = previousIndexIds || (await readProtectedIndexStrict());
  const priorSet = new Set(priorIds.map(sanitizeMutationKeyId));
  const nextIds: string[] = [];
  const preparedEntries: Array<{
    safeId: string;
    serialized: string;
    checksum: string;
    changed: boolean;
  }> = [];

  // Phase 1: Compact and validate EVERY item fits within bounded chunked SecureStore limits before reading/writing
  for (const item of queue) {
    const safeId = sanitizeMutationKeyId(item.id);
    const compactItem: QueuedMutation = {
      ...item,
      id: safeId,
      payload: minimizeOfflinePayload(item.payload || {}, item.url),
      entityLabel: item.entityLabel ? String(item.entityLabel).slice(0, 120) : undefined,
      lastError: item.lastError ? String(item.lastError).slice(0, 160) : undefined,
    };

    let serialized = JSON.stringify(compactItem);
    if (serialized.length > SECURE_ITEM_SOFT_LIMIT_BYTES) {
      if (compactItem.payload?.details?.clientFeedback) {
        compactItem.payload.details.clientFeedback = compactItem.payload.details.clientFeedback.slice(0, 180);
      }
      if (compactItem.payload?.remarks) {
        compactItem.payload.remarks = String(compactItem.payload.remarks).slice(0, 150);
      }
      if (compactItem.payload?.repairDetails) {
        compactItem.payload.repairDetails = String(compactItem.payload.repairDetails).slice(0, 150);
      }
      serialized = JSON.stringify(compactItem);
    }

    if (serialized.length > MAX_PROTECTED_ITEM_BYTES) {
      throw new Error(
        `Offline mutation payload exceeds protected SecureStore limit (${MAX_PROTECTED_ITEM_BYTES} bytes). Plaintext AsyncStorage fallback is disabled.`
      );
    }

    const unchanged = unchangedSerializedById?.get(safeId) === serialized;
    preparedEntries.push({
      safeId,
      serialized,
      checksum: computeIntegrityHash(serialized),
      changed: !unchanged,
    });
    nextIds.push(safeId);
  }

  const indexSerialized = JSON.stringify(nextIds);
  if (nextIds.length > 0 && indexSerialized.length > MAX_INDEX_CHUNKS * SECURE_ITEM_SOFT_LIMIT_BYTES) {
    throw new Error('Offline queue index exceeds protected SecureStore limit');
  }

  // Phase 1.5: Fail-closed strict snapshots for ALL modified items, new keys, and the queue index BEFORE any write
  const indexSnapshot = await captureKeySnapshotStrict(SECURE_QUEUE_INDEX_KEY);
  const modifiedSnapshots = new Map<string, ProtectedKeySnapshot>();
  const newKeyBaseSet = new Set<string>();
  for (const entry of preparedEntries) {
    if (!entry.changed) continue;
    const baseKey = `${SECURE_MUTATION_KEY_PREFIX}${entry.safeId}`;
    const snap = await captureKeySnapshotStrict(baseKey);
    if (priorSet.has(entry.safeId) || snap.exists) {
      modifiedSnapshots.set(baseKey, snap);
    } else {
      newKeyBaseSet.add(baseKey);
    }
  }

  const writtenNewKeyBases = new Set<string>();
  const touchedModifiedKeyBases = new Set<string>();
  const excessChunksToPrune: Array<{ baseKey: string; fromIndex: number; count: number }> = [];
  let indexTouched = false;

  try {
    // Phase 2: Commit new/changed entries strictly; leave unchanged protected records untouched
    for (const entry of preparedEntries) {
      if (!entry.changed) continue;
      const baseKey = `${SECURE_MUTATION_KEY_PREFIX}${entry.safeId}`;
      const existingSnap = modifiedSnapshots.get(baseKey);
      if (existingSnap) {
        touchedModifiedKeyBases.add(baseKey);
      } else {
        writtenNewKeyBases.add(baseKey);
      }

      const writeRes = await writeProtectedValueStrict(
        baseKey,
        entry.serialized,
        MAX_CHUNKS_PER_SECURE_ITEM,
        existingSnap
      );
      if (writeRes.oldChunksToPrune > 0) {
        const newChunkCount =
          entry.serialized.length <= SECURE_ITEM_SOFT_LIMIT_BYTES
            ? 0
            : Math.ceil(entry.serialized.length / SECURE_ITEM_SOFT_LIMIT_BYTES);
        excessChunksToPrune.push({
          baseKey,
          fromIndex: newChunkCount,
          count: writeRes.oldChunksToPrune,
        });
      }
    }

    indexTouched = true;
    if (nextIds.length === 0) {
      await deleteProtectedValueStrict(SECURE_QUEUE_INDEX_KEY, MAX_INDEX_CHUNKS);
    } else {
      await writeProtectedValueStrict(SECURE_QUEUE_INDEX_KEY, indexSerialized, MAX_INDEX_CHUNKS, indexSnapshot);
    }

    // Phase 3: Verify index order/count and strict readback checksums for newly written/changed records
    const verifiedIds = await readProtectedIndexStrict();
    if (verifiedIds.length !== preparedEntries.length) {
      throw new Error('SecureStore index readback count mismatch');
    }
    for (let i = 0; i < preparedEntries.length; i += 1) {
      const expected = preparedEntries[i];
      if (verifiedIds[i] !== expected.safeId) {
        throw new Error(`SecureStore index order mismatch at position ${i}`);
      }
      if (!expected.changed) continue;
      const key = `${SECURE_MUTATION_KEY_PREFIX}${expected.safeId}`;
      const reconstructed = await readProtectedValueStrict(key);
      if (
        reconstructed === null ||
        reconstructed.length !== expected.serialized.length ||
        computeIntegrityHash(reconstructed) !== expected.checksum ||
        reconstructed !== expected.serialized
      ) {
        throw new Error(`SecureStore readback verification mismatch for "${expected.safeId}"`);
      }
    }

    // Phase 4: Safe post-verification cleanup of replaced excess chunks and removed IDs
    for (const excess of excessChunksToPrune) {
      for (let idx = excess.fromIndex; idx < excess.fromIndex + excess.count; idx += 1) {
        await storage.deleteItemStrict(`${excess.baseKey}_c${idx}`).catch(() => {});
      }
    }

    const nextSet = new Set(nextIds);
    for (const oldId of priorIds) {
      const safeOld = sanitizeMutationKeyId(oldId);
      if (safeOld && !nextSet.has(safeOld)) {
        await deleteProtectedValueStrict(`${SECURE_MUTATION_KEY_PREFIX}${safeOld}`).catch(() => {});
      }
    }
  } catch (err) {
    // Verifiable strict rollback: restore all modified entries + index (up to 16 chunks) and remove newly created keys
    const rollbackErrors: string[] = [];

    if (indexTouched) {
      try {
        await restoreKeySnapshotStrict(SECURE_QUEUE_INDEX_KEY, indexSnapshot, MAX_INDEX_CHUNKS);
      } catch (rbErr: any) {
        rollbackErrors.push(rbErr?.message || 'Index rollback failed');
      }
    }

    for (const baseKey of touchedModifiedKeyBases) {
      const snap = modifiedSnapshots.get(baseKey);
      if (!snap) continue;
      try {
        await restoreKeySnapshotStrict(baseKey, snap, MAX_CHUNKS_PER_SECURE_ITEM);
      } catch (rbErr: any) {
        rollbackErrors.push(rbErr?.message || `Snapshot rollback failed for ${baseKey}`);
      }
    }

    for (const newBase of writtenNewKeyBases) {
      try {
        await restoreKeySnapshotStrict(
          newBase,
          { exists: false, baseRaw: null, reconstructed: null, checksum: null, chunks: [] },
          MAX_CHUNKS_PER_SECURE_ITEM
        );
      } catch (rbErr: any) {
        rollbackErrors.push(rbErr?.message || `New key rollback cleanup failed for ${newBase}`);
      }
    }

    if (rollbackErrors.length > 0) {
      const combined = rollbackErrors.join('; ');
      lastMigrationStatus = {
        ...lastMigrationStatus,
        status: 'corrupted',
        rollbackFailed: true,
        error: combined,
      };
      reportError('offline', new Error(combined), { action: 'rollback_verification_failed' });
      throw new RollbackVerificationError(combined);
    }

    throw err;
  }
}

export async function getOfflineQueue(): Promise<QueuedMutation[]> {
  return withQueueLock(() => readQueueUnsafe());
}

export async function enqueueOfflineMutation(input: {
  method: OfflineMutationMethod;
  url: string;
  payload: Record<string, any>;
  idempotencyKey?: string;
  actionType?: string;
  entityLabel?: string;
}): Promise<QueuedMutation> {
  const normalizedUrl = String(input.url || '').trim();
  if (!normalizedUrl || normalizedUrl.includes('/upload') || normalizedUrl.includes('/documents/')) {
    throw new Error('Binary uploads cannot be queued in JSON offline queue');
  }

  return withQueueLock(async () => {
    const key = input.idempotencyKey || createIdempotencyKey('offline');
    const { queue, unchangedSerializedById } = await readQueueWithSerializedUnsafe();
    const existing = queue.find((q) => q.idempotencyKey === key);
    if (existing) {
      return existing;
    }

    // Zero-loss retention: never silently discard pending, syncing, failed, or conflict items
    if (queue.length >= MAX_OFFLINE_QUEUE_SIZE) {
      throw new Error(
        `Offline queue limit (${MAX_OFFLINE_QUEUE_SIZE}) reached. Please sync pending mutations or clear conflict records before adding more.`
      );
    }

    const item: QueuedMutation = {
      id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      method: input.method,
      url: normalizedUrl,
      payload: minimizeOfflinePayload(input.payload || {}, normalizedUrl),
      idempotencyKey: key,
      actionType: input.actionType ? String(input.actionType).slice(0, 60) : undefined,
      entityLabel: input.entityLabel ? String(input.entityLabel).slice(0, 120) : undefined,
      createdAt: new Date().toISOString(),
      attempts: 0,
      status: 'pending',
    };

    const nextQueue = mergeAndSortChronologically(
      [...queue, item].map((q, seq) => ({ item: q, seq }))
    );
    await writeProtectedQueueUnsafe(nextQueue, queue.map((q) => q.id), unchangedSerializedById);

    recordEvent('info', 'offline', 'Enqueued offline CRM mutation', {
      method: item.method,
      url: item.url,
    });
    return item;
  });
}

export async function removeQueuedMutation(id: string): Promise<void> {
  await withQueueLock(async () => {
    const { queue, unchangedSerializedById } = await readQueueWithSerializedUnsafe();
    const next = queue.filter((q) => q.id !== id);
    await writeProtectedQueueUnsafe(next, queue.map((q) => q.id), unchangedSerializedById);
  });
}

export async function clearConflictOfflineMutations(): Promise<void> {
  await withQueueLock(async () => {
    const { queue, unchangedSerializedById } = await readQueueWithSerializedUnsafe();
    const next = queue.filter((q) => q.status !== 'conflict');
    await writeProtectedQueueUnsafe(next, queue.map((q) => q.id), unchangedSerializedById);
  });
}

export async function clearOfflineQueue(): Promise<void> {
  await withQueueLock(async () => {
    let priorIds: string[] = [];
    try {
      priorIds = await readProtectedIndexStrict();
    } catch {
      priorIds = [];
    }
    for (const rawId of priorIds) {
      const safeId = sanitizeMutationKeyId(rawId);
      if (safeId) {
        await deleteProtectedValueStrict(`${SECURE_MUTATION_KEY_PREFIX}${safeId}`, MAX_CHUNKS_PER_SECURE_ITEM).catch(() => {});
      }
    }
    await deleteProtectedValueStrict(SECURE_QUEUE_INDEX_KEY, MAX_INDEX_CHUNKS).catch(() => {});
    await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY).catch(() => {});
    await AsyncStorage.removeItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY).catch(() => {});
    lastMigrationStatus = {
      status: 'idle',
      migratedCount: 0,
      capacityExceeded: false,
      unmigratedKeys: [],
      rollbackFailed: false,
    };
  });
}

export async function flushOfflineQueue(): Promise<OfflineFlushSummary> {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  inFlightFlush = withQueueLock(async (): Promise<OfflineFlushSummary> => {
    const { queue, unchangedSerializedById } = await readQueueWithSerializedUnsafe();
    if (queue.length === 0) {
      return { synced: 0, conflicts: 0, failed: 0, remaining: 0, abortedForAuth: false };
    }

    let synced = 0;
    let conflicts = 0;
    let failed = 0;
    let abortedForAuth = false;
    const retained: QueuedMutation[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const item = { ...queue[i] };

      // Recover any item left in 'syncing' after an interrupted app process while keeping its exact idempotencyKey
      if (item.status === 'syncing') {
        item.status = 'pending';
      }

      if (item.status !== 'pending' || abortedForAuth) {
        retained.push(item);
        continue;
      }

      if (item.attempts >= MAX_OFFLINE_ATTEMPTS) {
        item.status = 'failed';
        item.lastError = item.lastError || 'Exceeded maximum retry attempts';
        failed += 1;
        retained.push(item);
        continue;
      }

      try {
        await api.request({
          method: item.method,
          url: item.url,
          data: item.payload,
          headers: {
            'X-Idempotency-Key': item.idempotencyKey,
          },
        });
        synced += 1;
        recordEvent('info', 'offline', 'Synced queued offline mutation', {
          method: item.method,
          url: item.url,
        });
      } catch (err: any) {
        const status = err?.response?.status as number | undefined;
        const respData = err?.response?.data;
        const msg =
          respData?.message ||
          respData?.error ||
          err?.message ||
          'Sync failed';

        if (
          status === 503 &&
          respData?.activityCommitted === true &&
          (respData?.data?._id || respData?.data?.id)
        ) {
          const committedId = String(respData.data._id || respData.data.id);
          let verifiedReplay = false;
          try {
            const verifyRes = await api.request({
              method: item.method,
              url: item.url,
              data: item.payload,
              headers: {
                'X-Idempotency-Key': item.idempotencyKey,
              },
            });
            verifiedReplay = Boolean(verifyRes?.data?.idempotentReplay || verifyRes?.data?.success);
          } catch {
            // Backend already returned activityCommitted: true with the persisted Activity ID
          }
          synced += 1;
          recordEvent('warn', 'offline', 'Reconciled committed activity from 503 partial failure', {
            url: item.url,
            activityId: committedId,
            code: respData?.code || 'SIDE_EFFECT_RETRY_ENQUEUE_FAILED',
            verifiedReplay,
          });
          continue;
        }

        if (status === 401) {
          abortedForAuth = true;
          retained.push(item);
          continue;
        }

        if (status === 409) {
          item.status = 'conflict';
          item.httpStatus = status;
          item.lastError = String(msg).slice(0, 160);
          item.attempts += 1;
          conflicts += 1;
          retained.push(item);
          recordEvent('warn', 'offline', 'Offline mutation conflict preserved for server truth', {
            url: item.url,
            status,
          });
          continue;
        }

        if (status && status >= 400 && status < 500 && status !== 429 && status !== 408) {
          item.status = 'failed';
          item.httpStatus = status;
          item.lastError = String(msg).slice(0, 160);
          item.attempts += 1;
          failed += 1;
          retained.push(item);
          reportError('offline', err, { url: item.url, status });
          continue;
        }

        item.attempts += 1;
        item.httpStatus = status;
        item.lastError = String(msg).slice(0, 160);
        if (item.attempts >= MAX_OFFLINE_ATTEMPTS) {
          item.status = 'failed';
          failed += 1;
        }
        retained.push(item);
      }
    }

    await writeProtectedQueueUnsafe(retained, queue.map((q) => q.id), unchangedSerializedById);
    return {
      synced,
      conflicts,
      failed,
      remaining: retained.length,
      abortedForAuth,
    };
  });

  try {
    return await inFlightFlush;
  } finally {
    inFlightFlush = null;
  }
}
