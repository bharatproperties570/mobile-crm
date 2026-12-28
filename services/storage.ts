import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Cross-platform storage with safety timeouts to prevent startup hangs.
 */
const withTimeout = <T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<T>((resolve) => {
        timer = setTimeout(() => {
            console.warn(`[Storage] Operation timed out after ${timeoutMs}ms`);
            resolve(fallback);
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
        // Safety timeout of 3s for native storage to prevent white screen hangs
        const op = options ? SecureStore.getItemAsync(key, options) : SecureStore.getItemAsync(key);
        return withTimeout(op, 3000, null);
    },

    async setItem(key: string, value: string, options?: SecureStore.SecureStoreOptions): Promise<void> {
        if (Platform.OS === "web") {
            try { localStorage.setItem(key, value); } catch(e) {}
            return;
        }
        const op = options ? SecureStore.setItemAsync(key, value, options) : SecureStore.setItemAsync(key, value);
        await withTimeout(op, 5000, undefined);
    },

    async deleteItem(key: string, options?: SecureStore.SecureStoreOptions): Promise<void> {
        if (Platform.OS === "web") {
            try { localStorage.removeItem(key); } catch(e) {}
            return;
        }
        const op = options ? SecureStore.deleteItemAsync(key, options) : SecureStore.deleteItemAsync(key);
        await withTimeout(op, 5000, undefined);
    },

    /**
     * Strict storage operations for protected offline queue persistence.
     * Distinguishes a genuinely missing key (`null`) from timeouts or storage failures (throws).
     */
    async getItemStrict(
        key: string,
        timeoutMs = 3000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<string | null> {
        if (Platform.OS === "web") {
            return localStorage.getItem(key);
        }
        const op = options ? SecureStore.getItemAsync(key, options) : SecureStore.getItemAsync(key);
        return withStrictTimeout(op, timeoutMs, `get:${key}`);
    },

    async setItemStrict(
        key: string,
        value: string,
        timeoutMs = 5000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<void> {
        if (Platform.OS === "web") {
            localStorage.setItem(key, value);
            return;
        }
        const op = options ? SecureStore.setItemAsync(key, value, options) : SecureStore.setItemAsync(key, value);
        await withStrictTimeout(op, timeoutMs, `set:${key}`);
    },

    async deleteItemStrict(
        key: string,
        timeoutMs = 5000,
        options?: SecureStore.SecureStoreOptions
    ): Promise<void> {
        if (Platform.OS === "web") {
            localStorage.removeItem(key);
            return;
        }
        const op = options ? SecureStore.deleteItemAsync(key, options) : SecureStore.deleteItemAsync(key);
        await withStrictTimeout(op, timeoutMs, `delete:${key}`);
    },
};
