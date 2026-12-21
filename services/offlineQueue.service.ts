import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';
import { recordEvent, reportError } from './observability.service';

export const OFFLINE_QUEUE_STORAGE_KEY = '@offline_mutation_queue';
export const MAX_OFFLINE_ATTEMPTS = 5;

export type OfflineMutationMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type OfflineMutationStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface QueuedMutation {
  id: string;
  method: OfflineMutationMethod;
  url: string;
  payload: Record<string, any>;
  idempotencyKey: string;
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

export function createIdempotencyKey(prefix = 'crm'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function getOfflineQueue(): Promise<QueuedMutation[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    reportError('offline', err, { action: 'read_offline_queue' });
    return [];
  }
}

async function saveOfflineQueue(queue: QueuedMutation[]): Promise<void> {
  try {
    if (queue.length === 0) {
      await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    }
  } catch (err) {
    reportError('offline', err, { action: 'save_offline_queue' });
  }
}

export async function enqueueOfflineMutation(input: {
  method: OfflineMutationMethod;
  url: string;
  payload: Record<string, any>;
  idempotencyKey?: string;
  entityLabel?: string;
}): Promise<QueuedMutation> {
  const normalizedUrl = String(input.url || '').trim();
  if (!normalizedUrl || normalizedUrl.includes('/upload') || normalizedUrl.includes('/documents/')) {
    throw new Error('Binary uploads cannot be queued in JSON offline queue');
  }

  const key = input.idempotencyKey || createIdempotencyKey('offline');
  const queue = await getOfflineQueue();
  const existing = queue.find((q) => q.idempotencyKey === key);
  if (existing) {
    return existing;
  }

  const item: QueuedMutation = {
    id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    method: input.method,
    url: normalizedUrl,
    payload: input.payload,
    idempotencyKey: key,
    entityLabel: input.entityLabel,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pending',
  };

  queue.push(item);
  await saveOfflineQueue(queue);
  recordEvent('info', 'offline', 'Enqueued offline CRM mutation', {
    method: item.method,
    url: item.url,
    entityLabel: item.entityLabel,
  });
  return item;
}

export async function removeQueuedMutation(id: string): Promise<void> {
  const queue = await getOfflineQueue();
  const next = queue.filter((q) => q.id !== id);
  await saveOfflineQueue(next);
}

export async function clearOfflineQueue(): Promise<void> {
  await AsyncStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
}

export async function flushOfflineQueue(): Promise<OfflineFlushSummary> {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  inFlightFlush = (async (): Promise<OfflineFlushSummary> => {
    const queue = await getOfflineQueue();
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

      // Keep resolved/halted conflict or hard-failed entries for visibility until user clears or dismisses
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
          // Wait for valid session before retrying without burning attempt budget
          abortedForAuth = true;
          retained.push(item);
          continue;
        }

        if (status === 409) {
          item.status = 'conflict';
          item.httpStatus = status;
          item.lastError = String(msg);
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
          item.lastError = String(msg);
          item.attempts += 1;
          failed += 1;
          retained.push(item);
          reportError('offline', err, { url: item.url, status });
          continue;
        }

        // Network error / 5xx: keep pending until max attempts
        item.attempts += 1;
        item.httpStatus = status;
        item.lastError = String(msg);
        if (item.attempts >= MAX_OFFLINE_ATTEMPTS) {
          item.status = 'failed';
          failed += 1;
        }
        retained.push(item);
      }
    }

    await saveOfflineQueue(retained);
    return {
      synced,
      conflicts,
      failed,
      remaining: retained.length,
      abortedForAuth,
    };
  })();

  try {
    return await inFlightFlush;
  } finally {
    inFlightFlush = null;
  }
}
