import AsyncStorage from "@react-native-async-storage/async-storage";

const OUTBOX_STORAGE_KEY = "@bp_rental_field_outbox_v1";

export type OfflineActionType =
    | "COMPLETE_INSPECTION"
    | "FAIL_INSPECTION"
    | "MOVE_IN_HANDOVER"
    | "MOVE_OUT_HANDOVER"
    | "CONFIRM_HEARTBEAT"
    | "MANDATE_CONSENT"
    | "VISIT_STOP_UPDATE";

export interface OfflineQueueItem {
    id: string;
    idempotencyKey: string;
    type: OfflineActionType;
    title: string;
    method: "POST" | "PUT";
    endpoint: string;
    payload: Record<string, any>;
    createdAt: string;
    status: "pending" | "conflict";
    conflictMessage?: string;
}

export function generateIdempotencyKey(prefix = "FIELD"): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
}

export async function getOutboxItems(): Promise<OfflineQueueItem[]> {
    try {
        const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

async function saveOutboxItems(items: OfflineQueueItem[]): Promise<void> {
    await AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items));
}

export async function enqueueFieldAction(
    input: Omit<OfflineQueueItem, "id" | "createdAt" | "status" | "idempotencyKey"> & {
        idempotencyKey?: string;
    }
): Promise<OfflineQueueItem> {
    const existing = await getOutboxItems();
    const idempotencyKey = input.idempotencyKey || generateIdempotencyKey(input.type);
    const entry: OfflineQueueItem = {
        ...input,
        id: idempotencyKey,
        idempotencyKey,
        createdAt: new Date().toISOString(),
        status: "pending",
    };
    const next = [...existing.filter((x) => x.idempotencyKey !== idempotencyKey), entry];
    await saveOutboxItems(next);
    return entry;
}

export async function removeOutboxItem(id: string): Promise<OfflineQueueItem[]> {
    const existing = await getOutboxItems();
    const next = existing.filter((i) => i.id !== id);
    await saveOutboxItems(next);
    return next;
}

export interface FlushResult {
    syncedCount: number;
    conflictCount: number;
    remainingCount: number;
}

export async function flushOutboxQueue(
    executor: (method: "POST" | "PUT", endpoint: string, body: Record<string, any>) => Promise<any>
): Promise<FlushResult> {
    const items = await getOutboxItems();
    if (items.length === 0) {
        return { syncedCount: 0, conflictCount: 0, remainingCount: 0 };
    }

    let syncedCount = 0;
    let conflictCount = 0;
    const remaining: OfflineQueueItem[] = [];

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.status === "conflict") {
            conflictCount++;
            remaining.push(item);
            continue;
        }
        try {
            await executor(item.method, item.endpoint, {
                ...item.payload,
                idempotencyKey: item.idempotencyKey,
                capturedAt: item.payload?.capturedAt || item.createdAt,
            });
            syncedCount++;
        } catch (err: any) {
            const status = err?.response?.status ?? err?.status;
            const serverMsg = err?.response?.data?.message || err?.message || "Sync failed";
            if (status === 409) {
                conflictCount++;
                remaining.push({ ...item, status: "conflict", conflictMessage: serverMsg });
            } else if (!status || status >= 500) {
                // Network dropped or transient server error: preserve this + tail untouched for next flush
                remaining.push(...items.slice(i));
                break;
            } else {
                // 400 / 403 / 404 validation conflict -> mark for user review
                conflictCount++;
                remaining.push({ ...item, status: "conflict", conflictMessage: serverMsg });
            }
        }
    }

    await saveOutboxItems(remaining);
    return { syncedCount, conflictCount, remainingCount: remaining.length };
}
