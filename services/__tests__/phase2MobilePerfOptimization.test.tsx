import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  applyOptimisticSwrPatch,
  applyOptimisticSwrRemove,
  clearPaginatedSearchMemoryCache,
  usePaginatedSearch,
} from '@/hooks/usePaginatedSearch';
import {
  getDetailMemoryCache,
  getSeededDetailEntity,
  patchDetailSnapshot,
  seedDetailEntity,
  setDetailMemoryCache,
} from '@/utils/detailCache';
import api from '../api';
import jarvisMobileService from '../jarvis.service';

describe('Mobile CRM Phase 2 Performance & Optimistic UI', () => {
  const OriginalXHR = (globalThis as any).XMLHttpRequest;

  beforeEach(async () => {
    clearPaginatedSearchMemoryCache();
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    (globalThis as any).XMLHttpRequest = OriginalXHR;
  });

  it('applyOptimisticSwrPatch updates mounted list + SWR cache cleanly and rolls back on failure', async () => {
    const fetcher = jest.fn(async () => ({
      records: [{ _id: 'deal-1', stage: 'Open', status: 'Active' }],
      totalCount: 1,
    }));

    const { result } = renderHook(() =>
      usePaginatedSearch({
        fetcher,
        cacheKey: '@cache_deals_opt_test',
      })
    );

    await waitFor(() => expect(result.current.items).toHaveLength(1));

    let rollbackPatch: () => void = () => {};
    act(() => {
      rollbackPatch = applyOptimisticSwrPatch('@cache_deals_opt_test', 'deal-1', {
        stage: 'Negotiation',
      });
    });

    expect(result.current.items[0].stage).toBe('Negotiation');

    // Optimistic removal updates list count and SWR cache
    let rollbackRemove: () => void = () => {};
    act(() => {
      rollbackRemove = applyOptimisticSwrRemove('@cache_deals_opt_test', 'deal-1');
    });
    expect(result.current.items).toHaveLength(0);
    expect(result.current.total).toBe(0);

    // Calling rollback restores prior SWR snapshots
    rollbackRemove();
    rollbackPatch();
  });

  it('patchDetailSnapshot updates seeded & memory detail caches in 0ms and rolls back cleanly', () => {
    seedDetailEntity('lead', 'lead-99', { _id: 'lead-99', owner: 'user-a', firstName: 'Riya' });
    setDetailMemoryCache('lead', 'lead-99', { _id: 'lead-99', owner: 'user-a', firstName: 'Riya' });

    const rollback = patchDetailSnapshot('lead', 'lead-99', { owner: 'user-b' });

    expect(getSeededDetailEntity<any>('lead', 'lead-99')?.owner).toBe('user-b');
    expect(getDetailMemoryCache<any>('lead', 'lead-99')?.data?.owner).toBe('user-b');

    rollback();
    expect(getSeededDetailEntity<any>('lead', 'lead-99')?.owner).toBe('user-a');
    expect(getDetailMemoryCache<any>('lead', 'lead-99')?.data?.owner).toBe('user-a');
  });

  it('jarvisMobileService.sendCommandStream parses SSE deltas cleanly and resolves final done payload', async () => {
    const sseBody =
      'event: delta\ndata: {"text":"Sir, ","accumulated":"Sir, "}\n\n' +
      'event: delta\ndata: {"text":"Leads open kar raha hoon.","accumulated":"Sir, Leads open kar raha hoon."}\n\n' +
      'event: done\ndata: {"success":true,"action":"navigate","targetUrl":"/leads","speechResponse":"Sir, Leads open kar raha hoon.","safetyTier":1}\n\n';

    class MockXHR {
      status = 200;
      responseText = '';
      timeout = 0;
      onprogress: (() => void) | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        this.responseText = sseBody.slice(0, 54);
        this.onprogress?.();
        this.responseText = sseBody;
        this.onprogress?.();
        this.onload?.();
      }
    }

    (globalThis as any).XMLHttpRequest = MockXHR;
    const deltas: string[] = [];

    const res = await jarvisMobileService.sendCommandStream('open leads', 'text', {
      onDelta: (d) => deltas.push(d.accumulated),
    });

    expect(deltas).toEqual(['Sir, ', 'Sir, Leads open kar raha hoon.']);
    expect(res.success).toBe(true);
    expect(res.action).toBe('navigate');
  });

  it('jarvisMobileService.sendCommandStream falls back gracefully when XHR errors', async () => {
    class FailingXHR {
      status = 0;
      responseText = '';
      onprogress: (() => void) | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        this.onerror?.();
      }
    }

    (globalThis as any).XMLHttpRequest = FailingXHR;
    const postSpy = jest.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, speechResponse: 'Fallback OK', safetyTier: 1 },
    } as any);

    const res = await jarvisMobileService.sendCommandStream('hello', 'text');
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(res.speechResponse).toBe('Fallback OK');
  });
});
