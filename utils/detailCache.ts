import AsyncStorage from "@react-native-async-storage/async-storage";

export type DetailEntityKind = "lead" | "deal" | "contact" | "company" | "inventory" | "project";

interface CacheEntry<T> {
    data: T;
    updatedAt: number;
}

const MAX_MEMORY_ENTRIES = 60;
const DEFAULT_STALE_MS = 120_000;

const detailMemoryStore = new Map<string, CacheEntry<any>>();
const seedEntityStore = new Map<string, CacheEntry<any>>();

function makeKey(kind: DetailEntityKind, id: string): string {
    return `${kind}:${id}`;
}

export function makeDetailStorageKey(kind: DetailEntityKind, id: string): string {
    return `@cache_${kind}_detail_${id}`;
}

function touchLru<T>(store: Map<string, CacheEntry<T>>, key: string, entry: CacheEntry<T>) {
    if (store.has(key)) {
        store.delete(key);
    }
    store.set(key, entry);
    if (store.size > MAX_MEMORY_ENTRIES) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
            store.delete(oldestKey);
        }
    }
}

/**
 * Seeds lightweight list-row entity data right before navigating to a detail page
 * so the detail hero header and core details render immediately (0ms) with no spinner.
 */
export function seedDetailEntity<T>(kind: DetailEntityKind, id: string | undefined | null, entity: T | null | undefined): void {
    const cleanId = String(id || "").trim();
    if (!cleanId || !entity || typeof entity !== "object") return;
    touchLru(seedEntityStore, makeKey(kind, cleanId), {
        data: entity,
        updatedAt: Date.now(),
    });
}

export function getSeededDetailEntity<T>(kind: DetailEntityKind, id: string | undefined | null): T | null {
    const cleanId = String(id || "").trim();
    if (!cleanId) return null;
    const entry = seedEntityStore.get(makeKey(kind, cleanId));
    return entry ? (entry.data as T) : null;
}

export function getDetailMemoryCache<T>(kind: DetailEntityKind, id: string | undefined | null): CacheEntry<T> | null {
    const cleanId = String(id || "").trim();
    if (!cleanId) return null;
    const key = makeKey(kind, cleanId);
    const entry = detailMemoryStore.get(key);
    if (!entry) return null;
    touchLru(detailMemoryStore, key, entry);
    return entry as CacheEntry<T>;
}

export function isDetailCacheFresh(updatedAt: number | undefined | null, staleMs = DEFAULT_STALE_MS): boolean {
    if (!updatedAt || !Number.isFinite(updatedAt)) return false;
    return Date.now() - updatedAt < staleMs;
}

export function setDetailMemoryCache<T>(kind: DetailEntityKind, id: string | undefined | null, data: T): void {
    const cleanId = String(id || "").trim();
    if (!cleanId || !data) return;
    touchLru(detailMemoryStore, makeKey(kind, cleanId), {
        data,
        updatedAt: Date.now(),
    });
}

export async function readDetailSnapshot<T>(kind: DetailEntityKind, id: string | undefined | null): Promise<T | null> {
    const cleanId = String(id || "").trim();
    if (!cleanId) return null;
    const mem = getDetailMemoryCache<T>(kind, cleanId);
    if (mem?.data) return mem.data;
    try {
        const raw = await AsyncStorage.getItem(makeDetailStorageKey(kind, cleanId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as T;
        setDetailMemoryCache(kind, cleanId, parsed);
        return parsed;
    } catch {
        return null;
    }
}

export async function writeDetailSnapshot<T>(kind: DetailEntityKind, id: string | undefined | null, payload: T): Promise<void> {
    const cleanId = String(id || "").trim();
    if (!cleanId || !payload) return;
    setDetailMemoryCache(kind, cleanId, payload);
    try {
        await AsyncStorage.setItem(makeDetailStorageKey(kind, cleanId), JSON.stringify(payload));
    } catch {
        // Ignore AsyncStorage write failures
    }
}

export async function deleteDetailSnapshot(kind: DetailEntityKind, id: string | undefined | null): Promise<void> {
    const cleanId = String(id || "").trim();
    if (!cleanId) return;
    const key = makeKey(kind, cleanId);
    detailMemoryStore.delete(key);
    seedEntityStore.delete(key);
    try {
        await AsyncStorage.removeItem(makeDetailStorageKey(kind, cleanId));
    } catch {
        // Ignore AsyncStorage delete failures
    }
}

/**
 * Optimistically patches seeded & in-memory detail snapshots in 0ms and returns
 * a rollback closure to restore prior snapshots if the server request rejects.
 */
export function patchDetailSnapshot<T extends Record<string, any>>(
    kind: DetailEntityKind,
    id: string | undefined | null,
    patch: Record<string, any>
): () => void {
    const cleanId = String(id || "").trim();
    if (!cleanId || !patch || typeof patch !== "object") return () => {};

    const key = makeKey(kind, cleanId);
    const prevDetail = detailMemoryStore.get(key);
    const prevSeed = seedEntityStore.get(key);

    if (prevDetail?.data && typeof prevDetail.data === "object") {
        touchLru(detailMemoryStore, key, {
            data: { ...prevDetail.data, ...patch } as T,
            updatedAt: Date.now(),
        });
    }
    if (prevSeed?.data && typeof prevSeed.data === "object") {
        touchLru(seedEntityStore, key, {
            data: { ...prevSeed.data, ...patch } as T,
            updatedAt: Date.now(),
        });
    }

    return () => {
        if (prevDetail) detailMemoryStore.set(key, prevDetail);
        else detailMemoryStore.delete(key);
        if (prevSeed) seedEntityStore.set(key, prevSeed);
        else seedEntityStore.delete(key);
    };
}

export function clearDetailCacheForTests(): void {
    detailMemoryStore.clear();
    seedEntityStore.clear();
}
