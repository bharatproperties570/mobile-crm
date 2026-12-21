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
const SECURE_ITEM_SOFT_LIMIT_BYTES = 1900;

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

function sanitizePhotoEvidenceList(arr: any): Array<{ category?: string; url: string; caption?: string }> | undefined {
  if (!Array.isArray(arr)) return undefined;
  const cleaned = arr
    .filter((p) => p && typeof p.url === 'string' && !p.url.includes('X-Amz-'))
    .slice(0, 10)
    .map((p) => ({
      ...(p.category ? { category: String(p.category).slice(0, 50) } : {}),
      url: String(p.url).slice(0, 280),
      ...(p.caption ? { caption: String(p.caption).slice(0, 100) } : {}),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Minimize offline mutation payload to exclude sensitive PII (phones/emails), tokens,
 * binary blobs, and bulky nested entity trees before persisting locally.
 *
 * NOTE: Server-side X-Idempotency-Key enforcement is verified on POST /api/bookings/:id/payments,
 * but POST /api/activities currently does NOT deduplicate X-Idempotency-Key server-side.
 * Client key reuse + single-flight lock prevent mobile duplicate submits cleanly.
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
  if (raw.status !== undefined) safe.status = String(raw.status).slice(0, 40);
  if (raw.dueDate !== undefined) safe.dueDate = raw.dueDate;
  if (raw.dueTime !== undefined) safe.dueTime = raw.dueTime;
  if (raw.completedAt !== undefined) safe.completedAt = raw.completedAt;
  if (raw.completionResult !== undefined) safe.completionResult = String(raw.completionResult).slice(0, 120);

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

function isWithinRetention(item: QueuedMutation, nowMs = Date.now()): boolean {
  const createdMs = Date.parse(item.createdAt || '');
  if (!Number.isFinite(createdMs)) return true;
  return nowMs - createdMs <= OFFLINE_QUEUE_RETENTION_MS;
}

function sanitizeMutationKeyId(id: string): string {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}

async function readProtectedIndex(): Promise<string[]> {
  try {
    const raw = await storage.getItem(SECURE_QUEUE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function readQueueUnsafe(): Promise<QueuedMutation[]> {
  const itemsByKey = new Map<string, QueuedMutation>();
  let migratedFromLegacy = false;

  // 1. Read protected SecureStore entries
  const indexIds = await readProtectedIndex();
  for (const rawId of indexIds) {
    const safeId = sanitizeMutationKeyId(rawId);
    if (!safeId) continue;
    try {
      const itemRaw = await storage.getItem(`${SECURE_MUTATION_KEY_PREFIX}${safeId}`);
      if (!itemRaw) continue;
      const item = JSON.parse(itemRaw) as QueuedMutation;
      if (item && item.idempotencyKey && isWithinRetention(item)) {
        itemsByKey.set(item.idempotencyKey, item);
      }
    } catch {
      // Skip malformed entry cleanly
    }
  }

  // 2. Seamlessly absorb & migrate any legacy AsyncStorage queue/outbox items without data loss
  let migratedRentalOutbox = false;
  for (const legacyKey of [OFFLINE_QUEUE_STORAGE_KEY, LEGACY_RENTAL_OUTBOX_STORAGE_KEY]) {
    try {
      const legacyRaw = await AsyncStorage.getItem(legacyKey);
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
          for (const rawItem of legacyParsed) {
            if (!rawItem || !rawItem.idempotencyKey) continue;
            const resolvedUrl = String(rawItem.url || rawItem.endpoint || '').trim();
            if (!resolvedUrl) continue;
            const rawStatus = rawItem.status === 'error' ? 'failed' : rawItem.status;
            const normalizedStatus: OfflineMutationStatus =
              rawStatus === 'conflict' || rawStatus === 'failed' || rawStatus === 'syncing'
                ? rawStatus
                : 'pending';
            const normalized: QueuedMutation = {
              ...rawItem,
              id: sanitizeMutationKeyId(rawItem.id || `mut_${Date.now()}`),
              url: resolvedUrl,
              method: (rawItem.method || 'POST') as OfflineMutationMethod,
              payload: minimizeOfflinePayload(rawItem.payload || {}, resolvedUrl),
              actionType: rawItem.actionType ? String(rawItem.actionType).slice(0, 60) : undefined,
              entityLabel: rawItem.entityLabel ? String(rawItem.entityLabel).slice(0, 120) : undefined,
              createdAt: rawItem.createdAt || rawItem.capturedAt || new Date().toISOString(),
              attempts: Number(rawItem.attempts ?? rawItem.retryCount ?? 0) || 0,
              status: normalizedStatus,
            };
            if (isWithinRetention(normalized) && !itemsByKey.has(normalized.idempotencyKey)) {
              itemsByKey.set(normalized.idempotencyKey, normalized);
            }
          }
          if (legacyKey === OFFLINE_QUEUE_STORAGE_KEY) {
            migratedFromLegacy = true;
          } else {
            migratedRentalOutbox = true;
          }
        } else {
          await AsyncStorage.removeItem(legacyKey);
        }
      }
    } catch (err) {
      reportError('offline', err, { action: 'migrate_legacy_queue', legacyKey });
    }
  }

  const queue = Array.from(itemsByKey.values()).slice(-MAX_OFFLINE_QUEUE_SIZE);
  if (migratedFromLegacy || migratedRentalOutbox) {
    const persisted = await writeProtectedQueueUnsafe(queue, indexIds);
    if (persisted) {
      if (migratedFromLegacy) {
        await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY).catch(() => {});
      }
      if (migratedRentalOutbox) {
        await AsyncStorage.removeItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY).catch(() => {});
      }
    }
  }

  return queue;
}

async function writeProtectedQueueUnsafe(
  queue: QueuedMutation[],
  previousIndexIds?: string[]
): Promise<boolean> {
  try {
    const priorIds = previousIndexIds || (await readProtectedIndex());
    const nextIds: string[] = [];
    const fallbackItems: QueuedMutation[] = [];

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

      if (serialized.length <= SECURE_ITEM_SOFT_LIMIT_BYTES) {
        await storage.setItem(`${SECURE_MUTATION_KEY_PREFIX}${safeId}`, serialized);
        nextIds.push(safeId);
      } else {
        // Fallback only if oversized even after minimization
        fallbackItems.push(compactItem);
      }
    }

    if (nextIds.length === 0) {
      await storage.deleteItem(SECURE_QUEUE_INDEX_KEY);
    } else {
      await storage.setItem(SECURE_QUEUE_INDEX_KEY, JSON.stringify(nextIds));
    }

    const nextSet = new Set(nextIds);
    for (const oldId of priorIds) {
      const safeOld = sanitizeMutationKeyId(oldId);
      if (safeOld && !nextSet.has(safeOld)) {
        await storage.deleteItem(`${SECURE_MUTATION_KEY_PREFIX}${safeOld}`);
      }
    }

    if (fallbackItems.length > 0) {
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(fallbackItems));
    } else {
      await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY).catch(() => {});
    }
    return true;
  } catch (err) {
    reportError('offline', err, { action: 'save_offline_queue' });
    return false;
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
    let queue = await readQueueUnsafe();
    const existing = queue.find((q) => q.idempotencyKey === key);
    if (existing) {
      return existing;
    }

    // If at capacity, drop oldest resolved failed/conflict items first; never silently drop pending items
    if (queue.length >= MAX_OFFLINE_QUEUE_SIZE) {
      const pendingOnly = queue.filter((q) => q.status === 'pending');
      if (pendingOnly.length >= MAX_OFFLINE_QUEUE_SIZE) {
        throw new Error(`Offline queue limit (${MAX_OFFLINE_QUEUE_SIZE}) reached. Please reconnect to sync.`);
      }
      queue = pendingOnly;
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

    const nextQueue = [...queue, item];
    const ok = await writeProtectedQueueUnsafe(nextQueue);
    if (!ok) {
      throw new Error('Failed to persist offline mutation safely');
    }

    recordEvent('info', 'offline', 'Enqueued offline CRM mutation', {
      method: item.method,
      url: item.url,
    });
    return item;
  });
}

