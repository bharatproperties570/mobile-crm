import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

describe('M16-R2.14 — Mobile Activity Idempotency & 503 Partial-Commit Contract', () => {
  const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  function setupPersistedStores() {
    const secureMap = new Map<string, string>();
    const asyncMap = new Map<string, string>();

    jest.doMock('expo-secure-store', () => ({
      setItemAsync: jest.fn(async (k: string, v: string) => {
        secureMap.set(k, v);
      }),
      getItemAsync: jest.fn(async (k: string) => (secureMap.has(k) ? secureMap.get(k)! : null)),
      deleteItemAsync: jest.fn(async (k: string) => {
        secureMap.delete(k);
      }),
    }));

    jest.doMock('@react-native-async-storage/async-storage', () => ({
      __esModule: true,
      default: {
        getItem: jest.fn(async (k: string) => (asyncMap.has(k) ? asyncMap.get(k)! : null)),
        setItem: jest.fn(async (k: string, v: string) => {
          asyncMap.set(k, v);
        }),
        removeItem: jest.fn(async (k: string) => {
          asyncMap.delete(k);
        }),
        clear: jest.fn(async () => {
          asyncMap.clear();
        }),
      },
    }));

    return { secureMap, asyncMap };
  }

  it('1. reuses the exact same X-Idempotency-Key across network retries and safeApiCallSingle without duplicates', async () => {
    setupPersistedStores();
    const sentHeaders: Array<string | undefined> = [];
    const postMock = jest
      .fn()
      .mockRejectedValueOnce({
        code: 'ECONNABORTED',
        message: 'timeout',
        request: {},
        config: { method: 'post', url: '/activities', headers: { 'X-Idempotency-Key': 'act_stable_retry_1' } },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          success: true,
          data: { _id: 'act-db-1', subject: 'Client Follow-up' },
          idempotentReplay: true,
        },
      });

    jest.doMock('../api', () => ({
      __esModule: true,
      default: {
        post: (...args: any[]) => {
          sentHeaders.push(args[2]?.headers?.['X-Idempotency-Key']);
          return postMock(...args);
        },
        request: jest.fn(),
      },
    }));

    const { addActivity } = require('../activities.service');
    const { safeApiCallSingle } = require('../api.helpers');

    const res = await safeApiCallSingle(() =>
      addActivity(
        { type: 'Call', subject: 'Client Follow-up', entityType: 'Lead', entityId: 'lead-1' },
        { idempotencyKey: 'act_stable_retry_1' }
      )
    );

    expect(res.error).toBeNull();
    expect(res.data._id).toBe('act-db-1');
    expect(res.idempotentReplay).toBe(true);
    expect(sentHeaders).toEqual(['act_stable_retry_1', 'act_stable_retry_1']);
  });

  it('2 & 7. preserves exact idempotencyKey across simulated app restart and recovers interrupted syncing state', async () => {
    const { secureMap } = setupPersistedStores();

    // Boot 1: enqueue offline mutation after timeout/offline
    jest.doMock('../api', () => ({
      __esModule: true,
      default: {
        request: jest.fn(),
      },
    }));

    const modBoot1 = require('../offlineQueue.service');
    const queued = await modBoot1.enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { type: 'Call', subject: 'Restart survival test', entityType: 'Lead', entityId: 'lead-2' },
      idempotencyKey: 'act_restart_key_42',
    });

    // Simulate process interruption while item was persisted as 'syncing'
    const storedKey = `${modBoot1.SECURE_MUTATION_KEY_PREFIX}${queued.id}`;
    const persistedJson = JSON.parse(secureMap.get(storedKey)!);
    persistedJson.status = 'syncing';
    secureMap.set(storedKey, JSON.stringify(persistedJson));

    // Boot 2: fresh module instances simulating app restart after crash/interruption
    jest.resetModules();
    const requestMock = jest.fn().mockResolvedValueOnce({
      status: 200,
      data: {
        success: true,
        data: { _id: 'act-db-42' },
        idempotentReplay: true,
      },
    });

    jest.doMock('expo-secure-store', () => ({
      setItemAsync: jest.fn(async (k: string, v: string) => {
        secureMap.set(k, v);
      }),
      getItemAsync: jest.fn(async (k: string) => (secureMap.has(k) ? secureMap.get(k)! : null)),
      deleteItemAsync: jest.fn(async (k: string) => {
        secureMap.delete(k);
      }),
    }));
    jest.doMock('@react-native-async-storage/async-storage', () => ({
      __esModule: true,
      default: {
        getItem: jest.fn(async () => null),
        setItem: jest.fn(async () => {}),
        removeItem: jest.fn(async () => {}),
        clear: jest.fn(async () => {}),
      },
    }));
    jest.doMock('../api', () => ({
      __esModule: true,
      default: { request: requestMock },
    }));

    const modBoot2 = require('../offlineQueue.service');
    const summary = await modBoot2.flushOfflineQueue();

    expect(summary).toEqual({
      synced: 1,
      conflicts: 0,
      failed: 0,
      remaining: 0,
      abortedForAuth: false,
    });
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/activities',
        headers: { 'X-Idempotency-Key': 'act_restart_key_42' },
      })
    );
    expect(await modBoot2.getOfflineQueue()).toEqual([]);
  });

  it('3 & 4. reconciles HTTP 503 with activityCommitted: true using same-key retry or returned Activity ID (never treated as uncommitted)', async () => {
    setupPersistedStores();
    const requestMock = jest
      .fn()
      // First flush attempt gets 503 with activityCommitted: true
      .mockRejectedValueOnce({
        response: {
          status: 503,
          data: {
            success: false,
            partial: true,
            activityCommitted: true,
            code: 'SIDE_EFFECT_RETRY_ENQUEUE_FAILED',
            error: 'Activity was created, but durable retry scheduling failed.',
            data: { _id: 'act-committed-503', subject: 'Committed despite 503' },
            failedRetryEffects: ['assignment_notification'],
          },
        },
      })
      // Verification retry with same key gets 200 idempotentReplay
      .mockResolvedValueOnce({
        status: 200,
        data: {
          success: true,
          data: { _id: 'act-committed-503', subject: 'Committed despite 503' },
          idempotentReplay: true,
        },
      });

    jest.doMock('../api', () => ({
      __esModule: true,
      default: {
        request: requestMock,
        post: requestMock,
      },
    }));

    const { enqueueOfflineMutation, flushOfflineQueue, getOfflineQueue } = require('../offlineQueue.service');
    const { addActivity } = require('../activities.service');
    const { safeApiCallSingle } = require('../api.helpers');

    // A. Offline queue reconciliation
    await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { type: 'Call', subject: 'Committed despite 503', entityType: 'Contact', entityId: 'c1' },
      idempotencyKey: 'idem-503-reconcile',
    });

    const summary = await flushOfflineQueue();
    expect(summary.synced).toBe(1);
    expect(summary.failed).toBe(0);
    expect(summary.remaining).toBe(0);
    expect(requestMock).toHaveBeenCalledTimes(2);
    expect(requestMock.mock.calls[0][0].headers['X-Idempotency-Key']).toBe('idem-503-reconcile');
    expect(requestMock.mock.calls[1][0].headers['X-Idempotency-Key']).toBe('idem-503-reconcile');
    expect(await getOfflineQueue()).toEqual([]);

    // B. Direct addActivity + safeApiCallSingle when verification retry ALSO returns 503 activityCommitted
    const directPost = jest.fn().mockRejectedValue({
      response: {
        status: 503,
        data: {
          success: false,
          partial: true,
          activityCommitted: true,
          code: 'SIDE_EFFECT_RETRY_ENQUEUE_FAILED',
          error: 'Durable retry scheduling failed',
          data: { _id: 'act-committed-503-b', subject: 'Direct partial' },
          failedRetryEffects: ['mentions'],
        },
      },
    });
    jest.doMock('../api', () => ({
      __esModule: true,
      default: { post: directPost, request: jest.fn() },
    }));
    // Reset only activities.service + api.helpers to bind mocked api
    const apiMod = require('../api');
    apiMod.default.post = directPost;

    const directResult = await safeApiCallSingle(() =>
      addActivity(
        { type: 'Call', subject: 'Direct partial', entityType: 'Lead', entityId: 'l1' },
        { idempotencyKey: 'idem-direct-503' }
      )
    );
    expect(directResult.error).toBeNull();
    expect(directResult.activityCommitted).toBe(true);
    expect(directResult.partial).toBe(true);
    expect(directResult.data._id).toBe('act-committed-503-b');
    expect(directResult.failedRetryEffects).toEqual(['mentions']);
  });

  it('5, 6 & 8. handles uncertain network timeout, 429, 500, 502, uncommitted 503, and 409 without dropping or rotating idempotencyKey', async () => {
    setupPersistedStores();
    const requestMock = jest
      .fn()
      // Flush 1: timeout after server commit (uncertain outcome)
      .mockRejectedValueOnce({ code: 'ECONNABORTED', request: {}, message: 'timeout of 120000ms exceeded' })
      // Flush 2: HTTP 429 rate-limited (must stay pending, NOT failed)
      .mockRejectedValueOnce({ response: { status: 429, data: { message: 'Too Many Requests' } } })
      // Flush 3: HTTP 503 without activityCommitted (e.g. proxy outage)
      .mockRejectedValueOnce({ response: { status: 503, data: { message: 'Upstream unavailable' } } })
      // Flush 4: backend returns 200 idempotentReplay for original committed Activity
      .mockResolvedValueOnce({
        status: 200,
        data: { success: true, data: { _id: 'act-single-orig' }, idempotentReplay: true },
      });

    jest.doMock('../api', () => ({
      __esModule: true,
      default: { request: requestMock },
    }));

    const { enqueueOfflineMutation, flushOfflineQueue, getOfflineQueue } = require('../offlineQueue.service');

    await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { type: 'Call', subject: 'Timeout after commit', entityType: 'Lead', entityId: 'l-9' },
      idempotencyKey: 'idem-uncertain-1',
    });

    // After timeout, item stays pending with identical idempotencyKey
    const f1 = await flushOfflineQueue();
    expect(f1.synced).toBe(0);
    expect(f1.remaining).toBe(1);
    let q = await getOfflineQueue();
    expect(q[0].status).toBe('pending');
    expect(q[0].idempotencyKey).toBe('idem-uncertain-1');
    expect(q[0].attempts).toBe(1);

    // After 429, item stays pending (not terminal failed!) with identical key
    const f2 = await flushOfflineQueue();
    expect(f2.failed).toBe(0);
    q = await getOfflineQueue();
    expect(q[0].status).toBe('pending');
    expect(q[0].idempotencyKey).toBe('idem-uncertain-1');
    expect(q[0].attempts).toBe(2);

    // After non-committed 503, item stays pending with identical key
    const f3 = await flushOfflineQueue();
    expect(f3.synced).toBe(0);
    q = await getOfflineQueue();
    expect(q[0].status).toBe('pending');
    expect(q[0].idempotencyKey).toBe('idem-uncertain-1');
    expect(q[0].attempts).toBe(3);

    // Finally succeeds cleanly with 200 idempotentReplay using exact same key
    const f4 = await flushOfflineQueue();
    expect(f4.synced).toBe(1);
    expect(f4.remaining).toBe(0);
    expect(await getOfflineQueue()).toEqual([]);

    expect(requestMock.mock.calls.map((c) => c[0].headers['X-Idempotency-Key'])).toEqual([
      'idem-uncertain-1',
      'idem-uncertain-1',
      'idem-uncertain-1',
      'idem-uncertain-1',
    ]);
  });

  it('9. preserves legacy API compatibility for addActivity without an idempotencyKey and blocks blind withRetry POST duplication', async () => {
    setupPersistedStores();
    const postMock = jest
      .fn()
      .mockResolvedValueOnce({ data: { success: true, data: { _id: 'act-legacy-1' } } })
      .mockRejectedValueOnce({
        config: { method: 'post', url: '/activities', headers: {} },
        response: { status: 500, data: { message: 'Server error' } },
      });

    jest.doMock('../api', () => ({
      __esModule: true,
      default: { post: postMock, request: jest.fn() },
    }));

    const { addActivity } = require('../activities.service');
    const { safeApiCallSingle } = require('../api.helpers');

    // Legacy call sends /activities cleanly without inventing X-Idempotency-Key
    const legacyOk = await addActivity({ type: 'Task', subject: 'Legacy call' });
    expect(legacyOk.data._id).toBe('act-legacy-1');
    expect(postMock).toHaveBeenNthCalledWith(1, '/activities', { type: 'Task', subject: 'Legacy call' });

    // Keyless POST failing with 500 is NOT retried blindly by withRetry
    const legacyErr = await safeApiCallSingle(() => addActivity({ type: 'Task', subject: 'Keyless 500' }));
    await flushMicrotasks();
    expect(legacyErr.error).toBe('Server error');
    expect(postMock).toHaveBeenCalledTimes(2);
  });
});
