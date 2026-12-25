import { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { extractList, extractTotal } from "@/services/api.helpers";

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
 * - 350ms debounced search
 * - AbortController cancellation + monotonic requestId race guard
 * - Non-blocking inline loading/searching flags
 * - Default unfiltered Page-1 AsyncStorage caching only (search queries never touch cache)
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
        debounceMs = 350,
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
    const [filters, setFilters] = useState<F>(initialFilters);
    const [loading, setLoading] = useState<boolean>(enabled);
    const [searching, setSearching] = useState<boolean>(false);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [loadingMore, setLoadingMore] = useState<boolean>(false);
    const [page, setPage] = useState<number>(1);
    const [hasMore, setHasMore] = useState<boolean>(true);
    const [total, setTotal] = useState<number>(0);
    const [error, setError] = useState<string | null>(null);

    const requestIdRef = useRef<number>(0);
    const abortControllerRef = useRef<AbortController | null>(null);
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

            if (mode === "refresh") {
                setRefreshing(true);
            } else if (mode === "append") {
                setLoadingMore(true);
            } else {
                if (isSearch) {
                    setSearching(true);
                } else {
                    setLoading(true);
                }
            }
            setError(null);

            try {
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

                setItems((prev) => {
                    const updated = mode === "append" ? [...prev, ...nextRows] : nextRows;
                    const serverHasMore =
                        totalCount > 0 && totalCount >= updated.length && nextRows.length >= lim
                            ? updated.length < totalCount
                            : nextRows.length >= lim;
                    setHasMore(serverHasMore);
                    return updated;
                });

                // Persist cache ONLY for default unfiltered Page 1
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