export async function removeQueuedMutation(id: string): Promise<void> {
  await withQueueLock(async () => {
    const queue = await readQueueUnsafe();
    const next = queue.filter((q) => q.id !== id);
    await writeProtectedQueueUnsafe(next);
  });
}

export async function clearConflictOfflineMutations(): Promise<void> {
  await withQueueLock(async () => {
    const queue = await readQueueUnsafe();
    const next = queue.filter((q) => q.status !== 'conflict');
    await writeProtectedQueueUnsafe(next);
  });
}

export async function clearOfflineQueue(): Promise<void> {
  await withQueueLock(async () => {
    const priorIds = await readProtectedIndex();
    for (const rawId of priorIds) {
      const safeId = sanitizeMutationKeyId(rawId);
      if (safeId) {
        await storage.deleteItem(`${SECURE_MUTATION_KEY_PREFIX}${safeId}`);
      }
    }
    await storage.deleteItem(SECURE_QUEUE_INDEX_KEY);
    await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY).catch(() => {});
    await AsyncStorage.removeItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY).catch(() => {});
  });
}

export async function flushOfflineQueue(): Promise<OfflineFlushSummary> {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  inFlightFlush = withQueueLock(async (): Promise<OfflineFlushSummary> => {
    const queue = await readQueueUnsafe();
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
        const msg =
          err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          'Sync failed';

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

        if (status && status >= 400 && status < 500) {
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

    await writeProtectedQueueUnsafe(retained);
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
