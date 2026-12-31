import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const RUNTIME_FALLBACK_KEYS = new Set(["authToken", "refreshToken", "userData"]);
const runtimeAuthFallback = new Map<string, string>();
const inflightReads = new Map<string, Promise<string | null>>();

export function setRuntimeAuthFallback(key: string, value: string | null): void {
    if (!RUNTIME_FALLBACK_KEYS.has(key)) return;
    if (typeof value === "string" && value.length > 0) {
        runtimeAuthFallback.set(key, value);
    } else {
        runtimeAuthFallback.delete(key);
    }
}

export function clearRuntimeAuthFallback(): void {
    runtimeAuthFallback.clear();
}

/**
 * Cross-platform storage with safety timeouts and read deduplication
 * so concurrent Android Keystore reads cannot contend and drop authToken to null.
 */
const withTimeout = <T>(
    promise: Promise<T>,
    timeoutMs: number,
    fallback: T,
    onTimeout?: () => T
): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<T>((resolve) => {
        timer = setTimeout(() => {
            console.warn(`[Storage] Operation timed out after ${timeoutMs}ms`);
            resolve(onTimeout ? onTimeout() : fallback);
        }, timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
    });
};

const withStrictTimeout = <T>(promise: Promise<T>, timeoutMs: number, opLabel: string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`[Storage] Strict operation "${opLabel}" timed out after ${timeoutMs}ms`));
        }, timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
    });
};

export const storage = {
    async getItem(key: string, options?: SecureStore.SecureStoreOptions): Promise<string | null> {
        if (Platform.OS === "web") {
            try { return localStorage.getItem(key); } catch(e) { return null; }
        }

        // Deduplicate concurrent native SecureStore reads for the same key
        if (!options) {
            const existing = inflightReads.get(key);
            if (existing) return existing;
        }

        const runRead = (async () => {
            try {
                const op = options ? SecureStore.getItemAsync(key, options) : SecureStore.getItemAsync(key);
                const val = await withTimeout(op, 8000, null, () => {
                    if (RUNTIME_FALLBACK_KEYS.has(key) && runtimeAuthFallback.has(key)) {
                        return runtimeAuthFallback.get(key) ?? null;
                    }
                    return null;
                });
                if (typeof val === "string" && val.length > 0 && RUNTIME_FALLBACK_KEYS.has(key)) {
                    runtimeAuthFallback.set(key, val);
                }
                return val;
            } catch {
                if (RUNTIME_FALLBACK_KEYS.has(key) && runtimeAuthFallback.has(key)) {
                    return runtimeAuthFallback.get(key) ?? null;
                }
                return null;
            } finally {
                if (!options) {
                    inflightReads.delete(key);
                }
            }
        })();

        if (!options) {
            inflightReads.set(key, runRead);
        }
        return runRead;
    },

    async setItem(key: string, value: string, options?: SecureStore.SecureStoreOptions): Promise<void> {
        if (RUNTIME_FALLBACK_KEYS.has(key)) {
            setRuntimeAuthFallback(key, value);
        }
        if (Platform.OS === "web") {
            try { localStorage.setItem(key, value); } catch(e) {}
            return;
        }
        const op = options ? SecureStore.setItemAsync(key, value, options) : SecureStore.setItemAsync(key, value);
        await withTimeout(op, 8000, undefined);
    },

    async deleteItem(key: string, options?: SecureStore.SecureStoreOptions): Promise<void> {
        if (RUNTIME_FALLBACK_KEYS.has(key)) {
            runtimeAuthFallback.delete(key);
        }
        if (Platform.OS === "web") {
            try { localStorage.removeItem(key); } catch(e) {}
            return;
        }
        const op = options ? SecureStore.deleteItemAsync(key, options) : SecureStore.deleteItemAsync(key);
        await withTimeout(op, 8000, undefined);
    },

    /**
     * Strict storage operations for protected offline queue persistence.
     * Distinguishes a genuinely missing key (`null`) from timeouts or storage failures (throws).
     */
    async getItemStrict(
        key: string,
        timeoutMs = 8000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<string | null> {
        if (Platform.OS === "web") {
            return localStorage.getItem(key);
        }
        const op = options ? SecureStore.getItemAsync(key, options) : SecureStore.getItemAsync(key);
        const val = await withStrictTimeout(op, timeoutMs, `get:${key}`);
        if (typeof val === "string" && val.length > 0 && RUNTIME_FALLBACK_KEYS.has(key)) {
            runtimeAuthFallback.set(key, val);
        }
        return val;
    },

    async setItemStrict(
        key: string,
        value: string,
        timeoutMs = 8000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<void> {
        if (RUNTIME_FALLBACK_KEYS.has(key)) {
            setRuntimeAuthFallback(key, value);
        }
        if (Platform.OS === "web") {
            localStorage.setItem(key, value);
            return;
        }
        const op = options ? SecureStore.setItemAsync(key, value, options) : SecureStore.setItemAsync(key, value);
        await withStrictTimeout(op, timeoutMs, `set:${key}`);
    },

    async deleteItemStrict(
        key: string,
        timeoutMs = 8000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<void> {
        if (RUNTIME_FALLBACK_KEYS.has(key)) {
            runtimeAuthFallback.delete(key);
        }
        if (Platform.OS === "web") {
            localStorage.removeItem(key);
            return;
        }
        const op = options ? SecureStore.deleteItemAsync(key, options) : SecureStore.deleteItemAsync(key);
        await withStrictTimeout(op, timeoutMs, `delete:${key}`);
    },
};
