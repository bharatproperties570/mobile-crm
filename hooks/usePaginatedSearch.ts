import { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { extractList, extractTotal } from "@/services/api.helpers";

interface SwrCacheEntry<T> {
    items: T[];
    total: number;
    hasMore: boolean;
    response: any;
    cachedAt: number;
}

type SwrMutationEvent =
    | { prefix: string; type: "patch"; id: string; patch: Record<string, any> }
    | { prefix: string; type: "remove"; id: string };

const MAX_SWR_CACHE_ENTRIES = 60;
const SWR_TTL_MS = 180_000; // 3 minutes session SWR window
const swrMemoryCache = new Map<string, SwrCacheEntry<any>>();
const swrMutationListeners = new Set<(event: SwrMutationEvent) => void>();
const fetcherScopeIds = new WeakMap<Function, number>();
let nextFetcherScopeId = 1;

function emitSwrMutation(event: SwrMutationEvent) {
    swrMutationListeners.forEach((listener) => {
        try {
            listener(event);
        } catch {
            // Listener failures never propagate
        }
    });
}

function patchObjectPreservingPopulated(existing: any, patch: Record<string, any>) {
    if (!existing || typeof existing !== "object") return existing;
    const merged = { ...existing };
    for (const [k, v] of Object.entries(patch)) {
        const cur = merged[k];
        if (
            cur &&
            typeof cur === "object" &&
            !Array.isArray(cur) &&
            typeof v === "string" &&
            /^[a-f0-9]{24}$/i.test(v) &&
            ("_id" in cur || "lookup_value" in cur)
        ) {
            merged[k] = { ...cur, _id: v };
        } else {
            merged[k] = v;
        }
    }
    return merged;
}

/**
 * Optimistically patch a record across all cached SWR pages matching `cacheKeyPrefix`
 * and active mounted `usePaginatedSearch` instances, returning a clean rollback handle.
 */
export function applyOptimisticSwrPatch(
    cacheKeyPrefix: string,
    itemId: string | undefined | null,
    patch: Record<string, any>
): () => void {
    const cleanId = String(itemId || "").trim();
    if (!cacheKeyPrefix || !cleanId || !patch || typeof patch !== "object") return () => {};

    const snapshots = new Map<string, SwrCacheEntry<any>>();
    const prefixToken = `${cacheKeyPrefix}::`;

    for (const [key, entry] of swrMemoryCache.entries()) {
        if (!key.startsWith(prefixToken)) continue;
        snapshots.set(key, entry);
        swrMemoryCache.set(key, {
            ...entry,
            items: entry.items.map((item) =>
                String(item?._id || item?.id) === cleanId
                    ? patchObjectPreservingPopulated(item, patch)
                    : item
            ),
        });
    }

    emitSwrMutation({ prefix: cacheKeyPrefix, type: "patch", id: cleanId, patch });

    return () => {
        for (const [key, entry] of snapshots.entries()) {
            swrMemoryCache.set(key, entry);
        }
    };
}

/**
 * Optimistically remove a record from all cached SWR pages matching `cacheKeyPrefix`
 * and active mounted `usePaginatedSearch` instances, returning a clean rollback handle.
 */
export function applyOptimisticSwrRemove(
    cacheKeyPrefix: string,
    itemId: string | undefined | null
): () => void {
    const cleanId = String(itemId || "").trim();
    if (!cacheKeyPrefix || !cleanId) return () => {};

    const snapshots = new Map<string, SwrCacheEntry<any>>();
    const prefixToken = `${cacheKeyPrefix}::`;

    for (const [key, entry] of swrMemoryCache.entries()) {
        if (!key.startsWith(prefixToken)) continue;
        snapshots.set(key, entry);
        const filtered = entry.items.filter((item) => String(item?._id || item?.id) !== cleanId);
        const removedDelta = entry.items.length - filtered.length;
        swrMemoryCache.set(key, {
            ...entry,
            items: filtered,
            total: Math.max(0, (entry.total || 0) - removedDelta),
        });
    }

    emitSwrMutation({ prefix: cacheKeyPrefix, type: "remove", id: cleanId });

    return () => {
        for (const [key, entry] of snapshots.entries()) {
            swrMemoryCache.set(key, entry);
        }
    };
}

function getFetcherScope(cacheKey: string | undefined, fetcher: Function): string {
    if (cacheKey) return cacheKey;
    let id = fetcherScopeIds.get(fetcher);
    if (!id) {
        id = nextFetcherScopeId++;
        fetcherScopeIds.set(fetcher, id);
    }
    return `fn#${id}`;
}

function stableSerializeParams(params: Record<string, any>): string {
    const keys = Object.keys(params || {})
        .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
        .sort();
    const sorted: Record<string, any> = {};
    for (const k of keys) {
        sorted[k] = params[k];
    }
    return JSON.stringify(sorted);
}

function setSwrEntry<T>(key: string, entry: SwrCacheEntry<T>): void {
    if (swrMemoryCache.has(key)) {
        swrMemoryCache.delete(key);
    }
    swrMemoryCache.set(key, entry);
    if (swrMemoryCache.size > MAX_SWR_CACHE_ENTRIES) {
        const oldestKey = swrMemoryCache.keys().next().value;
        if (oldestKey !== undefined) {
            swrMemoryCache.delete(oldestKey);
        }
    }
}

/** Clears session in-memory SWR cache (mandatory on logout / account switch). */
export function clearPaginatedSearchMemoryCache(cacheKeyPrefix?: string): void {
    if (!cacheKeyPrefix) {
        swrMemoryCache.clear();
        return;
    }
    for (const key of Array.from(swrMemoryCache.keys())) {
        if (key.startsWith(cacheKeyPrefix)) {
            swrMemoryCache.delete(key);
        }
    }
}

export interface UsePaginatedSearchOptions<T, F = Record<string, any>> {
    fetcher: (
        params: Record<string, any>,
        options: { signal?: AbortSignal }
    ) => Promise<any>;
    initialFilters?: F;
    limit?: number;
    debounceMs?: number;
    cacheKey?: string;
    enabled?: boolean;
    isDefaultFilterFn?: (filters: F) => boolean;
    buildParams?: (ctx: {
        search: string;
        filters: F;
        page: number;
        limit: number;
    }) => Record<string, any>;
    extractItems?: (res: any) => T[];
    extractTotalCount?: (res: any) => number;
    onResponse?: (res: any, meta: { page: number; isSearch: boolean }) => void;
    onError?: (err: any) => void;
}

export interface UsePaginatedSearchResult<T, F> {
    items: T[];
    setItems: React.Dispatch<React.SetStateAction<T[]>>;
    search: string;
    setSearch: (value: string) => void;
    debouncedSearch: string;
    filters: F;
    setFilters: React.Dispatch<React.SetStateAction<F>>;
    loading: boolean;
    searching: boolean;
    filtering: boolean;
    revalidating: boolean;
    refreshing: boolean;
    loadingMore: boolean;
    page: number;
    hasMore: boolean;
    total: number;
    error: string | null;
    loadMore: () => void;
    refresh: () => void;
    reload: (overridePage?: number) => void;
}

function isAbortError(err: any): boolean {
    if (!err) return false;
    const name = String(err.name || "");
    const code = String(err.code || "");
    const msg = String(err.message || "").toLowerCase();
    return (
        name === "AbortError" ||
        name === "CanceledError" ||
        code === "ERR_CANCELED" ||
        msg === "canceled" ||
        msg === "aborted"
    );
}

function defaultIsEmptyFilters(filters: any): boolean {
    if (!filters || typeof filters !== "object") return true;
    return Object.values(filters).every((val) => {
        if (val === undefined || val === null || val === "" || val === "all" || val === "All") {
            return true;
        }
        if (Array.isArray(val)) return val.length === 0;
        if (typeof val === "object") return Object.keys(val).length === 0;
        return false;
    });
}

function fallbackExtractList(res: any): any[] {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.records)) return res.records;
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.data?.records)) return res.data.records;
    if (Array.isArray(res.data?.data)) return res.data.data;
    return [];
}

