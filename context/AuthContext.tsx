import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSegments, useRootNavigationState } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { clearRuntimeAuthFallback, storage } from "@/services/storage";
import api, { set401Callback } from "@/services/api";
import { clearOfflineQueue } from "@/services/offlineQueue.service";
import jarvisService from "@/services/jarvis.service";
import CallSyncService from "@/services/CallSyncService";
import EncryptedCacheService from "@/services/encryptedCache.service";
import { clearBiometricPreference } from "@/services/biometricAuth.service";
import { clearPaginatedSearchMemoryCache } from "@/hooks/usePaginatedSearch";
import * as SplashScreen from "expo-splash-screen";
import {
    AUTH_ASYNC_DIRTY_KEY,
    AUTH_ASYNC_TX_KEY,
    AUTH_CACHE_DIRTY_KEY,
    AUTH_CACHE_OWNER_KEY,
    AUTH_CREDENTIAL_TX_KEY,
    AUTH_FS_DIRTY_FILENAME,
    AUTH_FS_TX_FILENAME,
    USER_CACHE_KEY_PREFIXES,
    classifySentinelValue,
    clearFsDirtySentinel,
    clearFsTxSentinel,
    isSentinelBlocked,
    isSentinelUnreadable,
    readFsDirtySentinel,
    readFsTxSentinel,
    writeFsDirtySentinel,
    writeFsTxSentinel,
} from "@/services/authCacheKeys";

export interface RefreshSessionUserResult {
    success: boolean;
    error?: string;
    status?: number;
}

export {
    AUTH_ASYNC_DIRTY_KEY,
    AUTH_ASYNC_TX_KEY,
    AUTH_CACHE_DIRTY_KEY,
    AUTH_CACHE_OWNER_KEY,
    AUTH_CREDENTIAL_TX_KEY,
    AUTH_FS_DIRTY_FILENAME,
    AUTH_FS_TX_FILENAME,
    USER_CACHE_KEY_PREFIXES,
    clearFsDirtySentinel,
    clearFsTxSentinel,
    readFsDirtySentinel,
    readFsTxSentinel,
    writeFsDirtySentinel,
    writeFsTxSentinel,
};

export interface CacheCleanupResult {
    success: boolean;
    removedKeys: string[];
    error?: string;
}

export function isUserCacheStorageKey(key: string, includeOfflineQueues = false): boolean {
    if (typeof key !== "string" || !key) return false;
    if (USER_CACHE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        return true;
    }
    if (
        includeOfflineQueues &&
        (key === "@offline_mutation_queue" || key === "@jarvis_offline_queue")
    ) {
        return true;
    }
    return false;
}

/**
 * Enumerates and removes user-scoped AsyncStorage cache keys (and optional offline queues).
 * Reports exact cleanup success/failure instead of swallowing storage errors silently.
 */
export async function clearUserAsyncCaches(
    includeOfflineQueues = false
): Promise<CacheCleanupResult> {
    const errors: string[] = [];
    let removedKeys: string[] = [];

    if (includeOfflineQueues) {
        const queueResults = await Promise.allSettled([
            clearOfflineQueue(),
            jarvisService.clearOfflineQueue(),
        ]);
        for (const res of queueResults) {
            if (res.status === "rejected") {
                errors.push(
                    res.reason instanceof Error
                        ? res.reason.message
                        : "Failed to clear offline queue"
                );
            }
        }
    }

    let cacheKeys: string[] = [];
    try {
        const keys = await AsyncStorage.getAllKeys();
        if (!Array.isArray(keys)) {
            throw new Error("AsyncStorage.getAllKeys returned an invalid key list");
        }
        cacheKeys = keys.filter((k) =>
            isUserCacheStorageKey(k, includeOfflineQueues)
        );
    } catch (err: any) {
        errors.push(err?.message || "Failed to enumerate AsyncStorage cache keys");
        cacheKeys = [];
    }

    if (cacheKeys.length > 0) {
        try {
            await AsyncStorage.multiRemove(cacheKeys);
            removedKeys = cacheKeys;
        } catch (err: any) {
            errors.push(err?.message || "Failed to remove AsyncStorage cache keys");
            removedKeys = [];
        }
    }

    if (errors.length > 0) {
        console.warn(`[AuthContext] Cache cleanup incomplete (${errors.length} error(s))`);
        return {
            success: false,
            removedKeys,
            error: errors.join("; "),
        };
    }

    return {
        success: true,
        removedKeys,
    };
}

