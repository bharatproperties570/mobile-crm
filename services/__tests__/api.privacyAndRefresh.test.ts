import type AsyncStorageType from '@react-native-async-storage/async-storage';
import type axiosType from 'axios';
import type * as SecureStoreType from 'expo-secure-store';

jest.setTimeout(20000);

function makeUnsignedJwt(userId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ id: userId })).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('M16-R2.15 — Offline GET Cache Privacy & Token Refresh Resilience', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let originalDev: any;
  let AsyncStorage: typeof AsyncStorageType;
  let axios: typeof axiosType;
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
    const asyncStorageMod = require('@react-native-async-storage/async-storage');
    AsyncStorage = asyncStorageMod?.default || asyncStorageMod;
    const axiosMod = require('axios');
    axios = axiosMod?.default || axiosMod;
    SecureStore = require('expo-secure-store');
    await AsyncStorage.clear();
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('refreshToken');
  });

  afterEach(() => {
    process.env = originalEnv;
    (global as any).__DEV__ = originalDev;
  });

  describe('WP1 — Offline GET Cache Eligibility & Privacy', () => {
    it('classifies allowlisted non-PII config endpoints vs system-settings list, unknown/sensitive keys, auth, signed URLs, and PII', () => {
      const { isEligibleOfflineGetCacheUrl, isSafeOfflineCachePayload } = require('../api');

      // Allowed non-PII reference/config GETs
      expect(isEligibleOfflineGetCacheUrl('/lookups')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/lookups?lookup_type=Source')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/propertyConfig')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/masterFields')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/leadMasterFields')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/dealMasterFields')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/activity_master_fields')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/company_master_fields')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/field-rules/module/leads')).toBe(true);
      expect(isEligibleOfflineGetCacheUrl('/public/parsing-rules')).toBe(true);

      // M16-R2.17 tightened exclusions: /system-settings list, unknown/sensitive keys, /lookups/* wildcard, traversal
      expect(isEligibleOfflineGetCacheUrl('/system-settings')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings?category=govt_charges_config')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/rcs_integration')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/smtp_config')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/whatsapp_api_secret')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/google_oauth_config')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/unknown_custom_key')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/billing_config')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/system-settings/whatsapp%5Fapi%5Fsecret')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/lookups/extra')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/lookups%2f..%2fauth%2fme')).toBe(false);

      // Auth, signed URLs, documents, and CRM PII/entity routes remain excluded
      expect(isEligibleOfflineGetCacheUrl('/auth/me')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/auth/refresh')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/documents/doc-1/download-url')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/documents/doc-1/content')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/documents?entityType=Lead&entityId=1')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/leads')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/leads/123')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/contacts')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/deals')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/inventory')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/bookings')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/activities')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/users')).toBe(false);
      expect(isEligibleOfflineGetCacheUrl('/lookups?token=abc')).toBe(false);

      // Encrypted / secret payloads must NEVER be considered safe to cache
      expect(isSafeOfflineCachePayload({ data: { isEncrypted: true, value: 'opaque' } })).toBe(false);
      expect(isSafeOfflineCachePayload({ data: { value: { iv: 'abc', content: 'def' } } })).toBe(false);
      expect(isSafeOfflineCachePayload({ data: { value: { apiKey: 'sk-123' } } })).toBe(false);
      expect(isSafeOfflineCachePayload({ data: { value: { token: 'enc:v1:abc' } } })).toBe(false);
      expect(isSafeOfflineCachePayload({ success: true, data: { value: { callPurposes: ['Follow-up'] } } })).toBe(true);
    });

    it('never caches /auth/me, signed download URLs, /system-settings list, sensitive/unknown setting keys, encrypted payloads, or CRM PII', async () => {
      const api = require('../api').default;
      const { storage } = require('../storage');
      await storage.setItem('authToken', makeUnsignedJwt('user-a'));

      api.defaults.adapter = jest.fn(async (config: any) => {
        if (config.url === '/auth/me') {
          return { status: 200, data: { success: true, user: { email: 'agent@example.com' } }, headers: {}, config };
        }
        if (config.url === '/documents/d1/download-url') {
          return {
            status: 200,
            data: { success: true, data: { signedUrl: 'https://s3.amazonaws.com/f?X-Amz-Signature=secret' } },
            headers: {},
            config,
          };
        }
        if (config.url === '/leads') {
          return {
            status: 200,
            data: { success: true, records: [{ _id: 'l1', mobile: '+919876543210' }] },
            headers: {},
            config,
          };
        }
        if (config.url?.startsWith('/system-settings')) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                key: config.url,
                isEncrypted: config.url === '/system-settings/propertyConfig',
                value: { host: 'smtp.example.com', password: { iv: '11', content: '22' } },
              },
            },
            headers: {},
            config,
          };
        }
        return { status: 200, data: { success: true }, headers: {}, config };
      });

      await api.get('/auth/me');
      await api.get('/documents/d1/download-url');
      await api.get('/leads');
      await api.get('/system-settings');
      await api.get('/system-settings?category=govt_charges_config');
      await api.get('/system-settings/rcs_integration');
      await api.get('/system-settings/unknown_custom_key');
      // Even an allowlisted key with encrypted/secret payload must NOT be cached
      await api.get('/system-settings/propertyConfig');

      const allKeys = await AsyncStorage.getAllKeys();
      expect(allKeys.filter((k) => k.startsWith('@offline_cache_'))).toEqual([]);
    });

    it('caches approved non-sensitive GET endpoints with user scope after payload validation and serves offline fallback', async () => {
      const api = require('../api').default;
      const { storage } = require('../storage');
      const tokenA = makeUnsignedJwt('user-a');
      await storage.setItem('authToken', tokenA);

      let offline = false;
      api.defaults.adapter = jest.fn(async (config: any) => {
        if (offline) {
          throw { message: 'Network Error', code: 'ERR_NETWORK', request: {}, config };
        }
        if (config.url === '/system-settings/activity_master_fields') {
          return {
            status: 200,
            data: { success: true, data: { key: 'activity_master_fields', value: { activities: [{ name: 'Call' }] } } },
            headers: {},
            config,
          };
        }
        return {
          status: 200,
          data: { success: true, data: [{ lookup_type: 'Source', lookup_value: 'Website' }] },
          headers: {},
          config,
        };
      });

      const onlineRes = await api.get('/lookups', { params: { lookup_type: 'Source' } });
      expect(onlineRes.status).toBe(200);
      const settingRes = await api.get('/system-settings/activity_master_fields');
      expect(settingRes.status).toBe(200);

      const allKeys = await AsyncStorage.getAllKeys();
      expect(allKeys.some((k) => k.startsWith('@offline_cache_v2_u_user-a_/lookups'))).toBe(true);
      expect(allKeys.some((k) => k === '@offline_cache_v2_u_user-a_/system-settings/activity_master_fields')).toBe(true);

      offline = true;
      const offlineRes = await api.get('/lookups', { params: { lookup_type: 'Source' } });
      expect(offlineRes.status).toBe(200);
      expect((offlineRes as any).isOfflineVal).toBe(true);
      expect(offlineRes.data.data[0].lookup_value).toBe('Website');

      const offlineSettingRes = await api.get('/system-settings/activity_master_fields');
      expect(offlineSettingRes.status).toBe(200);
      expect((offlineSettingRes as any).isOfflineVal).toBe(true);
      expect(offlineSettingRes.data.data.key).toBe('activity_master_fields');

      // Different user B must NOT read user A's cached lookups or settings
      await storage.setItem('authToken', makeUnsignedJwt('user-b'));
      await expect(api.get('/lookups', { params: { lookup_type: 'Source' } })).rejects.toBeTruthy();
      await expect(api.get('/system-settings/activity_master_fields')).rejects.toBeTruthy();
    });

    it('refuses offline fallback and deletes stale legacy and v2 forbidden cache entries including newly excluded /system-settings keys', async () => {
      const api = require('../api').default;
      const { storage } = require('../storage');
      await storage.setItem('authToken', makeUnsignedJwt('user-a'));

      await AsyncStorage.setItem('@offline_cache_/auth/me', JSON.stringify({ user: { email: 'stale@test.com' } }));
      await AsyncStorage.setItem('@offline_cache_/leads', JSON.stringify({ records: [{ mobile: '9999999999' }] }));
      await AsyncStorage.setItem(
        '@offline_cache_/documents/doc-9/download-url',
        JSON.stringify({ url: 'https://signed.example.com?X-Amz-Signature=old' })
      );
      await AsyncStorage.setItem(
        '@offline_cache_v2_u_user-a_/system-settings',
        JSON.stringify({ data: [{ key: 'smtp_config', value: { pass: 'old-secret' } }] })
      );
      await AsyncStorage.setItem(
        '@offline_cache_v2_u_user-a_/system-settings?category=govt_charges_config',
        JSON.stringify({ data: [] })
      );
      await AsyncStorage.setItem(
        '@offline_cache_v2_u_user-a_/system-settings/unknown_custom_key',
        JSON.stringify({ data: { foo: 'bar' } })
      );
      await AsyncStorage.setItem(
        '@offline_cache_v2_u_user-a_/lookups/extra',
        JSON.stringify({ data: [] })
      );

      api.defaults.adapter = jest.fn(async (config: any) => {
        throw { message: 'Network Error', code: 'ERR_NETWORK', request: {}, config };
      });

      await expect(api.get('/auth/me')).rejects.toBeTruthy();
      await expect(api.get('/leads')).rejects.toBeTruthy();
      await expect(api.get('/documents/doc-9/download-url')).rejects.toBeTruthy();
      await expect(api.get('/system-settings')).rejects.toBeTruthy();
      await expect(api.get('/system-settings/unknown_custom_key')).rejects.toBeTruthy();
      await expect(api.get('/lookups/extra')).rejects.toBeTruthy();

      expect(await AsyncStorage.getItem('@offline_cache_/auth/me')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_/leads')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_/documents/doc-9/download-url')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/system-settings')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/system-settings?category=govt_charges_config')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/system-settings/unknown_custom_key')).toBeNull();
      expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/lookups/extra')).toBeNull();
    });
  });

  describe('WP2 — Token Refresh Classification, Concurrency & SecureStore Resilience', () => {
    it('classifies confirmed invalid/expired credentials vs transient failures without arbitrary string matching', () => {
      const { classifyRefreshFailure } = require('../api');

      expect(classifyRefreshFailure({ response: { status: 401 } })).toEqual({
        kind: 'explicit_invalid_session',
        clearSession: true,
        reason: 'HTTP_401',
      });
      expect(
        classifyRefreshFailure({
          response: { status: 403, data: { success: false, message: 'Refresh token expired or invalid' } },
        })
      ).toEqual({
        kind: 'explicit_invalid_session',
        clearSession: true,
        reason: 'CONFIRMED_BACKEND_403',
      });
      // Non-auth CDN/WAF 403 must NOT wipe tokens
      expect(
        classifyRefreshFailure({
          response: { status: 403, data: '<html>Cloudflare WAF Forbidden</html>' },
        })
      ).toEqual({
        kind: 'transient_failure',
        clearSession: false,
        reason: 'UNCONFIRMED_403',
      });
      // Arbitrary error message containing "expired" without auth status/code must NOT trigger logout
      expect(classifyRefreshFailure(new Error('Upstream socket keep-alive expired'))).toEqual({
        kind: 'transient_failure',
        clearSession: false,
        reason: 'NETWORK_OR_TIMEOUT',
      });
      expect(classifyRefreshFailure({ response: { status: 500 } })).toEqual({
        kind: 'transient_failure',
        clearSession: false,
        reason: 'HTTP_500',
      });
      expect(classifyRefreshFailure({ code: 'SECURESTORE_WRITE_FAILED' })).toEqual({
        kind: 'transient_failure',
        clearSession: false,
        reason: 'SECURESTORE_WRITE_FAILED',
      });
    });

    it('1 & 2. clears tokens and triggers logout on refresh 401 or confirmed backend invalid-credential 403 (but not WAF 403)', async () => {
      const apiMod = require('../api');
      const api = apiMod.default;
      const { storage } = require('../storage');
      const logoutSpy = jest.fn();
      apiMod.set401Callback(logoutSpy);

      // A. Refresh 401
      await storage.setItem('authToken', makeUnsignedJwt('u1'));
      await storage.setItem('refreshToken', 'stale-refresh-1');
      api.defaults.adapter = jest.fn(async (config: any) => {
        throw { response: { status: 401, data: { message: 'Unauthorized' } }, config };
      });
      const postSpy = jest.spyOn(axios, 'post').mockRejectedValueOnce({
        response: { status: 401, data: { success: false, message: 'Invalidated token' } },
      });

      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).toHaveBeenCalledTimes(1);
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('refreshToken')).toBeNull();

      // B. Confirmed backend 403 invalid credentials
      jest.clearAllMocks();
      apiMod.__resetAuthRefreshStateForTests();
      await storage.setItem('authToken', makeUnsignedJwt('u1'));
      await storage.setItem('refreshToken', 'expired-refresh-2');
      postSpy.mockRejectedValueOnce({
        response: {
          status: 403,
          data: { success: false, message: 'Refresh token expired or invalid' },
        },
      });

      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).toHaveBeenCalledTimes(1);
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('refreshToken')).toBeNull();

      // C. Unconfirmed proxy/WAF 403 retains session
      jest.clearAllMocks();
      apiMod.__resetAuthRefreshStateForTests();
      await storage.setItem('authToken', makeUnsignedJwt('u1'));
      await storage.setItem('refreshToken', 'valid-refresh-3');
      postSpy.mockRejectedValueOnce({
        response: {
          status: 403,
          data: { success: false, code: 'WAF_BLOCKED', message: 'Edge rate filter' },
        },
      });

      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(await storage.getItem('authToken')).toBe(makeUnsignedJwt('u1'));
      expect(await storage.getItem('refreshToken')).toBe('valid-refresh-3');
    });

    it('3, 4, 5 & 6. retains tokens on refresh 500, timeout, and ECONNREFUSED, then allows subsequent refresh recovery', async () => {
      const apiMod = require('../api');
      const api = apiMod.default;
      const { storage } = require('../storage');
      const logoutSpy = jest.fn();
      apiMod.set401Callback(logoutSpy);

      const initialAccess = makeUnsignedJwt('u1');
      await storage.setItem('authToken', initialAccess);
      await storage.setItem('refreshToken', 'valid-refresh-token');

      let accessAccepted = false;
      api.defaults.adapter = jest.fn(async (config: any) => {
        if (!accessAccepted || config.headers?.Authorization === `Bearer ${initialAccess}`) {
          throw { response: { status: 401, data: { message: 'Access expired' } }, config };
        }
        return { status: 200, data: { success: true, recovered: true }, headers: {}, config };
      });

      const postSpy = jest
        .spyOn(axios, 'post')
        .mockRejectedValueOnce({ response: { status: 500, data: { message: 'Internal Error' } } })
        .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 10000ms exceeded', request: {} })
        .mockRejectedValueOnce({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED', request: {} })
        .mockResolvedValueOnce({
          status: 200,
          data: {
            success: true,
            token: makeUnsignedJwt('u1-new'),
            refreshToken: 'rotated-refresh-token',
          },
        });

      // 1. 500 retains tokens
      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(await storage.getItem('refreshToken')).toBe('valid-refresh-token');

      // 2. Network timeout retains tokens
      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(await storage.getItem('refreshToken')).toBe('valid-refresh-token');

      // 3. ECONNREFUSED retains tokens
      await expect(api.get('/lookups')).rejects.toBeTruthy();
      expect(logoutSpy).not.toHaveBeenCalled();
      expect(await storage.getItem('authToken')).toBe(initialAccess);
      expect(await storage.getItem('refreshToken')).toBe('valid-refresh-token');

      // 4. Subsequent request retries refresh and succeeds cleanly with token rotation
      accessAccepted = true;
      const okRes = await api.get('/lookups');
      expect(okRes.status).toBe(200);
      expect(okRes.data.recovered).toBe(true);
      expect(postSpy).toHaveBeenCalledTimes(4);
      expect(await storage.getItem('authToken')).toBe(makeUnsignedJwt('u1-new'));
      expect(await storage.getItem('refreshToken')).toBe('rotated-refresh-token');
    });

    it('7 & 9. coalesces concurrent 401 requests into one refresh call and replays all with rotated token', async () => {
      const apiMod = require('../api');
      const api = apiMod.default;
      const { storage } = require('../storage');

      const oldAccess = makeUnsignedJwt('u-old');
      const rotatedAccess = makeUnsignedJwt('u-new');
      await storage.setItem('authToken', oldAccess);
      await storage.setItem('refreshToken', 'refresh-old');

      let resolveRefresh!: (val: any) => void;
      const postSpy = jest.spyOn(axios, 'post').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          })
      );

      api.defaults.adapter = jest.fn(async (config: any) => {
        if (config.headers?.Authorization === `Bearer ${oldAccess}`) {
          throw { response: { status: 401 }, config };
        }
        return {
          status: 200,
          data: { url: config.url, authHeader: config.headers?.Authorization },
          headers: {},
          config,
        };
      });

      const reqA = api.get('/lookups');
      const reqB = api.get('/system-settings');
      const reqC = api.get('/public/parsing-rules');

      // Let interceptor queue settle onto active refresh flight
      await new Promise((r) => setTimeout(r, 20));
      expect(postSpy).toHaveBeenCalledTimes(1);

      resolveRefresh({
        status: 200,
        data: { success: true, token: rotatedAccess, refreshToken: 'refresh-rotated' },
      });

      const [resA, resB, resC] = await Promise.all([reqA, reqB, reqC]);
      expect(resA.data.authHeader).toBe(`Bearer ${rotatedAccess}`);
      expect(resB.data.authHeader).toBe(`Bearer ${rotatedAccess}`);
      expect(resC.data.authHeader).toBe(`Bearer ${rotatedAccess}`);
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(await storage.getItem('authToken')).toBe(rotatedAccess);
      expect(await storage.getItem('refreshToken')).toBe('refresh-rotated');
    });

    it('8. settles every queued subscriber when single-flight refresh fails and resets refresh lock', async () => {
      const apiMod = require('../api');
      const api = apiMod.default;
      const { storage } = require('../storage');
      const logoutSpy = jest.fn();
      apiMod.set401Callback(logoutSpy);

      await storage.setItem('authToken', makeUnsignedJwt('u1'));
      await storage.setItem('refreshToken', 'refresh-v1');

      let rejectRefresh!: (err: any) => void;
      const postSpy = jest.spyOn(axios, 'post').mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectRefresh = reject;
          })
      );

      api.defaults.adapter = jest.fn(async (config: any) => {
        throw { response: { status: 401 }, config };
      });

      const p1 = api.get('/lookups').then(
        () => 'resolved',
        () => 'rejected'
      );
      const p2 = api.get('/system-settings').then(
        () => 'resolved',
        () => 'rejected'
      );
      const p3 = api.get('/public/parsing-rules').then(
        () => 'resolved',
        () => 'rejected'
      );

      await new Promise((r) => setTimeout(r, 20));
      rejectRefresh({ response: { status: 503, data: { message: 'Service unavailable' } } });

      const outcomes = await Promise.all([p1, p2, p3]);
      expect(outcomes).toEqual(['rejected', 'rejected', 'rejected']);
      expect(logoutSpy).not.toHaveBeenCalled();

      // Next request must be able to initiate a fresh refresh attempt (isRefreshing reset)
      postSpy.mockResolvedValueOnce({
        status: 200,
        data: { success: true, token: makeUnsignedJwt('u2') },
      });
      api.defaults.adapter = jest.fn(async (config: any) => {
        if (config.headers?.Authorization !== `Bearer ${makeUnsignedJwt('u2')}`) {
          throw { response: { status: 401 }, config };
        }
        return { status: 200, data: { ok: true }, headers: {}, config };
      });

      const recovered = await api.get('/lookups');
      expect(recovered.data.ok).toBe(true);
      expect(postSpy).toHaveBeenCalledTimes(2);
    });

    it('10. fails safely when SecureStore write fails on rotated token without false auth success or replay', async () => {
      const apiMod = require('../api');
      const api = apiMod.default;
      const { storage } = require('../storage');
      const logoutSpy = jest.fn();
      apiMod.set401Callback(logoutSpy);

      const initialAccess = makeUnsignedJwt('u1');
      await storage.setItem('authToken', initialAccess);
      await storage.setItem('refreshToken', 'refresh-initial');

      const adapterMock = jest.fn(async (config: any) => {
        throw { response: { status: 401 }, config };
      });
      api.defaults.adapter = adapterMock;

      jest.spyOn(axios, 'post').mockResolvedValueOnce({
        status: 200,
        data: {
          success: true,
          token: makeUnsignedJwt('u1-rotated'),
          refreshToken: 'refresh-rotated',
        },
      });

      const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
      (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error('Keystore locked'));

      try {
        await expect(api.get('/lookups')).rejects.toThrow(/Keystore locked|Failed to persist refreshed credentials/);
        expect(logoutSpy).not.toHaveBeenCalled();
        // Original request must NOT replay with unpersisted rotated token
        expect(adapterMock).toHaveBeenCalledTimes(1);
        expect(await storage.getItem('authToken')).toBe(initialAccess);
        expect(await storage.getItem('refreshToken')).toBe('refresh-initial');
      } finally {
        (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
      }
    });
  });
});
