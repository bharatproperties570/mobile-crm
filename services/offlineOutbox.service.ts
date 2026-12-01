import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

export const OFFLINE_OUTBOX_STORAGE_KEY = '@rental_field_offline_outbox_v1';

export type OfflineOutboxActionType =
    | 'COMPLETE_INSPECTION'
    | 'FAIL_INSPECTION'
    | 'MOVE_IN_HANDOVER'
    | 'MOVE_OUT_HANDOVER'
    | 'UPDATE_VISIT_STOP';

export interface OfflineOutboxItem {
    id: string;
    idempotencyKey: string;
    actionType: OfflineOutboxActionType;
    endpoint: string;
    method: 'POST' | 'PUT';
    payload: Record<string, any>;
    entityLabel: string;
    capturedAt: string;
    status: 'pending' | 'conflict' | 'error';
    retryCount: number;
    lastError?: string;
}

export interface OutboxFlushResult {
    synced: number;
    conflicts: number;
    failed: number;
    remaining: number;
}

export function createIdempotencyKey(prefix = 'rf'): string {
    const rand = Math.random().toString(36).slice(2, 10);
    return `mob_${prefix}_${Date.now()}_${rand}`;
}

export async function getOutboxItems(): Promise<OfflineOutboxItem[]> {
    try {
        const raw = await AsyncStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

async function saveOutboxItems(items: OfflineOutboxItem[]): Promise<void> {
    await AsyncStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(items));
}

export async function enqueueOfflineAction(input: {
    actionType: OfflineOutboxActionType;
    endpoint: string;
    method: 'POST' | 'PUT';
    payload: Record<string, any>;
    entityLabel: string;
    idempotencyKey?: string;
}): Promise<OfflineOutboxItem> {
    const existing = await getOutboxItems();
    const idempotencyKey = input.idempotencyKey || createIdempotencyKey(input.actionType.toLowerCase());
    const item: OfflineOutboxItem = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        idempotencyKey,
        actionType: input.actionType,
        endpoint: input.endpoint,
        method: input.method,
        payload: {
            ...input.payload,
            idempotencyKey,
            capturedAt: input.payload.capturedAt || new Date().toISOString(),
        },
        entityLabel: input.entityLabel,
        capturedAt: new Date().toISOString(),
        status: 'pending',
        retryCount: 0,
    };
    await saveOutboxItems([item, ...existing]);
    return item;
}

export async function removeOutboxItem(itemId: string): Promise<void> {
    const existing = await getOutboxItems();
    await saveOutboxItems(existing.filter((x) => x.id !== itemId));
}

export async function clearConflictOutboxItems(): Promise<void> {
    const existing = await getOutboxItems();
    await saveOutboxItems(existing.filter((x) => x.status !== 'conflict'));
}

export function isNetworkOfflineError(error: any): boolean {
    if (!error) return false;
    if (!error.response && (error.request || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED')) {
        return true;
    }
    const msg = String(error.message || '').toLowerCase();
    return msg.includes('network error') || msg.includes('timeout') || msg.includes('offline');
}

export async function flushOfflineOutbox(
    httpClient: { request: (cfg: { url: string; method: string; data?: any }) => Promise<any> }
): Promise<OutboxFlushResult> {
    const items = await getOutboxItems();
    if (items.length === 0) {
        return { synced: 0, conflicts: 0, failed: 0, remaining: 0 };
    }

    const retained: OfflineOutboxItem[] = [];
    let synced = 0;
    let conflicts = 0;
    let failed = 0;

    // Replay in chronological capture order (oldest first)
    const chronological = [...items].reverse();
    for (const item of chronological) {
        if (item.status === 'conflict') {
            retained.push(item);
            conflicts += 1;
            continue;
        }

        try {
            await httpClient.request({
                url: item.endpoint,
                method: item.method,
                data: item.payload,
            });
            synced += 1;
        } catch (err: any) {
            const statusCode = err?.response?.status;
            const errMsg = err?.response?.data?.message || err?.message || 'Sync failed';

            if (statusCode === 409) {
                conflicts += 1;
                retained.push({
                    ...item,
                    status: 'conflict',
                    retryCount: item.retryCount + 1,
                    lastError: errMsg,
                });
            } else if (isNetworkOfflineError(err)) {
                retained.push({
                    ...item,
                    status: 'pending',
                    retryCount: item.retryCount + 1,
                    lastError: 'Still offline; queued for automatic retry',
                });
            } else {
                failed += 1;
                retained.push({
                    ...item,
                    status: 'error',
                    retryCount: item.retryCount + 1,
                    lastError: errMsg,
                });
            }
        }
    }

    // Store back newest-first
    await saveOutboxItems(retained.reverse());
    return {
        synced,
        conflicts,
        failed,
        remaining: retained.length,
    };
}

export function subscribeOutboxNetworkReplay(
    httpClient: { request: (cfg: { url: string; method: string; data?: any }) => Promise<any> },
    onFlushed?: (result: OutboxFlushResult) => void
): () => void {
    let busy = false;
    const unsubscribe = NetInfo.addEventListener((state) => {
        const isOnline = Boolean(state.isConnected) && state.isInternetReachable !== false;
        if (!isOnline || busy) return;
        busy = true;
        flushOfflineOutbox(httpClient)
            .then((result) => {
                if (onFlushed && (result.synced > 0 || result.conflicts > 0)) {
                    onFlushed(result);
                }
            })
            .catch(() => {})
            .finally(() => {
                busy = false;
            });
    });
    return unsubscribe;
}
