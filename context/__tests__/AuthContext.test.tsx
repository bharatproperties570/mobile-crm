import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AUTH_ASYNC_DIRTY_KEY,
  AUTH_ASYNC_TX_KEY,
  AUTH_CACHE_DIRTY_KEY,
  AUTH_CACHE_OWNER_KEY,
  AUTH_CREDENTIAL_TX_KEY,
  AUTH_FS_DIRTY_FILENAME,
  AUTH_FS_TX_FILENAME,
  AuthProvider,
  clearUserAsyncCaches,
  useAuth,
} from '../AuthContext';
import { storage } from '@/services/storage';
import api from '@/services/api';
import {
  enqueueOfflineMutation,
  getOfflineQueue,
  SECURE_QUEUE_INDEX_KEY,
} from '@/services/offlineQueue.service';
import jarvisService, { JARVIS_SECURE_INDEX_KEY } from '@/services/jarvis.service';
import EncryptedCacheService, {
  _resetEncryptedCacheForTests,
  buildSecureDekStorageKey,
  getActiveEncryptedCacheSessionInfo,
} from '@/services/encryptedCache.service';
import { PermissionsAndroid, Platform } from 'react-native';
import CallSyncService, { buildCallSyncCursorKey, LEGACY_GLOBAL_CALL_SYNC_KEY } from '@/services/CallSyncService';

const mockFsFiles = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock-docs/',
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: mockFsFiles.has(uri),
    uri,
  })),
  readAsStringAsync: jest.fn(async (uri: string) => {
    if (!mockFsFiles.has(uri)) throw new Error('ENOENT');
    return mockFsFiles.get(uri)!;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockFsFiles.set(uri, String(content));
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFsFiles.delete(uri);
  }),
}));

