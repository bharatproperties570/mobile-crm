import type * as SecureStoreType from 'expo-secure-store';

function makeUnsignedJwt(userId: string, version = 'v1'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ id: userId, jti: version })).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('M16-R2.19.1 — API Request & Refresh Interceptor Session Guard', () => {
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

    // Storage switched to Account B before Account A's request entered interceptor
    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-b'));
    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a' } as any
      )
    ).rejects.toThrow(/Session identity changed/);
    expect(adapter).not.toHaveBeenCalled();

    // Logged out before dispatch
    await SecureStore.deleteItemAsync('authToken');
    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a' } as any
      )
    ).rejects.toThrow(/Session cleared/);
    expect(adapter).not.toHaveBeenCalled();

    // Aborted signal never reaches adapter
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

  it('allows pinned request & same-user 401 refresh retry, but blocks 401 retry if refresh yields a different user token', async () => {
    const axiosMod = require('axios');
    const axios = axiosMod?.default || axiosMod;
    const api = require('../api').default;
    const { __resetAuthRefreshStateForTests } = require('../api');
    __resetAuthRefreshStateForTests();

    const postSpy = jest.spyOn(axios, 'post');
    let callCount = 0;
    api.defaults.adapter = jest.fn(async (cfg: any) => {
      callCount += 1;
      if (callCount === 1) {
        const err: any = new Error('Unauthorized');
        err.response = { status: 401, data: {} };
        err.config = cfg;
        throw err;
      }
      return {
        data: { success: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: cfg,
      };
    });

    // Sub-case 1: Refresh returns new JWT for same user-a -> succeeds
    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-a', 'v1'));
    await SecureStore.setItemAsync('refreshToken', 'refresh-a');
    postSpy.mockResolvedValueOnce({
      status: 200,
      data: { success: true, token: makeUnsignedJwt('user-a', 'v2'), refreshToken: 'refresh-a-2' },
    });

    const okRes = await api.post(
      '/activities/mobile-sync',
      { calls: [], messages: [] },
      { _expectedSessionUserId: 'user-a' } as any
    );
    expect(okRes.data.success).toBe(true);
    expect((okRes.config as any)._dispatchedAuthToken).toBe(makeUnsignedJwt('user-a', 'v2'));

    // Sub-case 2: Refresh returns JWT for user-b while retrying user-a's pinned request -> blocked
    callCount = 0;
    __resetAuthRefreshStateForTests();
    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-a', 'v2'));
    await SecureStore.setItemAsync('refreshToken', 'refresh-a-2');
    postSpy.mockResolvedValueOnce({
      status: 200,
      data: { success: true, token: makeUnsignedJwt('user-b', 'evil'), refreshToken: 'refresh-b' },
    });

    await expect(
      api.post(
        '/activities/mobile-sync',
        { calls: [], messages: [] },
        { _expectedSessionUserId: 'user-a' } as any
      )
    ).rejects.toThrow(/Session identity changed/);
    expect(api.defaults.adapter).toHaveBeenCalledTimes(3); // 1+1 from first case, only 1 (blocked retry) in second
  });
});
