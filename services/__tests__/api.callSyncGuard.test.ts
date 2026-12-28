import type * as SecureStoreType from 'expo-secure-store';

function makeUnsignedJwt(userId: string, version = 'v1'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ id: userId, jti: version })).toString('base64url');
  return `${header}.${payload}.sig`;
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('M16-R2.19.1 / M16-R2.19.2 — API Request & Refresh Interceptor Session Guard', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let originalDev: any;
  let SecureStore: typeof SecureStoreType;

  beforeEach(async () => {
    originalEnv = process.env;
    originalDev = (global as any).__DEV__;
    (global as any).__DEV__ = false;
    process.env = {
      ...originalEnv,
      EXPO_PUBLIC_API_BASE_URL: 'https://api.bharatproperties.co/api',
    };
    jest.resetModules();
    jest.clearAllMocks();
    SecureStore = require('expo-secure-store');
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('refreshToken');
  });

  afterEach(() => {
    process.env = originalEnv;
    (global as any).__DEV__ = originalDev;
  });

  it('rejects pinned session request before dispatch if authToken belongs to another account or is cleared', async () => {
    const api = require('../api').default;
    const adapter = jest.fn(async (cfg: any) => ({
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: cfg,
    }));
    api.defaults.adapter = adapter;

    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-b'));
    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a' } as any
      )
    ).rejects.toThrow(/Session identity changed/);
    expect(adapter).not.toHaveBeenCalled();

    await SecureStore.deleteItemAsync('authToken');
    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a' } as any
      )
    ).rejects.toThrow(/Session cleared/);
    expect(adapter).not.toHaveBeenCalled();

    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-a'));
    const controller = new AbortController();
    controller.abort();
    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a', signal: controller.signal } as any
      )
    ).rejects.toThrow();
    expect(adapter).not.toHaveBeenCalled();
  });

  it('validates refreshed JWT against pinned session BEFORE persisting credentials or settling subscribers', async () => {
    const axiosMod = require('axios');
    const axios = axiosMod?.default || axiosMod;
    const api = require('../api').default;
    const { set401Callback, __resetAuthRefreshStateForTests } = require('../api');
    __resetAuthRefreshStateForTests();

    const on401 = jest.fn();
    set401Callback(on401);

    const tokenAv1 = makeUnsignedJwt('user-a', 'v1');
    const refreshA1 = 'refresh-a-1';
    const tokenBEvil = makeUnsignedJwt('user-b', 'evil');
    const refreshBEvil = 'refresh-b-evil';

    await SecureStore.setItemAsync('authToken', tokenAv1);
    await SecureStore.setItemAsync('refreshToken', refreshA1);

    const adapterCalls: any[] = [];
    api.defaults.adapter = jest.fn(async (cfg: any) => {
      adapterCalls.push({
        url: cfg.url,
        auth: cfg.headers?.Authorization || cfg.headers?.get?.('Authorization'),
      });
      const err: any = new Error('Unauthorized');
      err.response = { status: 401, data: {} };
      err.config = cfg;
      throw err;
    });

    const refreshDeferred = createDeferred<any>();
    const postSpy = jest.spyOn(axios, 'post').mockReturnValueOnce(refreshDeferred.promise);
    const setItemSpy = jest.spyOn(SecureStore, 'setItemAsync');
    const deleteItemSpy = jest.spyOn(SecureStore, 'deleteItemAsync');
    setItemSpy.mockClear();
    deleteItemSpy.mockClear();

    // Launch two concurrent pinned requests for Account A that both hit 401
    let req1Settled = 0;
    let req2Settled = 0;
    const p1 = api
      .post('/activities/mobile-sync', { calls: [], messages: [] }, { _expectedSessionUserId: 'user-a' } as any)
      .then(
        () => {
          req1Settled += 1;
          return { ok: true };
        },
        (err: any) => {
          req1Settled += 1;
          return { ok: false, message: err?.message, code: err?.code };
        }
      );

    // Wait briefly so p1 enters in-flight refresh before p2 coalesces
    await new Promise((r) => setTimeout(r, 15));

    const p2 = api
      .post('/activities/mobile-sync', { calls: [], messages: [] }, { _expectedSessionUserId: 'user-a' } as any)
      .then(
        () => {
          req2Settled += 1;
          return { ok: true };
        },
        (err: any) => {
          req2Settled += 1;
          return { ok: false, message: err?.message, code: err?.code };
        }
      );

    await new Promise((r) => setTimeout(r, 15));
    expect(postSpy).toHaveBeenCalledTimes(1);

    // Refresh server wrongly returns Account B's token pair
    refreshDeferred.resolve({
      status: 200,
      data: { success: true, token: tokenBEvil, refreshToken: refreshBEvil },
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1.ok).toBe(false);
    expect(res1.code).toBe('SESSION_IDENTITY_CHANGED');
    expect(res2.ok).toBe(false);
    expect(res2.code).toBe('SESSION_IDENTITY_CHANGED');
    expect(req1Settled).toBe(1);
    expect(req2Settled).toBe(1);

    // CRITICAL: Existing Account A credentials were NEVER overwritten or cleared
    expect(await SecureStore.getItemAsync('authToken')).toBe(tokenAv1);
    expect(await SecureStore.getItemAsync('refreshToken')).toBe(refreshA1);
    expect(setItemSpy).not.toHaveBeenCalledWith('authToken', tokenBEvil);
    expect(setItemSpy).not.toHaveBeenCalledWith('refreshToken', refreshBEvil);
    expect(deleteItemSpy).not.toHaveBeenCalled();
    expect(on401).not.toHaveBeenCalled();

    // No request retried with Account B's token (only initial 2 failing 401 attempts ran)
    expect(adapterCalls).toHaveLength(2);
    expect(adapterCalls.every((c) => c.auth === `Bearer ${tokenAv1}`)).toBe(true);
  });

  it('persists credentials and retries all concurrent pinned requests on valid same-user JWT refresh', async () => {
    const axiosMod = require('axios');
    const axios = axiosMod?.default || axiosMod;
    const api = require('../api').default;
    const { __resetAuthRefreshStateForTests } = require('../api');
    __resetAuthRefreshStateForTests();

    const tokenAv1 = makeUnsignedJwt('user-a', 'v1');
    const tokenAv2 = makeUnsignedJwt('user-a', 'v2');
    await SecureStore.setItemAsync('authToken', tokenAv1);
    await SecureStore.setItemAsync('refreshToken', 'refresh-a-1');

    const retriedTokens: string[] = [];
    api.defaults.adapter = jest.fn(async (cfg: any) => {
      const auth = cfg.headers?.Authorization || cfg.headers?.get?.('Authorization');
      if (auth === `Bearer ${tokenAv1}`) {
        const err: any = new Error('Unauthorized');
        err.response = { status: 401, data: {} };
        err.config = cfg;
        throw err;
      }
      retriedTokens.push(auth);
      return {
        data: { success: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: cfg,
      };
    });

    const refreshDeferred = createDeferred<any>();
    jest.spyOn(axios, 'post').mockReturnValueOnce(refreshDeferred.promise);

    const p1 = api.post(
      '/activities/mobile-sync',
      { calls: [], messages: [] },
      { _expectedSessionUserId: 'user-a' } as any
    );
    await new Promise((r) => setTimeout(r, 15));
    const p2 = api.post(
      '/activities/mobile-sync',
      { calls: [], messages: [] },
      { _expectedSessionUserId: 'user-a' } as any
    );
    await new Promise((r) => setTimeout(r, 15));

    refreshDeferred.resolve({
      status: 200,
      data: { success: true, token: tokenAv2, refreshToken: 'refresh-a-2' },
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.data.success).toBe(true);
    expect(r2.data.success).toBe(true);
    expect((r1.config as any)._dispatchedAuthToken).toBe(tokenAv2);
    expect((r2.config as any)._dispatchedAuthToken).toBe(tokenAv2);
    expect(retriedTokens).toEqual([`Bearer ${tokenAv2}`, `Bearer ${tokenAv2}`]);
    expect(await SecureStore.getItemAsync('authToken')).toBe(tokenAv2);
    expect(await SecureStore.getItemAsync('refreshToken')).toBe('refresh-a-2');
  });

  it('preserves generic unpinned refresh while blocking any pinned subscriber whose identity differs from refreshed token', async () => {
    const axiosMod = require('axios');
    const axios = axiosMod?.default || axiosMod;
    const api = require('../api').default;
    const { __resetAuthRefreshStateForTests } = require('../api');
    __resetAuthRefreshStateForTests();

    const tokenA = makeUnsignedJwt('user-a', 'v1');
    const tokenB = makeUnsignedJwt('user-b', 'v2');
    await SecureStore.setItemAsync('authToken', tokenA);
    await SecureStore.setItemAsync('refreshToken', 'refresh-1');

    const retriedUrls: Array<{ url: string; auth: string }> = [];
    api.defaults.adapter = jest.fn(async (cfg: any) => {
      const auth = cfg.headers?.Authorization || cfg.headers?.get?.('Authorization');
      if (auth === `Bearer ${tokenA}`) {
        const err: any = new Error('Unauthorized');
        err.response = { status: 401, data: {} };
        err.config = cfg;
        throw err;
      }
      retriedUrls.push({ url: cfg.url, auth });
      return {
        data: { success: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: cfg,
      };
    });

    const refreshDeferred = createDeferred<any>();
    jest.spyOn(axios, 'post').mockReturnValueOnce(refreshDeferred.promise);

    // Primary unpinned generic request triggers 401 refresh
    const genericReq = api.get('/leads');
    await new Promise((r) => setTimeout(r, 15));
    // Concurrently, a pinned Account A call-sync request coalesces onto the refresh
    const pinnedSubReq = api.post(
      '/activities/mobile-sync',
      { calls: [], messages: [] },
      { _expectedSessionUserId: 'user-a' } as any
    );
    await new Promise((r) => setTimeout(r, 15));

    refreshDeferred.resolve({
      status: 200,
      data: { success: true, token: tokenB, refreshToken: 'refresh-2' },
    });

    const genericRes = await genericReq;
    expect(genericRes.data.success).toBe(true);
    await expect(pinnedSubReq).rejects.toThrow(/Session identity changed/);

    // Only generic /leads retried; pinned /activities/mobile-sync NEVER retried under tokenB
    expect(retriedUrls).toEqual([{ url: '/leads', auth: `Bearer ${tokenB}` }]);
    expect(await SecureStore.getItemAsync('authToken')).toBe(tokenB);
  });
});