interface AuthContextType {
    token: string | null;
    refreshToken: string | null;
    user: any | null;
    isAuthenticated: boolean;
    loading: boolean;
    sessionGeneration: number;
    lastCacheCleanup: CacheCleanupResult | null;
    login: (token: string, refreshToken: string, user: any) => Promise<void>;
    logout: (skipServerRevoke?: boolean) => Promise<CacheCleanupResult>;
    checkAuth: () => Promise<void>;
    refreshSessionUser: () => Promise<RefreshSessionUserResult>;
    updateSessionTokens: (newToken: string, newRefreshToken?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [token, setToken] = useState<string | null>(null);
    const [refreshToken, setRefreshToken] = useState<string | null>(null);
    const [user, setUser] = useState<any | null>(null);

    // loading=true on mount — prevents redirect engine from firing before auth check
    const [loading, setLoading] = useState(true);
    const [sessionGeneration, setSessionGeneration] = useState(0);
    const [lastCacheCleanup, setLastCacheCleanup] = useState<CacheCleanupResult | null>(null);

    const router = useRouter();
    const rootNavigationState = useRootNavigationState();

    // Safety: useSegments can throw if router isn't mounted yet
    let segments: string[] = [];
    try {
        segments = useSegments();
    } catch {
        // Router not ready — will retry on next render
    }

    // ── Auth Check ─────────────────────────────────────────────────────────────
    // CRITICAL: SplashScreen.hideAsync() is called INSIDE this function's finally
    // block. This guarantees the splash ONLY hides after auth state is resolved,
    // meaning the correct destination screen is rendered BEFORE the splash goes away.
    // This eliminates the white flash window entirely.
    const refreshSessionUser = async (): Promise<RefreshSessionUserResult> => {
        try {
            const res = await api.get("/auth/me", { timeout: 10000 });
            const httpStatus = res?.status;
            if (typeof httpStatus === "number" && (httpStatus < 200 || httpStatus >= 300)) {
                return {
                    success: false,
                    status: httpStatus,
                    error: "Unable to refresh role permissions from server.",
                };
            }
            if (!res?.data || typeof res.data !== "object" || res.data.success === false) {
                return {
                    success: false,
                    status: httpStatus,
                    error: "Server returned an invalid permissions response.",
                };
            }
            const freshUser = res.data.user;
            const hasValidUserObject =
                Boolean(freshUser) &&
                typeof freshUser === "object" &&
                !Array.isArray(freshUser) &&
                Boolean(freshUser._id || freshUser.id);
            if (!hasValidUserObject) {
                return {
                    success: false,
                    status: httpStatus,
                    error: "Server response did not include a valid user profile.",
                };
            }
            setUser(freshUser);
            await storage.setItem("userData", JSON.stringify(freshUser));
            const freshId = freshUser._id || freshUser.id ? String(freshUser._id || freshUser.id) : null;
            if (freshId) {
                CallSyncService.setActiveUserId(freshId);
            }
            return { success: true, status: httpStatus };
        } catch (err: any) {
            // 401 is handled globally by api interceptor (do not duplicate logout here)
            const status = err?.response?.status;
            if (status !== 401) {
                console.warn("[AuthContext] Background /auth/me refresh skipped");
                return {
                    success: false,
                    status,
                    error: "Unable to refresh role permissions. Please check your connection and try again.",
                };
            }
            return {
                success: false,
                status: 401,
                error: "Session expired. Please sign in again.",
            };
        }
    };

    const checkAuth = async () => {
        setLoading(true);
        console.log("[AuthContext] Starting auth check...");

        // Failsafe ref: prevents stale-closure double-fire bug
        const done = { value: false };

        const timeout = setTimeout(() => {
            if (!done.value) {
                done.value = true;
                console.warn("[AuthContext] Auth check timed out (8s). Forcing resolution.");
                setLoading(false);
                SplashScreen.hideAsync().catch(() => {});
            }
        }, 8000);

        try {
            const [
                savedToken,
                savedRefreshToken,
                savedUser,
                storedOwner,
                dirtyFlag,
                asyncDirtyFlag,
                fsDirtyFlag,
                txFlag,
                asyncTxFlag,
                fsTxFlag,
            ] = await Promise.all([
                storage.getItem("authToken"),
                storage.getItem("refreshToken"),
                storage.getItem("userData"),
                storage.getItemStrict(AUTH_CACHE_OWNER_KEY).catch(() => "__READ_ERROR__"),
                storage.getItemStrict(AUTH_CACHE_DIRTY_KEY).catch(() => "__READ_ERROR__"),
                AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY).catch(() => "__READ_ERROR__"),
                readFsDirtySentinel(),
                storage.getItemStrict(AUTH_CREDENTIAL_TX_KEY).catch(() => "__READ_ERROR__"),
                AsyncStorage.getItem(AUTH_ASYNC_TX_KEY).catch(() => "__READ_ERROR__"),
                readFsTxSentinel(),
            ]);

            let parsedSavedUser: any = null;
            let restoredUserId: string | null = null;
            if (savedUser) {
                try {
                    parsedSavedUser = JSON.parse(savedUser);
                    restoredUserId =
                        parsedSavedUser?._id || parsedSavedUser?.id
                            ? String(parsedSavedUser._id || parsedSavedUser.id)
                            : null;
                } catch {
                    parsedSavedUser = null;
                    restoredUserId = null;
                }
            }

            const cleanupUncertain = [dirtyFlag, asyncDirtyFlag, fsDirtyFlag].some(isSentinelBlocked);

            const txIncomplete = [txFlag, asyncTxFlag, fsTxFlag].some(isSentinelBlocked);

            const hasPartialCredentials =
                (Boolean(savedToken) && (!savedUser || !restoredUserId)) ||
                (!savedToken && (Boolean(savedRefreshToken) || Boolean(savedUser)));

            const ownerMismatch =
                storedOwner === "__READ_ERROR__" ||
                (Boolean(savedToken) &&
                    Boolean(restoredUserId) &&
                    storedOwner !== null &&
                    storedOwner !== restoredUserId);

            if (cleanupUncertain || txIncomplete || hasPartialCredentials || ownerMismatch) {
                const ownerForRecovery =
                    storedOwner && storedOwner !== "__READ_ERROR__" ? storedOwner : null;
                const candidateUids = Array.from(
                    new Set([ownerForRecovery, restoredUserId].filter((v): v is string => Boolean(v)))
                );
                let dekDestroyOk = true;
                for (const uid of candidateUids) {
                    try {
                        await EncryptedCacheService.destroyAccountKey(uid);
                    } catch {
                        dekDestroyOk = false;
                    }
                }
                const recoveryCleanup = await clearUserAsyncCaches(true);

                let strictCredsDeletedOk = true;
                const credDeleteResults = await Promise.allSettled([
                    storage.deleteItemStrict("authToken"),
                    storage.deleteItemStrict("refreshToken"),
                    storage.deleteItemStrict("userData"),
                    storage.deleteItemStrict(AUTH_CACHE_OWNER_KEY),
                ]);
                for (const res of credDeleteResults) {
                    if (res.status === "rejected") {
                        strictCredsDeletedOk = false;
                    }
                }

                const anySentinelUnreadable = [
                    dirtyFlag,
                    asyncDirtyFlag,
                    fsDirtyFlag,
                    txFlag,
                    asyncTxFlag,
                    fsTxFlag,
                ].some(isSentinelUnreadable);

                let clearSentinelsOk = true;
                if (dekDestroyOk && recoveryCleanup.success && strictCredsDeletedOk && !anySentinelUnreadable) {
                    const clearResults = await Promise.allSettled([
                        storage.deleteItemStrict(AUTH_CACHE_DIRTY_KEY),
                        AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY),
                        clearFsDirtySentinel(),
                        storage.deleteItemStrict(AUTH_CREDENTIAL_TX_KEY),
                        AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY),
                        clearFsTxSentinel(),
                    ]);
                    for (const res of clearResults) {
                        if (res.status === "rejected") {
                            clearSentinelsOk = false;
                        }
                    }
                } else {
                    clearSentinelsOk = false;
                }

                const fullRecoveryOk =
                    dekDestroyOk && recoveryCleanup.success && strictCredsDeletedOk && clearSentinelsOk;
                setLastCacheCleanup(
                    fullRecoveryOk
                        ? recoveryCleanup
                        : {
                              success: false,
                              removedKeys: recoveryCleanup.removedKeys,
                              error: "Failed to complete pending credential/cache recovery",
                          }
                );

                await EncryptedCacheService.deactivateSession().catch(() => {});
                setSessionGeneration(0);
                setToken(null);
                setRefreshToken(null);
                setUser(null);
                CallSyncService.invalidateSession();
                CallSyncService.setActiveUserId(null);
                console.warn("[AuthContext] Blocked session restore: incomplete credential publication or pending cleanup");
                return;
            }

