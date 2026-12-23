import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, clearUserAsyncCaches, useAuth } from '../AuthContext';
import { storage } from '@/services/storage';
import api from '@/services/api';
import {
  enqueueOfflineMutation,
  getOfflineQueue,
  SECURE_QUEUE_INDEX_KEY,
} from '@/services/offlineQueue.service';
import jarvisService, { JARVIS_SECURE_INDEX_KEY } from '@/services/jarvis.service';
import { PermissionsAndroid, Platform } from 'react-native';
import CallSyncService, { buildCallSyncCursorKey, LEGACY_GLOBAL_CALL_SYNC_KEY } from '@/services/CallSyncService';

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
});
