import * as FileSystem from "expo-file-system/legacy";

export const USER_CACHE_KEY_PREFIXES = [
    "@cache_",
    "@offline_cache_",
    "@contacts_list_",
    "@projects_list_",
    "@enc_cache_",
] as const;

export const AUTH_CACHE_DIRTY_KEY = "authCacheCleanupPending";
export const AUTH_ASYNC_DIRTY_KEY = "@auth_cache_cleanup_pending";
export const AUTH_FS_DIRTY_FILENAME = ".auth_cache_cleanup_pending";
export const AUTH_CREDENTIAL_TX_KEY = "authCredentialTxPending";
export const AUTH_ASYNC_TX_KEY = "@auth_credential_tx_pending";
export const AUTH_FS_TX_FILENAME = ".auth_credential_tx_pending";
export const AUTH_CACHE_OWNER_KEY = "authLastCacheOwnerUserId";

function getFsSentinelPath(filename: string): string | null {
    const baseDir = FileSystem?.documentDirectory;
    if (typeof baseDir !== "string" || !baseDir.trim()) return null;
    return `${baseDir}${filename}`;
}

async function readFsSentinel(filename: string): Promise<"1" | null | "__READ_ERROR__"> {
    const path = getFsSentinelPath(filename);
    if (!path) return null;
    try {
        const info = await FileSystem.getInfoAsync(path);
        if (!info || !info.exists) return null;
        const content = await FileSystem.readAsStringAsync(path);
        return content === "1" ? "1" : "1";
    } catch {
        return "__READ_ERROR__";
    }
}

async function writeFsSentinel(filename: string): Promise<void> {
    const path = getFsSentinelPath(filename);
    if (!path) return;
    await FileSystem.writeAsStringAsync(path, "1");
}

async function clearFsSentinel(filename: string): Promise<void> {
    const path = getFsSentinelPath(filename);
    if (!path) return;
    await FileSystem.deleteAsync(path, { idempotent: true });
}

export const readFsDirtySentinel = () => readFsSentinel(AUTH_FS_DIRTY_FILENAME);
export const writeFsDirtySentinel = () => writeFsSentinel(AUTH_FS_DIRTY_FILENAME);
export const clearFsDirtySentinel = () => clearFsSentinel(AUTH_FS_DIRTY_FILENAME);
export const readFsTxSentinel = () => readFsSentinel(AUTH_FS_TX_FILENAME);
export const writeFsTxSentinel = () => writeFsSentinel(AUTH_FS_TX_FILENAME);
export const clearFsTxSentinel = () => clearFsSentinel(AUTH_FS_TX_FILENAME);
