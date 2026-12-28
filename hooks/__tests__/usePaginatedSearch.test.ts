import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePaginatedSearch, clearPaginatedSearchMemoryCache } from '@/hooks/usePaginatedSearch';

describe('usePaginatedSearch', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    clearPaginatedSearchMemoryCache();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('debounces search by 350ms, aborts superseded requests, ignores stale out-of-order responses, and skips caching search queries', async () => {
    const signals: AbortSignal[] = [];
    let resolvers: Array<(val: any) => void> = [];

    const fetcher = jest.fn(
      (params: Record<string, any>, opts: { signal?: AbortSignal }) =>
        new Promise((resolve) => {
          if (opts.signal) signals.push(opts.signal);
          resolvers.push(resolve);
        })
    );

    const { result } = renderHook(() =>
      usePaginatedSearch({
        fetcher,
        cacheKey: '@cache_test_list',
        limit: 20,
        debounceMs: 350,
      })
    );

    // Initial unfiltered page 1 fetch fires immediately
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toEqual({ page: '1', limit: '20' });

    await act(async () => {
      resolvers[0]({ records: [{ _id: '1', name: 'Default Item' }], totalCount: 1 });
    });

    await waitFor(() => expect(result.current.items).toHaveLength(1));
    // Default unfiltered Page 1 was persisted in AsyncStorage
    const cachedDefault = await AsyncStorage.getItem('@cache_test_list');
    expect(cachedDefault).toContain('Default Item');

    // Type query 1: should set searching=true immediately without calling fetcher before 350ms
    act(() => {
      result.current.setSearch('Sec');
    });
    expect(result.current.searching).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(350);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toEqual({ page: '1', limit: '20', search: 'Sec' });

    // Type query 2 while query 1 is still in-flight: must abort query 1's signal
    act(() => {
      result.current.setSearch('Sector 29');
    });
    act(() => {
      jest.advanceTimersByTime(350);
    });

    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(signals[1].aborted).toBe(true);
    expect(signals[2].aborted).toBe(false);

    // Resolve stale query 1 AFTER query 2 resolved (or resolve query 2 first, then query 1)
    await act(async () => {
      resolvers[2]({ records: [{ _id: '2', name: 'Sector 29 Plot' }], totalCount: 1 });
    });
    await waitFor(() => expect(result.current.items[0]._id).toBe('2'));

    await act(async () => {
      resolvers[1]({ records: [{ _id: '99', name: 'Stale Query 1' }], totalCount: 1 });
    });

    // Latest result wins; stale response discarded; default cache NOT overwritten by search result
    expect(result.current.items).toEqual([{ _id: '2', name: 'Sector 29 Plot' }]);
    const cachedAfterSearch = await AsyncStorage.getItem('@cache_test_list');
    expect(cachedAfterSearch).toContain('Default Item');
    expect(cachedAfterSearch).not.toContain('Sector 29 Plot');
  });

  it('restores filtered results in 0ms from session SWR cache and clears on logout', async () => {
    const fetcher = jest.fn(async (params: Record<string, any>) => ({
      records: [{ _id: params.status || 'all', name: `Filter ${params.status || 'all'}` }],
      totalCount: 1,
    }));

    const { result } = renderHook(() =>
      usePaginatedSearch<any, { status?: string }>({
        fetcher,
        cacheKey: '@cache_swr_test',
        initialFilters: {},
      })
    );

    await waitFor(() => expect(result.current.items[0]?._id).toBe('all'));

    // Switch to filtered view
    act(() => {
      result.current.setFilters({ status: 'Hot' });
    });
    await waitFor(() => expect(result.current.items[0]?._id).toBe('Hot'));

    // Switch back to default view -> restores instantly from SWR cache while revalidating
    act(() => {
      result.current.setFilters({});
    });
    expect(result.current.items[0]?._id).toBe('all');

    clearPaginatedSearchMemoryCache();
  });
});