const mockCallLogLoad = jest.fn();
jest.mock('react-native-call-log', () => ({
  __esModule: true,
  default: {
    load: (...args: any[]) => mockCallLogLoad(...args),
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useSegments: () => ['(tabs)'],
  useRootNavigationState: () => ({ key: 'root-key' }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
  set401Callback: jest.fn(),
}));

describe('AuthContext Session Lifecycle & Secure Cleanup (M0/M14)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockReset();
    (api.post as jest.Mock).mockReset();
    await AsyncStorage.clear();
    await storage.deleteItem('authToken');
    await storage.deleteItem('refreshToken');
    await storage.deleteItem('userData');
    await storage.deleteItem(AUTH_CACHE_DIRTY_KEY);
    await storage.deleteItem(AUTH_CACHE_OWNER_KEY);
    await storage.deleteItem(AUTH_CREDENTIAL_TX_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY);
    mockFsFiles.clear();
    _resetEncryptedCacheForTests();
    await storage.deleteItem(buildSecureDekStorageKey('u1'));
    await storage.deleteItem(buildSecureDekStorageKey('user-1'));
    await storage.deleteItem(buildSecureDekStorageKey('user-2'));
    await storage.deleteItem(buildSecureDekStorageKey('user-a'));
    await storage.deleteItem(buildSecureDekStorageKey('user-b'));
    await storage.deleteItem(buildSecureDekStorageKey('user-alpha'));
    await storage.deleteItem(buildSecureDekStorageKey('user-beta'));
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthProvider>{children}</AuthProvider>
  );

  it('persists tokens on login, revokes on logout, and purges all caches & offline queues', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-access', 'jwt-refresh', { _id: 'u1', name: 'Agent' });
      await AsyncStorage.setItem('@cache_leads', '[]');
      await AsyncStorage.setItem('@offline_cache_/leads', '[]');
      await enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Pending sync' },
        idempotencyKey: 'logout-clear-k1',
      });
      await jarvisService.queueOfflineCommand('Follow up call', 'voice');
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(await getOfflineQueue()).toHaveLength(1);
    expect(await jarvisService.getOfflineQueueCount()).toBe(1);
    expect(await storage.getItem('authToken')).toBe('jwt-access');

    await act(async () => {
      await result.current.logout();
    });

    expect(api.post).toHaveBeenCalledWith(
      '/auth/logout',
      { refreshToken: 'jwt-refresh' },
      { timeout: 3000 }
    );
    expect(result.current.isAuthenticated).toBe(false);
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await storage.getItem('refreshToken')).toBeNull();
    expect(await AsyncStorage.getItem('@cache_leads')).toBeNull();
    expect(await AsyncStorage.getItem('@offline_cache_/leads')).toBeNull();
    expect(await storage.getItem(SECURE_QUEUE_INDEX_KEY)).toBeNull();
    expect(await storage.getItem(JARVIS_SECURE_INDEX_KEY)).toBeNull();
    expect(await getOfflineQueue()).toHaveLength(0);
    expect(await jarvisService.getOfflineQueueCount()).toBe(0);
  });

  it('skips server /auth/logout call when triggered from 401 handler (skipServerRevoke = true)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('expired-jwt', 'refresh-1', { _id: 'u1' });
    });

    await act(async () => {
      await result.current.logout(true);
    });

    expect(api.post).not.toHaveBeenCalled();
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('refreshSessionUser succeeds only on valid /auth/me user response and updates user & cache', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-1', 'ref-1', { _id: 'u1', role: { name: 'Caller' } });
    });

    const freshUser = { _id: 'u1', fullName: 'Updated Name', role: { name: 'Manager' } };
    (api.get as jest.Mock).mockResolvedValueOnce({ status: 200, data: { success: true, user: freshUser } });

    let res: any;
    await act(async () => {
      res = await result.current.refreshSessionUser();
    });

    expect(res).toEqual({ success: true, status: 200 });
    expect(result.current.user).toEqual(freshUser);
    expect(JSON.parse((await storage.getItem('userData')) || 'null')).toEqual(freshUser);
  });

  it('refreshSessionUser reports failure on network error, HTTP 5xx, and malformed/missing user without overwriting cache', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const initialUser = { _id: 'u1', role: { name: 'Caller' } };
    await act(async () => {
      await result.current.login('jwt-1', 'ref-1', initialUser);
    });

    // Network failure
    (api.get as jest.Mock).mockRejectedValueOnce(new Error('Network Error'));
    let netRes: any;
    await act(async () => {
      netRes = await result.current.refreshSessionUser();
    });
    expect(netRes.success).toBe(false);
    expect(netRes.error).toBeTruthy();
    expect(result.current.user).toEqual(initialUser);
    expect(JSON.parse((await storage.getItem('userData')) || 'null')).toEqual(initialUser);

    // HTTP 5xx failure
    (api.get as jest.Mock).mockRejectedValueOnce({ response: { status: 503, data: { message: 'Down' } } });
    let serverRes: any;
    await act(async () => {
      serverRes = await result.current.refreshSessionUser();
    });
    expect(serverRes).toEqual(expect.objectContaining({ success: false, status: 503 }));

    // Missing / malformed user responses
    const badResponses = [
      { status: 200, data: {} },
      { status: 200, data: { success: false, user: { _id: 'u1' } } },
      { status: 200, data: { success: true, user: 'not-an-object' } },
      { status: 200, data: { success: true, user: [] } },
      { status: 200, data: { success: true, user: {} } },
      { status: 500, data: { success: true, user: { _id: 'u1' } } },
    ];
    for (const bad of badResponses) {
      (api.get as jest.Mock).mockResolvedValueOnce(bad);
      let badRes: any;
      await act(async () => {
        badRes = await result.current.refreshSessionUser();
      });
      expect(badRes.success).toBe(false);
      expect(result.current.user).toEqual(initialUser);
      expect(JSON.parse((await storage.getItem('userData')) || 'null')).toEqual(initialUser);
    }
  });

  it('refreshSessionUser returns 401 failure without triggering duplicate logout', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-1', 'ref-1', { _id: 'u1', role: { name: 'Caller' } });
    });

    (api.get as jest.Mock).mockRejectedValueOnce({ response: { status: 401 } });
    let authRes: any;
    await act(async () => {
      authRes = await result.current.refreshSessionUser();
    });

    expect(authRes).toEqual(expect.objectContaining({ success: false, status: 401 }));
    // Global api interceptor owns 401 logout; AuthContext must not duplicate /auth/logout
    expect(api.post).not.toHaveBeenCalled();
    expect(result.current.isAuthenticated).toBe(true);
  });

  it('purges prior user caches and offline queues when switching accounts on login', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-u1', 'ref-u1', { _id: 'user-1', name: 'Agent One' });
      await AsyncStorage.setItem('@offline_cache_v2_u_user-1_/lookups', '[{"user":"1"}]');
      await AsyncStorage.setItem('@cache_leads', '[{"user":"1"}]');
      await enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: 'User 1 mutation' },
        idempotencyKey: 'acct-switch-u1',
      });
    });

    expect(await getOfflineQueue()).toHaveLength(1);

    // Switch account to User 2 directly via login without prior logout
    await act(async () => {
      await result.current.login('jwt-u2', 'ref-u2', { _id: 'user-2', name: 'Agent Two' });
    });

    expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-1_/lookups')).toBeNull();
    expect(await AsyncStorage.getItem('@cache_leads')).toBeNull();
    expect(await getOfflineQueue()).toHaveLength(0);
    expect(result.current.user).toEqual({ _id: 'user-2', name: 'Agent Two' });
  });

  it('clears user-scoped call sync cursor and retires legacy cursor on logout and account switch', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-alpha', name: 'Alpha' });
      await storage.setItem(buildCallSyncCursorKey('user-alpha'), '55555');
      await storage.setItem(LEGACY_GLOBAL_CALL_SYNC_KEY, '44444');
    });

    await act(async () => {
      await result.current.logout();
    });

    expect(await storage.getItem(buildCallSyncCursorKey('user-alpha'))).toBeNull();
    expect(await storage.getItem(LEGACY_GLOBAL_CALL_SYNC_KEY)).toBeNull();

    await act(async () => {
      await result.current.login('jwt-b', 'ref-b', { _id: 'user-beta', name: 'Beta' });
      await storage.setItem(buildCallSyncCursorKey('user-beta'), '66666');
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-alpha', name: 'Alpha' });
    });

    expect(await storage.getItem(buildCallSyncCursorKey('user-beta'))).toBeNull();
  });

  it('invalidates and cancels in-flight CallSyncService.syncLogs on AuthContext account switch and logout', async () => {
    (Platform as any).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    } as any);
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-alpha', 'ref-alpha', { _id: 'user-alpha', name: 'Alpha' });
      await storage.setItem(buildCallSyncCursorKey('user-alpha'), '1000');
      await storage.setItem(buildCallSyncCursorKey('user-beta'), '4000');
    });

    let resolveSyncA!: (val: any[]) => void;
    mockCallLogLoad.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSyncA = res;
        })
    );

    const inFlightA = CallSyncService.syncLogs();
    await waitFor(() => expect(typeof resolveSyncA).toBe('function'));

    // Account switch to Beta while Alpha's call-log read is pending
    await act(async () => {
      await result.current.login('jwt-beta', 'ref-beta', { _id: 'user-beta', name: 'Beta' });
    });

    resolveSyncA([{ phoneNumber: '9876543210', dateTime: '9500', duration: '20', type: 'OUTGOING' }]);
    const staleResA = await inFlightA;
    expect(staleResA.success).toBe(false);
    expect(staleResA.error).toMatch(/Session changed during sync/);
    expect(api.post).not.toHaveBeenCalled();
    expect(await storage.getItem(buildCallSyncCursorKey('user-alpha'))).toBeNull();
    expect(await storage.getItem(buildCallSyncCursorKey('user-beta'))).toBe('4000');

    // Now Beta starts a sync and logout fires while Beta's API call is in flight
    mockCallLogLoad.mockResolvedValueOnce([
      { phoneNumber: '9811110000', dateTime: '5200', duration: '15', type: 'INCOMING' },
    ]);
    let resolveBetaApi!: (val: any) => void;
    (api.post as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveBetaApi = res;
        })
    );

    const inFlightB = CallSyncService.syncLogs();
    await waitFor(() => expect(typeof resolveBetaApi).toBe('function'));

    await act(async () => {
      await result.current.logout(true);
    });

    resolveBetaApi({ data: { success: true } });
    const abortedB = await inFlightB;
    expect(abortedB.success).toBe(false);
    expect(abortedB.error).toMatch(/Session changed during sync/);
    expect(await storage.getItem(buildCallSyncCursorKey('user-beta'))).toBeNull();
  });

  it('removes paginated/filter-specific @contacts_list_ and @projects_list_ caches on logout while preserving unrelated keys (M16-R2.25 WP2)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'User A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', JSON.stringify([{ _id: 'c1', mobile: '9876543210' }]));
      await AsyncStorage.setItem('@contacts_list_p2_s5', JSON.stringify([{ _id: 'c2', mobile: '9811112222' }]));
      await AsyncStorage.setItem('@projects_list_p1_s0_f0', JSON.stringify([{ _id: 'p1', name: 'Skyline' }]));
      await AsyncStorage.setItem('@projects_list_p3_s4_f2', JSON.stringify([{ _id: 'p2', name: 'Vista' }]));
      await AsyncStorage.setItem('@cache_contact_detail_c1', '{"contact":{"name":"Priya"}}');
      await AsyncStorage.setItem('@offline_cache_v2_u_user-a_/lookups', '[]');
      // Unrelated application settings / non-user keys that must survive cleanup
      await AsyncStorage.setItem('@samsung_recording_folder_uri', 'content://recordings/dir');
      await AsyncStorage.setItem('app_theme_preference', 'dark');
    });

    let cleanupRes: any;
    await act(async () => {
      cleanupRes = await result.current.logout();
    });

    expect(cleanupRes.success).toBe(true);
    expect(result.current.lastCacheCleanup?.success).toBe(true);

    expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
    expect(await AsyncStorage.getItem('@contacts_list_p2_s5')).toBeNull();
    expect(await AsyncStorage.getItem('@projects_list_p1_s0_f0')).toBeNull();
    expect(await AsyncStorage.getItem('@projects_list_p3_s4_f2')).toBeNull();
    expect(await AsyncStorage.getItem('@cache_contact_detail_c1')).toBeNull();
    expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/lookups')).toBeNull();

    expect(await AsyncStorage.getItem('@samsung_recording_folder_uri')).toBe('content://recordings/dir');
    expect(await AsyncStorage.getItem('app_theme_preference')).toBe('dark');
  });

  it('removes paginated/filter-specific @contacts_list_, @projects_list_, @cache_*, and @offline_cache_* caches on account switch while preserving unrelated keys (M16-R2.25 WP2)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c1"}]');
      await AsyncStorage.setItem('@contacts_list_p4_s8', '[{"_id":"c4"}]');
      await AsyncStorage.setItem('@projects_list_p1_s0_f0', '[{"_id":"p1"}]');
      await AsyncStorage.setItem('@projects_list_p2_s6_f3', '[{"_id":"p2"}]');
      await AsyncStorage.setItem('@cache_deals_list', '[{"_id":"d1"}]');
      await AsyncStorage.setItem('@offline_cache_v2_u_user-a_/field-rules', '[]');
      await AsyncStorage.setItem('@onboarding_completed', 'true');
    });

    await act(async () => {
      await result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
    });

    expect(result.current.user).toEqual({ _id: 'user-b', name: 'Agent B' });
    expect(result.current.lastCacheCleanup?.success).toBe(true);
    expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
    expect(await AsyncStorage.getItem('@contacts_list_p4_s8')).toBeNull();
    expect(await AsyncStorage.getItem('@projects_list_p1_s0_f0')).toBeNull();
    expect(await AsyncStorage.getItem('@projects_list_p2_s6_f3')).toBeNull();
    expect(await AsyncStorage.getItem('@cache_deals_list')).toBeNull();
    expect(await AsyncStorage.getItem('@offline_cache_v2_u_user-a_/field-rules')).toBeNull();
    expect(await AsyncStorage.getItem('@onboarding_completed')).toBe('true');
  });

  it('does not silently report cleanup success when AsyncStorage enumeration or removal fails (M16-R2.25 WP2)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c1"}]');
    });

    jest
      .spyOn(AsyncStorage, 'getAllKeys')
      .mockRejectedValueOnce(new Error('Storage key enumeration failed'));

    const enumFailResult = await clearUserAsyncCaches(false);
    expect(enumFailResult.success).toBe(false);
    expect(enumFailResult.removedKeys).toEqual([]);
    expect(enumFailResult.error).toContain('Storage key enumeration failed');

    const prevMultiRemoveImpl = (AsyncStorage.multiRemove as jest.Mock).getMockImplementation();
    (AsyncStorage.multiRemove as jest.Mock).mockRejectedValue(new Error('Disk I/O failure'));

    let logoutRes: any;
    try {
      await act(async () => {
        logoutRes = await result.current.logout(true);
      });
    } finally {
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemoveImpl);
      warnSpy.mockRestore();
    }

    expect(logoutRes.success).toBe(false);
    expect(logoutRes.removedKeys).toEqual([]);
    expect(logoutRes.error).toContain('Disk I/O failure');
    expect(result.current.lastCacheCleanup?.success).toBe(false);
    expect(result.current.isAuthenticated).toBe(false);
    expect(await storage.getItem('authToken')).toBeNull();
    // Since multiRemove failed, contact cache was not falsely claimed as removed
    expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBe('[{"_id":"c1"}]');
  });

  it('fails closed on getAllKeys() failure during User A -> User B switch without restoring User A or publishing User B (M16-R2.26 WP3)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const { result, unmount } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c1","mobile":"9876543210"}]');
      await AsyncStorage.setItem('@cache_lead_detail_l1', '{"lead":{"mobile":"9999999999"}}');
      await AsyncStorage.setItem('app_theme_preference', 'dark');
    });

    const prevGetAllKeysImpl = (AsyncStorage.getAllKeys as jest.Mock).getMockImplementation();
    (AsyncStorage.getAllKeys as jest.Mock).mockRejectedValueOnce(
      new Error('Enumeration unavailable')
    );

    let caughtError: Error | null = null;
    try {
      await act(async () => {
        try {
          await result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          caughtError = err;
        }
      });
    } finally {
      (AsyncStorage.getAllKeys as jest.Mock).mockImplementation(prevGetAllKeysImpl);
      warnSpy.mockRestore();
    }

    expect(caughtError).toBeTruthy();
    expect(caughtError!.message).toContain('Unable to switch accounts');
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.token).toBeNull();
    expect(result.current.refreshToken).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.lastCacheCleanup?.success).toBe(false);

    // Neither User A nor User B credentials remain persisted
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await storage.getItem('refreshToken')).toBeNull();
    expect(await storage.getItem('userData')).toBeNull();
    expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBe('1');

    // Unrelated app settings remain untouched
    expect(await AsyncStorage.getItem('app_theme_preference')).toBe('dark');

    // Simulated app restart after failed switch must remain logged out (neither User A nor User B active)
    unmount();
    const restarted = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(restarted.result.current.loading).toBe(false));
    expect(restarted.result.current.isAuthenticated).toBe(false);
    expect(restarted.result.current.token).toBeNull();
    expect(restarted.result.current.user).toBeNull();

    // Once storage recovers, User B login succeeds cleanly and purges leftover User A caches
    await act(async () => {
      await restarted.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
    });
    expect(restarted.result.current.isAuthenticated).toBe(true);
    expect(restarted.result.current.user).toEqual({ _id: 'user-b', name: 'Agent B' });
    expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
    expect(await AsyncStorage.getItem('@cache_lead_detail_l1')).toBeNull();
    expect(await AsyncStorage.getItem('app_theme_preference')).toBe('dark');
    expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBeNull();
    expect(await storage.getItem(AUTH_CACHE_OWNER_KEY)).toBe('user-b');
  });

  it('fails closed on multiRemove() failure during User A -> User B switch and preserves unrelated keys (M16-R2.26 WP3)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@projects_list_p1_s0_f0', '[{"_id":"p1"}]');
      await AsyncStorage.setItem('@cache_deal_detail_d1', '{"deal":{"amount":5000000}}');
      await AsyncStorage.setItem('@onboarding_completed', 'true');
    });

    const prevMultiRemoveImpl = (AsyncStorage.multiRemove as jest.Mock).getMockImplementation();
    (AsyncStorage.multiRemove as jest.Mock).mockRejectedValue(new Error('Disk write error'));

    let caughtError: Error | null = null;
    try {
      await act(async () => {
        try {
          await result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          caughtError = err;
        }
      });
    } finally {
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemoveImpl);
      warnSpy.mockRestore();
    }

    expect(caughtError).toBeTruthy();
    expect(caughtError!.message).toContain('Unable to switch accounts');
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.token).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.lastCacheCleanup?.success).toBe(false);
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await storage.getItem('refreshToken')).toBeNull();
    expect(await storage.getItem('userData')).toBeNull();
    expect(await AsyncStorage.getItem('@onboarding_completed')).toBe('true');
  });

  it('blocks subsequent login after logout cleanup failure (including across app restart) until stale caches are purged (M16-R2.26 WP3)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const firstSession = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(firstSession.result.current.loading).toBe(false));

    await act(async () => {
      await firstSession.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c-a"}]');
      await AsyncStorage.setItem('@cache_contact_detail_ca', '{"contact":{"phone":"9810000000"}}');
      await enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: 'User A offline note' },
        idempotencyKey: 'dirty-logout-q1',
      });
      await AsyncStorage.setItem('@samsung_recording_folder_uri', 'content://rec/dir');
    });

    const prevMultiRemoveImpl = (AsyncStorage.multiRemove as jest.Mock).getMockImplementation();
    (AsyncStorage.multiRemove as jest.Mock).mockRejectedValue(new Error('Persistent I/O failure'));

    try {
      let logoutRes: any;
      await act(async () => {
        logoutRes = await firstSession.result.current.logout(true);
      });
      expect(logoutRes.success).toBe(false);
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBe('1');
      expect(await storage.getItem('authToken')).toBeNull();

      // Simulate cold app restart while dirty flag and stale User A AsyncStorage caches remain
      firstSession.unmount();
      const restartedSession = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restartedSession.result.current.loading).toBe(false));
      expect(restartedSession.result.current.isAuthenticated).toBe(false);

      // User B tries to sign in while storage cleanup still fails -> must block login!
      let blockedErr: Error | null = null;
      await act(async () => {
        try {
          await restartedSession.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          blockedErr = err;
        }
      });
      expect(blockedErr).toBeTruthy();
      expect(restartedSession.result.current.isAuthenticated).toBe(false);
      expect(restartedSession.result.current.user).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();

      // Restore working storage, retry User B login -> purges old User A caches + queues and succeeds
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemoveImpl);
      await act(async () => {
        await restartedSession.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
      });

      expect(restartedSession.result.current.isAuthenticated).toBe(true);
      expect(restartedSession.result.current.user).toEqual({ _id: 'user-b', name: 'Agent B' });
      expect(restartedSession.result.current.lastCacheCleanup?.success).toBe(true);
      expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
      expect(await AsyncStorage.getItem('@cache_contact_detail_ca')).toBeNull();
      expect(await getOfflineQueue()).toHaveLength(0);
      expect(await AsyncStorage.getItem('@samsung_recording_folder_uri')).toBe('content://rec/dir');
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBeNull();
    } finally {
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemoveImpl);
      warnSpy.mockRestore();
    }
  });

  it('refuses session restore in checkAuth on restart when pending cache cleanup flag is set and cleanup fails (M16-R2.26 WP3)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await storage.setItem('authToken', 'stale-jwt');
    await storage.setItem('refreshToken', 'stale-ref');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_DIRTY_KEY, '1');
    await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c-stale"}]');

    const prevGetAllKeysImpl = (AsyncStorage.getAllKeys as jest.Mock).getMockImplementation();
    (AsyncStorage.getAllKeys as jest.Mock).mockRejectedValueOnce(new Error('Storage offline'));

    try {
      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.token).toBeNull();
      expect(result.current.user).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('userData')).toBeNull();
    } finally {
      (AsyncStorage.getAllKeys as jest.Mock).mockImplementation(prevGetAllKeysImpl);
      warnSpy.mockRestore();
    }
  });

  it('does not silently swallow SecureStore dirty-marker write failure during logout and enforces dual-sentinel recovery across restart (M16-R2.27-P1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session1 = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(session1.result.current.loading).toBe(false));

    await act(async () => {
      await session1.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c-a"}]');
    });

    const prevSetStrict = storage.setItemStrict;
    const setStrictSpy = jest
      .spyOn(storage, 'setItemStrict')
      .mockImplementation(async (key: string, value: string, timeoutMs?: number) => {
        if (key === AUTH_CACHE_DIRTY_KEY) {
          throw new Error('SecureStore dirty-marker write failed');
        }
        return prevSetStrict(key, value, timeoutMs);
      });

    const prevMultiRemove = (AsyncStorage.multiRemove as jest.Mock).getMockImplementation();
    (AsyncStorage.multiRemove as jest.Mock).mockRejectedValue(new Error('AsyncStorage purge failed'));

    try {
      let logoutRes: any;
      await act(async () => {
        logoutRes = await session1.result.current.logout(true);
      });

      expect(logoutRes.success).toBe(false);
      expect(logoutRes.error).toContain('SecureStore dirty-marker write failed');
      expect(logoutRes.error).toContain('AsyncStorage purge failed');
      expect(session1.result.current.lastCacheCleanup?.success).toBe(false);
      // AsyncStorage fallback dirty sentinel survived even though SecureStore write failed
      expect(await AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY)).toBe('1');
      expect(await storage.getItem('authToken')).toBeNull();

      // App restarts while only AsyncStorage fallback dirty sentinel is present
      session1.unmount();
      setStrictSpy.mockRestore();

      const session2 = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(session2.result.current.loading).toBe(false));
      expect(session2.result.current.isAuthenticated).toBe(false);

      // Even if storage cleanup still fails on restart, login blocks via AUTH_ASYNC_DIRTY_KEY
      let blockedErr: Error | null = null;
      await act(async () => {
        try {
          await session2.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          blockedErr = err;
        }
      });
      expect(blockedErr).toBeTruthy();
      expect(session2.result.current.isAuthenticated).toBe(false);
      expect(await storage.getItem('authToken')).toBeNull();

      // Restore AsyncStorage -> next login purges stale cache and clears both sentinels
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemove);
      await act(async () => {
        await session2.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
      });
      expect(session2.result.current.isAuthenticated).toBe(true);
      expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
      expect(await AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY)).toBeNull();
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBeNull();
    } finally {
      setStrictSpy.mockRestore();
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemove);
      warnSpy.mockRestore();
    }
  });

  it('reports logout cleanup uncertainty when SecureStore deleteItemStrict fails and prevents unverified restore on restart (M16-R2.27-P1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session1 = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(session1.result.current.loading).toBe(false));

    await act(async () => {
      await session1.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@cache_lead_detail_l9', '{"lead":{"mobile":"9811111111"}}');
    });

    const prevDeleteStrict = storage.deleteItemStrict;
    const deleteStrictSpy = jest
      .spyOn(storage, 'deleteItemStrict')
      .mockImplementation(async (key: string, timeoutMs?: number) => {
        if (key === AUTH_CACHE_DIRTY_KEY || key === 'authToken') {
          throw new Error(`SecureStore delete failed for ${key}`);
        }
        return prevDeleteStrict(key, timeoutMs);
      });

    try {
      let logoutRes: any;
      await act(async () => {
        logoutRes = await session1.result.current.logout(true);
      });

      expect(logoutRes.success).toBe(false);
      expect(logoutRes.error).toContain('SecureStore delete failed for authToken');
      expect(session1.result.current.lastCacheCleanup?.success).toBe(false);
      expect(session1.result.current.isAuthenticated).toBe(false);
      // Dirty sentinel remains set so restart recovery cannot trust lingering authToken
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBe('1');
      expect(await AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY)).toBe('1');

      // Restore SecureStore deletes, simulate app restart with stale token still left behind -> checkAuth cleans and clears sentinels
      deleteStrictSpy.mockRestore();
      session1.unmount();

      const restarted = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restarted.result.current.loading).toBe(false));
      expect(await AsyncStorage.getItem('@cache_lead_detail_l9')).toBeNull();
      expect(await AsyncStorage.getItem(AUTH_ASYNC_DIRTY_KEY)).toBeNull();
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBeNull();
    } finally {
      deleteStrictSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('prevents unsafe session restoration or cross-account publication on combined SecureStore/AsyncStorage/credential failure across restart (M16-R2.27-P1 WP0)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session1 = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(session1.result.current.loading).toBe(false));

    await act(async () => {
      await session1.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      await AsyncStorage.setItem('@contacts_list_p1_s0', '[{"_id":"c-a","mobile":"9810011223"}]');
      await AsyncStorage.setItem('@cache_deal_detail_d1', '{"deal":{"amount":2500000}}');
      await AsyncStorage.setItem('app_theme_preference', 'dark');
    });

    const prevSetStrict = storage.setItemStrict;
    const setStrictSpy = jest
      .spyOn(storage, 'setItemStrict')
      .mockImplementation(async (key: string, value: string, timeoutMs?: number) => {
        if (key === AUTH_CACHE_DIRTY_KEY) {
          throw new Error('SecureStore dirty write failed');
        }
        return prevSetStrict(key, value, timeoutMs);
      });

    const prevDeleteStrict = storage.deleteItemStrict;
    const deleteStrictSpy = jest
      .spyOn(storage, 'deleteItemStrict')
      .mockImplementation(async (key: string, timeoutMs?: number) => {
        if (key === 'authToken' || key === 'refreshToken' || key === 'userData') {
          throw new Error(`Credential deletion failed for ${key}`);
        }
        return prevDeleteStrict(key, timeoutMs);
      });

    const prevAsyncSetItem = (AsyncStorage.setItem as jest.Mock).getMockImplementation();
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async (key: string, value: string) => {
      if (key === AUTH_ASYNC_DIRTY_KEY) {
        throw new Error('AsyncStorage dirty write failed');
      }
      if (prevAsyncSetItem) {
        return prevAsyncSetItem(key, value);
      }
      return undefined;
    });

    const prevMultiRemove = (AsyncStorage.multiRemove as jest.Mock).getMockImplementation();
    (AsyncStorage.multiRemove as jest.Mock).mockRejectedValue(new Error('AsyncStorage multiRemove failed'));

    try {
      let logoutRes: any;
      await act(async () => {
        logoutRes = await session1.result.current.logout(true);
      });

      expect(logoutRes.success).toBe(false);
      expect(logoutRes.error).toContain('SecureStore dirty write failed');
      expect(logoutRes.error).toContain('AsyncStorage dirty write failed');
      expect(logoutRes.error).toContain('Credential deletion failed for authToken');
      expect(logoutRes.error).toContain('AsyncStorage multiRemove failed');
      expect(session1.result.current.isAuthenticated).toBe(false);
      expect(session1.result.current.lastCacheCleanup?.success).toBe(false);

      // Even though SecureStore and AsyncStorage dirty writes and credential deletion all failed,
      // the 3rd filesystem dirty sentinel survived alongside lingering credentials/caches
      expect(mockFsFiles.get(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`)).toBe('1');
      expect(await storage.getItem('authToken')).toBe('jwt-a');

      // Restore AsyncStorage setItem & SecureStore writes, keep multiRemove broken on cold restart
      setStrictSpy.mockRestore();
      deleteStrictSpy.mockRestore();
      (AsyncStorage.setItem as jest.Mock).mockImplementation(prevAsyncSetItem);

      session1.unmount();
      const restarted = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restarted.result.current.loading).toBe(false));

      // checkAuth MUST block session restoration because fs sentinel is set and cache purge still fails
      expect(restarted.result.current.isAuthenticated).toBe(false);
      expect(restarted.result.current.token).toBeNull();
      expect(restarted.result.current.user).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('userData')).toBeNull();

      // Cross-account User B login MUST also be blocked while cleanup fails
      let crossErr: Error | null = null;
      await act(async () => {
        try {
          await restarted.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          crossErr = err;
        }
      });
      expect(crossErr).toBeTruthy();
      expect(restarted.result.current.isAuthenticated).toBe(false);
      expect(restarted.result.current.user).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await AsyncStorage.getItem('app_theme_preference')).toBe('dark');

      // Once AsyncStorage recovery works, User B can log in cleanly with all User A caches purged
      (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemove);
      await act(async () => {
        await restarted.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
      });
      expect(restarted.result.current.isAuthenticated).toBe(true);
      expect(restarted.result.current.user).toEqual({ _id: 'user-b', name: 'Agent B' });
      expect(await AsyncStorage.getItem('@contacts_list_p1_s0')).toBeNull();
      expect(await AsyncStorage.getItem('@cache_deal_detail_d1')).toBeNull();
      expect(await AsyncStorage.getItem('app_theme_preference')).toBe('dark');
      expect(mockFsFiles.has(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`)).toBe(false);
    } finally {
      setStrictSpy.mockRestore();
      deleteStrictSpy.mockRestore();
      if (prevAsyncSetItem) {
        (AsyncStorage.setItem as jest.Mock).mockImplementation(prevAsyncSetItem);
      }
      if (prevMultiRemove) {
        (AsyncStorage.multiRemove as jest.Mock).mockImplementation(prevMultiRemove);
      }
      warnSpy.mockRestore();
    }
  });

  it('provisions per-account DEK on login, shreds it on logout/switch, and blocks session publication if DEK activation fails (M16-R2.27-P1 WP3)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const { result, unmount } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // 1. Login A provisions DEK and publishes sessionGeneration
    await act(async () => {
      await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.sessionGeneration).toBeGreaterThan(0);
    expect(getActiveEncryptedCacheSessionInfo()?.userId).toBe('user-a');
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeTruthy();

    // 2. Switch A -> B destroys A's DEK and provisions B's DEK
    await act(async () => {
      await result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
    });
    expect(result.current.user).toEqual({ _id: 'user-b', name: 'Agent B' });
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeTruthy();
    expect(getActiveEncryptedCacheSessionInfo()?.userId).toBe('user-b');

    // 3. Failed DEK activation prevents publishing User A session on switch
    const activateSpy = jest
      .spyOn(EncryptedCacheService, 'activateSession')
      .mockRejectedValueOnce(new Error('CSPRNG unavailable'));

    let err: Error | null = null;
    await act(async () => {
      try {
        await result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
      } catch (e: any) {
        err = e;
      }
    });
    activateSpy.mockRestore();

    expect(err).toBeTruthy();
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.sessionGeneration).toBe(0);
    expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();

    // 4. Re-login B then logout shreds DEK cleanly
    await act(async () => {
      await result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
    });
    expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeTruthy();

    await act(async () => {
      const res = await result.current.logout();
      expect(res.success).toBe(true);
    });
    expect(result.current.sessionGeneration).toBe(0);
    expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();
    unmount();
  });

  it('reproduces partial credential write + failed delete rollback on login and blocks restoration across restart (M16-R2.27-P1.1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session1 = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(session1.result.current.loading).toBe(false));

    const prevSetStrict = storage.setItemStrict;
    const prevDeleteStrict = storage.deleteItemStrict;
    let failMode: 'refreshToken' | 'userData' = 'refreshToken';

    const setStrictSpy = jest
      .spyOn(storage, 'setItemStrict')
      .mockImplementation(async (key: string, value: string, timeoutMs?: number) => {
        if (key === failMode) {
          throw new Error(`SecureStore write failed for ${key}`);
        }
        return prevSetStrict(key, value, timeoutMs);
      });

    const deleteStrictSpy = jest
      .spyOn(storage, 'deleteItemStrict')
      .mockImplementation(async (key: string, timeoutMs?: number) => {
        if (
          key === 'authToken' ||
          key === 'refreshToken' ||
          key === 'userData' ||
          key === buildSecureDekStorageKey('user-b')
        ) {
          throw new Error(`SecureStore delete failed for ${key}`);
        }
        return prevDeleteStrict(key, timeoutMs);
      });

    try {
      let loginErr: Error | null = null;
      await act(async () => {
        try {
          await session1.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          loginErr = err;
        }
      });

      expect(loginErr).toBeTruthy();
      expect(session1.result.current.isAuthenticated).toBe(false);
      expect(session1.result.current.sessionGeneration).toBe(0);
      expect(session1.result.current.lastCacheCleanup?.success).toBe(false);
      expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
      // Partial token + DEK were left in SecureStore because rollback deletion failed
      expect(await storage.getItem('authToken')).toBe('jwt-b');
      expect(await storage.getItem('refreshToken')).toBeNull();
      expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeTruthy();
      // All three transaction sentinels remain armed
      expect(await storage.getItem(AUTH_CREDENTIAL_TX_KEY)).toBe('1');
      expect(await AsyncStorage.getItem(AUTH_ASYNC_TX_KEY)).toBe('1');
      expect(mockFsFiles.get(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`)).toBe('1');

      // Restore SecureStore deletes and simulate cold app restart -> checkAuth must NOT restore partial session
      deleteStrictSpy.mockRestore();
      setStrictSpy.mockRestore();
      session1.unmount();

      const restarted = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restarted.result.current.loading).toBe(false));

      expect(restarted.result.current.isAuthenticated).toBe(false);
      expect(restarted.result.current.user).toBeNull();
      expect(restarted.result.current.sessionGeneration).toBe(0);
      expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('refreshToken')).toBeNull();
      expect(await storage.getItem('userData')).toBeNull();
      expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();
      expect(await storage.getItem(AUTH_CREDENTIAL_TX_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(AUTH_ASYNC_TX_KEY)).toBeNull();
      expect(mockFsFiles.has(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`)).toBe(false);
      restarted.unmount();

      // Also verify failure when userData write fails after authToken + refreshToken succeed
      failMode = 'userData';
      const setStrictSpy2 = jest
        .spyOn(storage, 'setItemStrict')
        .mockImplementation(async (key: string, value: string, timeoutMs?: number) => {
          if (key === failMode) {
            throw new Error(`SecureStore write failed for ${key}`);
          }
          return prevSetStrict(key, value, timeoutMs);
        });
      const deleteStrictSpy2 = jest
        .spyOn(storage, 'deleteItemStrict')
        .mockImplementation(async (key: string, timeoutMs?: number) => {
          if (
            key === 'authToken' ||
            key === 'refreshToken' ||
            key === buildSecureDekStorageKey('user-b')
          ) {
            throw new Error(`SecureStore delete failed for ${key}`);
          }
          return prevDeleteStrict(key, timeoutMs);
        });

      const session2 = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(session2.result.current.loading).toBe(false));

      let userDataErr: Error | null = null;
      await act(async () => {
        try {
          await session2.result.current.login('jwt-b2', 'ref-b2', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          userDataErr = err;
        }
      });
      expect(userDataErr).toBeTruthy();
      expect(await storage.getItem('authToken')).toBe('jwt-b2');
      expect(await storage.getItem('refreshToken')).toBe('ref-b2');
      expect(await storage.getItem('userData')).toBeNull();

      deleteStrictSpy2.mockRestore();
      setStrictSpy2.mockRestore();
      session2.unmount();

      const restarted2 = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restarted2.result.current.loading).toBe(false));
      expect(restarted2.result.current.isAuthenticated).toBe(false);
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('refreshToken')).toBeNull();
      expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();
      expect(await storage.getItem(AUTH_CREDENTIAL_TX_KEY)).toBeNull();
      restarted2.unmount();
    } finally {
      setStrictSpy.mockRestore();
      deleteStrictSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('keeps tx sentinels armed if restart recovery deletion fails and stays logged out until recovery succeeds (M16-R2.27-P1.1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // Seed partial credentials + armed tx sentinel from an interrupted login
    await storage.setItem('authToken', 'partial-jwt');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await storage.setItem(AUTH_CREDENTIAL_TX_KEY, '1');
    await AsyncStorage.setItem(AUTH_ASYNC_TX_KEY, '1');
    mockFsFiles.set(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`, '1');

    const prevDeleteStrict = storage.deleteItemStrict;
    const deleteStrictSpy = jest
      .spyOn(storage, 'deleteItemStrict')
      .mockImplementation(async (key: string, timeoutMs?: number) => {
        if (key === 'authToken') {
          throw new Error('SecureStore delete timeout on restart');
        }
        return prevDeleteStrict(key, timeoutMs);
      });

    try {
      const restartedFail = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restartedFail.result.current.loading).toBe(false));

      expect(restartedFail.result.current.isAuthenticated).toBe(false);
      expect(restartedFail.result.current.sessionGeneration).toBe(0);
      expect(restartedFail.result.current.lastCacheCleanup?.success).toBe(false);
      // Sentinels stay armed because strict cleanup did not succeed
      expect(await storage.getItem(AUTH_CREDENTIAL_TX_KEY)).toBe('1');
      expect(await AsyncStorage.getItem(AUTH_ASYNC_TX_KEY)).toBe('1');
      expect(mockFsFiles.get(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`)).toBe('1');
      restartedFail.unmount();

      // Now restore SecureStore deletes -> next restart cleanly scrubs partial state and clears tx sentinels
      deleteStrictSpy.mockRestore();
      const restartedOk = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => expect(restartedOk.result.current.loading).toBe(false));

      expect(restartedOk.result.current.isAuthenticated).toBe(false);
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('userData')).toBeNull();
      expect(await storage.getItem(AUTH_CREDENTIAL_TX_KEY)).toBeNull();
      expect(await AsyncStorage.getItem(AUTH_ASYNC_TX_KEY)).toBeNull();
      expect(mockFsFiles.has(`file:///mock-docs/${AUTH_FS_TX_FILENAME}`)).toBe(false);
      restartedOk.unmount();
    } finally {
      deleteStrictSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('fails closed before writing any credential or clearing dirty sentinels if arming transaction sentinels fails on login (M16-R2.27-P1.1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(session.result.current.loading).toBe(false));

    await act(async () => {
      await session.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });

    const prevSetStrict = storage.setItemStrict;
    const setStrictSpy = jest
      .spyOn(storage, 'setItemStrict')
      .mockImplementation(async (key: string, value: string, timeoutMs?: number) => {
        if (key === AUTH_CREDENTIAL_TX_KEY) {
          throw new Error('SecureStore tx sentinel write failed');
        }
        return prevSetStrict(key, value, timeoutMs);
      });

    try {
      let txErr: Error | null = null;
      await act(async () => {
        try {
          await session.result.current.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
        } catch (err: any) {
          txErr = err;
        }
      });

      expect(txErr).toBeTruthy();
      expect(session.result.current.isAuthenticated).toBe(false);
      expect(session.result.current.sessionGeneration).toBe(0);
      expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
      expect(await storage.getItem('authToken')).toBeNull();
      expect(await storage.getItem('refreshToken')).toBeNull();
      expect(await storage.getItem('userData')).toBeNull();
      expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBe('1');
      expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();
      session.unmount();
    } finally {
      setStrictSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('cleans orphaned refreshToken/userData without authToken on restart (M16-R2.27-P1.1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // Simulate orphaned partial state without authToken and even without explicit tx sentinel
    await storage.setItem('refreshToken', 'orphan-refresh');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await EncryptedCacheService.activateSession('user-a');

    const restarted = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(restarted.result.current.loading).toBe(false));

    expect(restarted.result.current.isAuthenticated).toBe(false);
    expect(restarted.result.current.sessionGeneration).toBe(0);
    expect(getActiveEncryptedCacheSessionInfo()).toBeNull();
    expect(await storage.getItem('refreshToken')).toBeNull();
    expect(await storage.getItem('userData')).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeNull();
    warnSpy.mockRestore();
    restarted.unmount();
  });

  it('blocks session restore and scrubs caches on cold restart if AUTH_CACHE_OWNER_KEY mismatches userData, without backfilling missing owner (M16-R2.28.1 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // Case A: Mismatched owner ('user-b') vs persisted userData ('user-a')
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-b');
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '1', lookup_value: 'Leaked B' }]));
    await EncryptedCacheService.activateSession('user-b');

    const mismatchRestart = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(mismatchRestart.result.current.loading).toBe(false));

    expect(mismatchRestart.result.current.isAuthenticated).toBe(false);
    expect(mismatchRestart.result.current.sessionGeneration).toBe(0);
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-b'))).toBeNull();
    expect(await storage.getItem(AUTH_CACHE_OWNER_KEY)).toBeNull();
    expect(await storage.getItem('authToken')).toBeNull();
    mismatchRestart.unmount();

    // Case B: Missing AUTH_CACHE_OWNER_KEY (pre-ownership upgrade) restores user without backfilling AUTH_CACHE_OWNER_KEY
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));

    const upgradeRestart = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(upgradeRestart.result.current.loading).toBe(false));

    expect(upgradeRestart.result.current.isAuthenticated).toBe(true);
    expect(await storage.getItem(AUTH_CACHE_OWNER_KEY)).toBeNull();
    warnSpy.mockRestore();
    upgradeRestart.unmount();
  });

  it('blocks session restore in checkAuth and enforces strict isolation in login on malformed sentinels (M16-R2.29 WP1)', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { success: false } });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // 1. Malformed SecureStore dirty sentinel on cold restart blocks session restore and scrubs cache
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await storage.setItem(AUTH_CACHE_DIRTY_KEY, '0');
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: '1', lookup_value: 'Stale' }]));

    const malformedDirty = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(malformedDirty.result.current.loading).toBe(false));
    expect(malformedDirty.result.current.isAuthenticated).toBe(false);
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await storage.getItem(AUTH_CACHE_DIRTY_KEY)).toBeNull();
    malformedDirty.unmount();

    // 2. Malformed AsyncStorage tx sentinel on cold restart blocks session restore
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await AsyncStorage.setItem(AUTH_ASYNC_TX_KEY, 'corrupt');

    const malformedTx = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(malformedTx.result.current.loading).toBe(false));
    expect(malformedTx.result.current.isAuthenticated).toBe(false);
    expect(await storage.getItem('authToken')).toBeNull();
    expect(await AsyncStorage.getItem(AUTH_ASYNC_TX_KEY)).toBeNull();
    malformedTx.unmount();

    // 3. Malformed FS dirty sentinel triggers strict isolation & cache purge during login
    await AsyncStorage.setItem('@cache_leads', JSON.stringify([{ _id: 'l-stale' }]));
    mockFsFiles.set(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`, 'false');

    const loginSession = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(loginSession.result.current.loading).toBe(false));
    // checkAuth already scrubbed malformed FS dirty sentinel on mount; test direct malformed sentinel before login()
    await AsyncStorage.setItem('@cache_leads', JSON.stringify([{ _id: 'l-stale-2' }]));
    mockFsFiles.set(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`, '0');
    await act(async () => {
      await loginSession.result.current.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });
    expect(loginSession.result.current.isAuthenticated).toBe(true);
    expect(await AsyncStorage.getItem('@cache_leads')).toBeNull();
    expect(mockFsFiles.has(`file:///mock-docs/${AUTH_FS_DIRTY_FILENAME}`)).toBe(false);
    loginSession.unmount();
    warnSpy.mockRestore();
  });
});