function fallbackExtractTotal(res: any): number {
    if (!res) return 0;
    if (typeof res.totalCount === "number") return res.totalCount;
    if (typeof res.total === "number") return res.total;
    if (typeof res.data?.totalCount === "number") return res.data.totalCount;
    if (typeof res.data?.total === "number") return res.data.total;
    return fallbackExtractList(res).length;
}

/**
 * Shared server-driven paginated search hook:
 * - 200ms debounced search (instant 0ms on filter updates)
 * - Session-scoped LRU SWR cache for instant repeat filter/search restores
 * - AbortController cancellation + monotonic requestId race guard
 * - Non-blocking inline loading/searching/filtering/revalidating flags
 * - Default unfiltered Page-1 AsyncStorage caching only (search queries never touch AsyncStorage cache)
 */
export function usePaginatedSearch<T = any, F = Record<string, any>>(
    options: UsePaginatedSearchOptions<T, F>
): UsePaginatedSearchResult<T, F> {
    const safeExtractList = typeof extractList === "function" ? extractList : fallbackExtractList;
    const safeExtractTotal = typeof extractTotal === "function" ? extractTotal : fallbackExtractTotal;
    const {
        fetcher,
        initialFilters = ({} as F),
        limit = 20,
        debounceMs = 200,
        cacheKey,
        enabled = true,
        isDefaultFilterFn = defaultIsEmptyFilters,
        buildParams,
        extractItems = safeExtractList as (res: any) => T[],
        extractTotalCount = safeExtractTotal,
        onResponse,
        onError,
    } = options;

    const [items, setItems] = useState<T[]>([]);
    const [search, setSearchState] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [filters, setFiltersState] = useState<F>(initialFilters);
    const [loading, setLoading] = useState<boolean>(enabled);
    const [searching, setSearching] = useState<boolean>(false);
    const [filtering, setFiltering] = useState<boolean>(false);
    const [revalidating, setRevalidating] = useState<boolean>(false);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [loadingMore, setLoadingMore] = useState<boolean>(false);
    const [page, setPage] = useState<number>(1);
    const [hasMore, setHasMore] = useState<boolean>(true);
    const [total, setTotal] = useState<number>(0);
    const [error, setError] = useState<string | null>(null);

    const requestIdRef = useRef<number>(0);
    const abortControllerRef = useRef<AbortController | null>(null);
    const itemsRef = useRef<T[]>([]);
    itemsRef.current = items;
    const cacheHydratedRef = useRef<boolean>(false);
    const latestRef = useRef({
        fetcher,
        buildParams,
        extractItems,
        extractTotalCount,
        isDefaultFilterFn,
        onResponse,
        onError,
        limit,
        cacheKey,
    });
    latestRef.current = {
        fetcher,
        buildParams,
        extractItems,
        extractTotalCount,
        isDefaultFilterFn,
        onResponse,
        onError,
        limit,
        cacheKey,
    };

    // Hydrate cache ONLY for unfiltered default Page 1
    useEffect(() => {
        if (!cacheKey || cacheHydratedRef.current) return;
        cacheHydratedRef.current = true;
        let cancelled = false;
        AsyncStorage.getItem(cacheKey)
            .then((raw) => {
                if (cancelled || !raw) return;
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    setItems((prev) => (prev.length === 0 ? parsed : prev));
                    setLoading(false);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [cacheKey]);

    // Debounce search text cleanly & immediately show inline searching state + reset page to 1
    const setSearch = useCallback((value: string) => {
        setSearchState(value);
        setPage(1);
        setHasMore(true);
        if (value.trim().length > 0) {
            setSearching(true);
        } else {
            setSearching(false);
        }
    }, []);

    const setFilters = useCallback<React.Dispatch<React.SetStateAction<F>>>((updater) => {
        setPage(1);
        setHasMore(true);
        setFiltersState(updater);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
        }, debounceMs);
        return () => clearTimeout(timer);
    }, [search, debounceMs]);

    const executeFetch = useCallback(
        async (
            targetPage: number,
            mode: "initial" | "append" | "refresh"
        ) => {
            if (!enabled) return;

            // Cancel any prior in-flight HTTP request
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
            const controller =
                typeof AbortController !== "undefined" ? new AbortController() : null;
            abortControllerRef.current = controller;

            const currentRequestId = ++requestIdRef.current;
            const trimmedSearch = debouncedSearch.trim();
            const isSearch = trimmedSearch.length > 0;
            const isDefaultUnfilteredPageOne =
                targetPage === 1 &&
                !isSearch &&
                latestRef.current.isDefaultFilterFn(filters);

            const lim = latestRef.current.limit;
            const params = latestRef.current.buildParams
                ? latestRef.current.buildParams({
                      search: trimmedSearch,
                      filters,
                      page: targetPage,
                      limit: lim,
                  })
                : {
                      page: String(targetPage),
                      limit: String(lim),
                      ...(isSearch ? { search: trimmedSearch } : {}),
                      ...(filters as any),
                  };

            const scope = getFetcherScope(latestRef.current.cacheKey, latestRef.current.fetcher);
            const swrKey = targetPage === 1 ? `${scope}::${stableSerializeParams(params)}` : "";
            const cachedSwr =
                targetPage === 1 && mode === "initial" && swrKey ? swrMemoryCache.get(swrKey) : undefined;
            const hasFreshSwr =
                Boolean(cachedSwr && Date.now() - cachedSwr.cachedAt <= SWR_TTL_MS);

            if (hasFreshSwr && cachedSwr) {
                // 0ms instant SWR restore, followed by silent background revalidation
                setItems(cachedSwr.items);
                setTotal(cachedSwr.total);
                setHasMore(cachedSwr.hasMore);
                setPage(1);
                setLoading(false);
                setFiltering(false);
                setSearching(false);
                setRevalidating(true);
                latestRef.current.onResponse?.(cachedSwr.response, {
                    page: 1,
                    isSearch,
                });
            } else if (mode === "refresh") {
                setRefreshing(true);
            } else if (mode === "append") {
                setLoadingMore(true);
            } else {
                if (isSearch) {
                    setSearching(true);
                    setFiltering(false);
                } else if (!isDefaultUnfilteredPageOne) {
                    setFiltering(true);
                    setLoading(true);
                } else {
                    setFiltering(false);
                    setLoading(true);
                }
            }
            setError(null);

            try {
                const res = await latestRef.current.fetcher(params, {
                    signal: controller?.signal,
                });

                // Monotonic guard: ignore stale out-of-order responses
                if (currentRequestId !== requestIdRef.current) return;

                const nextRows = latestRef.current.extractItems(res) || [];
                const totalCount = latestRef.current.extractTotalCount(res) || 0;

                latestRef.current.onResponse?.(res, {
                    page: targetPage,
                    isSearch,
                });

                setPage(targetPage);
                setTotal(totalCount);

                const updated = mode === "append" ? [...itemsRef.current, ...nextRows] : nextRows;
                const computedHasMore =
                    totalCount > 0 && totalCount >= updated.length && nextRows.length >= lim
                        ? updated.length < totalCount
                        : nextRows.length >= lim;

                itemsRef.current = updated;
                setItems(updated);
                setHasMore(computedHasMore);

                if (targetPage === 1 && swrKey) {
                    setSwrEntry(swrKey, {
                        items: nextRows,
                        total: totalCount,
                        hasMore: computedHasMore,
                        response: res,
                        cachedAt: Date.now(),
                    });
                }

                // Persist AsyncStorage cache ONLY for default unfiltered Page 1
                const key = latestRef.current.cacheKey;
                if (key && isDefaultUnfilteredPageOne && Array.isArray(nextRows)) {
                    AsyncStorage.setItem(key, JSON.stringify(nextRows.slice(0, 50))).catch(() => {});
                }
            } catch (err: any) {
                if (isAbortError(err) || currentRequestId !== requestIdRef.current) {
                    return;
                }
                const message = err?.response?.data?.message || err?.message || "Failed to load data";
                setError(message);
                latestRef.current.onError?.(err);
            } finally {
                if (currentRequestId === requestIdRef.current) {
                    setLoading(false);
                    setSearching(false);
                    setFiltering(false);
                    setRevalidating(false);
                    setRefreshing(false);
                    setLoadingMore(false);
                }
            }
        },
        [debouncedSearch, enabled, filters]
    );

    // Fetch Page 1 whenever debouncedSearch, filters, or enabled changes
    useEffect(() => {
        if (!enabled) return;
        executeFetch(1, "initial");
    }, [enabled, debouncedSearch, filters, executeFetch]);

    // Subscribe to cross-screen optimistic SWR updates matching this hook's cacheKey
    useEffect(() => {
        if (!cacheKey) return;
        const onMutation = (event: SwrMutationEvent) => {
            if (event.prefix !== cacheKey) return;
            if (event.type === "patch" && event.patch) {
                setItems((prev) =>
                    prev.map((item: any) =>
                        String(item?._id || item?.id) === event.id
                            ? patchObjectPreservingPopulated(item, event.patch)
                            : item
                    )
                );
            } else if (event.type === "remove") {
                setItems((prev) =>
                    prev.filter((item: any) => String(item?._id || item?.id) !== event.id)
                );
                setTotal((prev) => Math.max(0, prev - 1));
            }
        };
        swrMutationListeners.add(onMutation);
        return () => {
            swrMutationListeners.delete(onMutation);
        };
    }, [cacheKey]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        };
    }, []);

    const loadMore = useCallback(() => {
        if (!hasMore || loadingMore || loading || refreshing || searching) return;
        executeFetch(page + 1, "append");
    }, [executeFetch, hasMore, loading, loadingMore, page, refreshing, searching]);

    const refresh = useCallback(() => {
        executeFetch(1, "refresh");
    }, [executeFetch]);

    const reload = useCallback(
        (overridePage = 1) => {
            executeFetch(overridePage, overridePage > 1 ? "append" : "initial");
        },
        [executeFetch]
    );

    return {
        items,
        setItems,
        search,
        setSearch,
        debouncedSearch,
        filters,
        setFilters,
        loading,
        searching,
        filtering,
        revalidating,
        refreshing,
        loadingMore,
        page,
        hasMore,
        total,
        error,
        loadMore,
        refresh,
        reload,
    };
}