            if (savedToken) {
                let restoredGen = 0;
                if (restoredUserId) {
                    try {
                        const activated = await EncryptedCacheService.activateSession(restoredUserId);
                        restoredGen = activated.sessionGeneration;
                    } catch {
                        await EncryptedCacheService.deactivateSession().catch(() => {});
                        setSessionGeneration(0);
                        await Promise.allSettled([
                            storage.deleteItemStrict("authToken"),
                            storage.deleteItemStrict("refreshToken"),
                            storage.deleteItemStrict("userData"),
                        ]);
                        CallSyncService.invalidateSession();
                        CallSyncService.setActiveUserId(null);
                        console.warn("[AuthContext] Blocked session restore: encrypted cache key initialization failed");
                        return;
                    }
                }
                console.log("[AuthContext] ✅ Token found — restoring session");
                setToken(savedToken);
                setRefreshToken(savedRefreshToken);
                if (parsedSavedUser) {
                    setUser(parsedSavedUser);
                }
                setSessionGeneration(restoredGen);
                if (restoredUserId) {
                    CallSyncService.setActiveUserId(restoredUserId);
                }
                // Refresh authoritative RBAC/user state from backend in background
                refreshSessionUser().catch(() => {});
            } else {
                await EncryptedCacheService.deactivateSession().catch(() => {});
                setSessionGeneration(0);
                CallSyncService.invalidateSession();
                CallSyncService.setActiveUserId(null);
                console.log("[AuthContext] No token — user must log in");
            }
        } catch (error) {
            console.error("[AuthContext] Auth check error:", error);
        } finally {
            if (!done.value) {
                done.value = true;
                clearTimeout(timeout);
                setLoading(false);

                // ── The ONE place splash screen hides ─────────────────────────
                // At this point:
                //   • loading will become false (triggering redirect effect)
                //   • router.replace() will have the correct destination
                //   • the screen behind the splash is already dark (#121212)
                // So when splash lifts: user sees correct dark screen immediately.
                SplashScreen.hideAsync().catch(() => {});
                console.log("[AuthContext] ✅ Auth resolved — splash hiding now");
            }
        }
    };

    // ── Mount: register 401 handler + run auth check ────────────────────────
    useEffect(() => {
        if (set401Callback) {
            set401Callback(async () => {
                console.warn("[AuthContext] 401 detected → logout");
                await logout(true);
            });
        }
        checkAuth();
    }, []);

    // ── Redirect Engine ────────────────────────────────────────────────────────
    // Fires whenever loading or token changes.
    // loading=true → skip (auth not resolved yet)
    // loading=false + token → go to tabs
    // loading=false + no token → go to login
    useEffect(() => {
        if (loading) return; // Wait for auth check to complete
        if (!rootNavigationState?.key) return; // Wait for navigation to be ready

        const group = segments?.[0];
        const inAuthGroup = group === "(auth)";
        const isAtRoot = !segments || segments.length === 0;

        // In production on Android, imperative routing during mount can cause black screens.
        // A short timeout ensures the navigation container is fully settled.
        const redirectTimer = setTimeout(() => {
            if (!token) {
                if (!inAuthGroup) {
                    console.log("[AuthContext] Redirect → /(auth)/login");
                    router.replace("/(auth)/login");
                }
            } else {
                if (isAtRoot || inAuthGroup) {
                    console.log("[AuthContext] Redirect → /(tabs)");
                    router.replace("/(tabs)");
                }
            }
        }, 50);

        return () => clearTimeout(redirectTimer);
    }, [token, loading, rootNavigationState?.key, segments]);
    // NOTE: Intentionally NOT including `segments` in deps — it causes loop
    // when navigating. token+loading is the correct minimal dependency set.

    // ── Auth Actions ───────────────────────────────────────────────────────────
    const login = async (newToken: string, newRefreshToken: string, userData: any) => {
        // 1. Immediately invalidate any active in-flight sync & encrypted cache session before inspecting/mutating credentials
        await EncryptedCacheService.deactivateSession();
        setSessionGeneration(0);
        CallSyncService.invalidateSession();
        CallSyncService.setActiveUserId(null);

        let priorId: string | null = user?._id || user?.id ? String(user?._id || user?.id) : null;
        let priorOwner: string | null = null;
        let dirtyFlag: string | null = null;
        let asyncDirtyFlag: string | null = null;
        let fsDirtyFlag: string | null = null;
        let txFlag: string | null = null;
        let asyncTxFlag: string | null = null;
        let fsTxFlag: string | null = null;

        try {
            const [
                priorRaw,
                storedOwner,
                storedDirty,
                storedAsyncDirty,
                storedFsDirty,
                storedTx,
                storedAsyncTx,
                storedFsTx,
            ] = await Promise.all([
                storage.getItem("userData"),
                storage.getItemStrict(AUTH_CACHE_OWNER_KEY),
                storage.getItemStrict(AUTH_CACHE_DIRTY_KEY),
                AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY),
                readFsDirtySentinel(),
                storage.getItemStrict(AUTH_CREDENTIAL_TX_KEY),
                AsyncStorage.getItem(AUTH_ASYNC_TX_KEY),
                readFsTxSentinel(),
            ]);
            if (priorRaw) {
                try {
                    const priorUser = JSON.parse(priorRaw);
                    const parsedId = priorUser?._id || priorUser?.id;
                    if (parsedId) priorId = String(parsedId);
                } catch {}
            }
            priorOwner = storedOwner ? String(storedOwner) : null;
            dirtyFlag = storedDirty;
            asyncDirtyFlag = storedAsyncDirty;
            fsDirtyFlag = storedFsDirty;
            txFlag = storedTx;
            asyncTxFlag = storedAsyncTx;
            fsTxFlag = storedFsTx;
            if (
                [
                    dirtyFlag,
                    asyncDirtyFlag,
                    fsDirtyFlag,
                    txFlag,
                    asyncTxFlag,
                    fsTxFlag,
                ].some(isSentinelUnreadable)
            ) {
                throw new Error("Unable to verify sentinel state");
            }
        } catch (storageErr: any) {
            setToken(null);
            setRefreshToken(null);
            setUser(null);
            await Promise.allSettled([
                storage.deleteItemStrict("authToken"),
                storage.deleteItemStrict("refreshToken"),
                storage.deleteItemStrict("userData"),
            ]);
            const cleanupError = {
                success: false,
                removedKeys: [],
                error: storageErr?.message || "Unable to verify prior session cache state",
            };
            setLastCacheCleanup(cleanupError);
            throw new Error(
                "Unable to complete sign-in safely: could not verify previous session cache state."
            );
        }

        const effectivePriorId = priorId || priorOwner;
        const nextId = userData?._id || userData?.id ? String(userData._id || userData.id) : null;
        const wasDirty = [
            dirtyFlag,
            asyncDirtyFlag,
            fsDirtyFlag,
            txFlag,
            asyncTxFlag,
            fsTxFlag,
        ].some((val) => classifySentinelValue(val) !== "clear");
        const switchedAccount = Boolean(
            effectivePriorId && (!nextId || String(effectivePriorId) !== nextId)
        );
        const requiresStrictIsolation = switchedAccount || wasDirty;

        // 2. If switching accounts (or recovering from dirty logout), revoke prior credentials first
        // so the previous account cannot remain active or be restored as a fallback if cleanup fails.
        if (requiresStrictIsolation) {
            setToken(null);
            setRefreshToken(null);
            setUser(null);
            try {
                await Promise.all([
                    storage.deleteItemStrict("authToken"),
                    storage.deleteItemStrict("refreshToken"),
                    storage.deleteItemStrict("userData"),
                    storage.setItemStrict(AUTH_CACHE_DIRTY_KEY, "1"),
                    AsyncStorage.setItem(AUTH_ASYNC_DIRTY_KEY, "1"),
                    writeFsDirtySentinel(),
                ]);
            } catch (credErr: any) {
                await Promise.all([
                    storage.deleteItem("authToken"),
                    storage.deleteItem("refreshToken"),
                    storage.deleteItem("userData"),
                    AsyncStorage.setItem(AUTH_ASYNC_DIRTY_KEY, "1"),
                    writeFsDirtySentinel(),
                ]).catch(() => {});
                const cleanupError = {
                    success: false,
                    removedKeys: [],
                    error: credErr?.message || "Failed to isolate previous session credentials",
                };
                setLastCacheCleanup(cleanupError);
                throw new Error(
                    "Unable to switch accounts safely because prior credentials could not be isolated. Please try again."
                );
            }

            if (effectivePriorId) {
                try {
                    await EncryptedCacheService.destroyAccountKey(effectivePriorId);
                } catch (dekErr: any) {
                    const cleanupError = {
                        success: false,
                        removedKeys: [],
                        error: dekErr?.message || "Failed to destroy previous session encryption key",
                    };
                    setLastCacheCleanup(cleanupError);
                    throw new Error(
                        "Unable to switch accounts safely: previous encryption key could not be destroyed. Please try again."
                    );
                }
                await CallSyncService.clearSyncCursor(effectivePriorId);
            } else {
                await CallSyncService.retireLegacyGlobalCursor();
            }
        } else {
            await CallSyncService.retireLegacyGlobalCursor();
        }

        // 3. Purge prior AsyncStorage API/UI caches (and offline queues when switching or dirty)
        const cleanupResult = await clearUserAsyncCaches(requiresStrictIsolation);
        setLastCacheCleanup(cleanupResult);

        // 4. Fail closed: never persist or publish the new authenticated session if cleanup failed
        if (!cleanupResult.success) {
            setToken(null);
            setRefreshToken(null);
            setUser(null);
            CallSyncService.invalidateSession();
            CallSyncService.setActiveUserId(null);
            await Promise.all([
                storage.deleteItem("authToken"),
                storage.deleteItem("refreshToken"),
                storage.deleteItem("userData"),
            ]).catch(() => {});
            throw new Error(
                switchedAccount
                    ? "Unable to switch accounts: previous session cache could not be cleared safely. Please try again."
                    : "Unable to sign in safely: stale local cache cleanup failed. Please try again."
            );
        }

        // 5. Cleanup verified: arm credential transaction sentinels BEFORE clearing dirty sentinels
        // or writing credentials, then provision DEK, write credentials atomically, and disarm sentinels only on full success.
        let activatedGen = 0;
        let txArmed = false;
        try {
            await Promise.all([
                storage.setItemStrict(AUTH_CREDENTIAL_TX_KEY, "1"),
                AsyncStorage.setItem(AUTH_ASYNC_TX_KEY, "1"),
                writeFsTxSentinel(),
            ]);
            txArmed = true;

            await Promise.all([
                storage.deleteItemStrict(AUTH_CACHE_DIRTY_KEY),
                AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY),
                clearFsDirtySentinel(),
            ]);
            if (nextId) {
                await storage.setItemStrict(AUTH_CACHE_OWNER_KEY, nextId);
                const activated = await EncryptedCacheService.activateSession(nextId);
                activatedGen = activated.sessionGeneration;
            } else {
                await storage.deleteItemStrict(AUTH_CACHE_OWNER_KEY);
            }
            await Promise.all([
                storage.setItemStrict("authToken", newToken),
                storage.setItemStrict("refreshToken", newRefreshToken),
                storage.setItemStrict("userData", JSON.stringify(userData)),
            ]);

            // All credentials and DEK persisted safely -> disarm transaction pending sentinels
            await Promise.all([
                storage.deleteItemStrict(AUTH_CREDENTIAL_TX_KEY),
                AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY),
                clearFsTxSentinel(),
            ]);
        } catch (persistErr: any) {
            await EncryptedCacheService.deactivateSession().catch(() => {});
            setSessionGeneration(0);
            setToken(null);
            setRefreshToken(null);
            setUser(null);
            CallSyncService.invalidateSession();
            CallSyncService.setActiveUserId(null);

            const rollbackErrors: string[] = [];
            if (txArmed) {
                const rollbackResults = await Promise.allSettled([
                    storage.deleteItemStrict("authToken"),
                    storage.deleteItemStrict("refreshToken"),
                    storage.deleteItemStrict("userData"),
                    nextId ? EncryptedCacheService.destroyAccountKey(nextId) : Promise.resolve(),
                ]);
                for (const res of rollbackResults) {
                    if (res.status === "rejected") {
                        rollbackErrors.push(
                            res.reason instanceof Error
                                ? res.reason.message
                                : "Strict credential/DEK rollback failed"
                        );
                    }
                }
            }
            setLastCacheCleanup({
                success: false,
                removedKeys: [],
                error:
                    [
                        persistErr?.message || "Unable to persist authenticated session securely.",
                        ...rollbackErrors,
                    ]
                        .filter(Boolean)
                        .join("; "),
            });
            throw new Error(
                persistErr?.message || "Unable to persist authenticated session securely."
            );
        }

        setToken(newToken);
        setRefreshToken(newRefreshToken);
        setUser(userData);
        setSessionGeneration(activatedGen);
        CallSyncService.setActiveUserId(nextId);
        clearPaginatedSearchMemoryCache();
    };

    const updateSessionTokens = async (newToken: string, newRefreshToken?: string) => {
        if (!newToken) return;
        await storage.setItemStrict("authToken", newToken).catch(() => {});
        setToken(newToken);
        if (newRefreshToken) {
            await storage.setItemStrict("refreshToken", newRefreshToken).catch(() => {});
            setRefreshToken(newRefreshToken);
        }
    };

    const logout = async (skipServerRevoke = false): Promise<CacheCleanupResult> => {
        // Immediately cancel any in-flight sync and block new syncs during logout transition
        CallSyncService.setLogoutInProgress(true);

        const currentToken = token;
        const currentRefresh = refreshToken;
        const priorUserId = user?._id || user?.id ? String(user._id || user.id) : null;

        await EncryptedCacheService.deactivateSession();
        setSessionGeneration(0);

        try {
            if (!skipServerRevoke && currentToken) {
                try {
                    await api.post(
                        "/auth/logout",
                        { refreshToken: currentRefresh },
                        { timeout: 3000 }
                    );
                } catch {
                    // Best-effort server token revocation; proceed with local cleanup
                }
            }

            await CallSyncService.clearSyncCursor(priorUserId);
            clearPaginatedSearchMemoryCache();
            clearRuntimeAuthFallback();
            await clearBiometricPreference().catch(() => {});
            setToken(null);
            setRefreshToken(null);
            setUser(null);

            const preCleanupErrors: string[] = [];
            const sentinelResults = await Promise.allSettled([
                storage.setItemStrict(AUTH_CACHE_DIRTY_KEY, "1"),
                AsyncStorage.setItem(AUTH_ASYNC_DIRTY_KEY, "1"),
                writeFsDirtySentinel(),
                storage.deleteItemStrict("authToken"),
                storage.deleteItemStrict("refreshToken"),
                storage.deleteItemStrict("userData"),
                priorUserId ? EncryptedCacheService.destroyAccountKey(priorUserId) : Promise.resolve(),
            ]);
            for (const res of sentinelResults) {
                if (res.status === "rejected") {
                    preCleanupErrors.push(
                        res.reason instanceof Error
                            ? res.reason.message
                            : "SecureStore/AsyncStorage logout isolation step failed"
                    );
                }
            }

            // Clear all user-scoped caches and pending offline queues (AsyncStorage + protected SecureStore)
            const cleanupResult = await clearUserAsyncCaches(true);
            const postCleanupErrors: string[] = [];

            if (cleanupResult.success && preCleanupErrors.length === 0) {
                const clearResults = await Promise.allSettled([
                    storage.deleteItemStrict(AUTH_CACHE_DIRTY_KEY),
                    storage.deleteItemStrict(AUTH_CACHE_OWNER_KEY),
                    AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY),
                    clearFsDirtySentinel(),
                ]);
                for (const res of clearResults) {
                    if (res.status === "rejected") {
                        postCleanupErrors.push(
                            res.reason instanceof Error
                                ? res.reason.message
                                : "Failed to finalize cache cleanup state"
                        );
                    }
                }
            }

            const combinedErrors = [
                ...preCleanupErrors,
                ...(cleanupResult.error ? [cleanupResult.error] : []),
                ...postCleanupErrors,
            ];

            const finalResult: CacheCleanupResult =
                combinedErrors.length > 0 || !cleanupResult.success
                    ? {
                          success: false,
                          removedKeys: cleanupResult.removedKeys,
                          error: combinedErrors.join("; ") || "Logout cache cleanup incomplete",
                      }
                    : cleanupResult;

            if (!finalResult.success) {
                console.warn("[AuthContext] Logout cleanup completed with uncertainty");
            }
            setLastCacheCleanup(finalResult);
            return finalResult;
        } finally {
            CallSyncService.setLogoutInProgress(false);
        }
    };

    const loginRef = useRef(login);
    loginRef.current = login;
    const logoutRef = useRef(logout);
    logoutRef.current = logout;
    const checkAuthRef = useRef(checkAuth);
    checkAuthRef.current = checkAuth;
    const refreshSessionUserRef = useRef(refreshSessionUser);
    refreshSessionUserRef.current = refreshSessionUser;
    const updateSessionTokensRef = useRef(updateSessionTokens);
    updateSessionTokensRef.current = updateSessionTokens;

    const stableLogin = useCallback(
        (newToken: string, newRefreshToken: string, userData: any) => loginRef.current(newToken, newRefreshToken, userData),
        []
    );
    const stableLogout = useCallback(
        (skipServerRevoke = false) => logoutRef.current(skipServerRevoke),
        []
    );
    const stableCheckAuth = useCallback(() => checkAuthRef.current(), []);
    const stableRefreshSessionUser = useCallback(() => refreshSessionUserRef.current(), []);
    const stableUpdateSessionTokens = useCallback(
        (newToken: string, newRefreshToken?: string) => updateSessionTokensRef.current(newToken, newRefreshToken),
        []
    );

    const contextValue = useMemo(
        () => ({
            token,
            refreshToken,
            user,
            isAuthenticated: !!token,
            loading,
            sessionGeneration,
            lastCacheCleanup,
            login: stableLogin,
            logout: stableLogout,
            checkAuth: stableCheckAuth,
            refreshSessionUser: stableRefreshSessionUser,
            updateSessionTokens: stableUpdateSessionTokens,
        }),
        [
            token,
            refreshToken,
            user,
            loading,
            sessionGeneration,
            lastCacheCleanup,
            stableLogin,
            stableLogout,
            stableCheckAuth,
            stableRefreshSessionUser,
            stableUpdateSessionTokens,
        ]
    );

    return (
        <AuthContext.Provider value={contextValue}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used within an AuthProvider");
    return context;
};

export const useAuthOptional = () => {
    return useContext(AuthContext);
};
