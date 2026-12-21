import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from '../AuthContext';
import { storage } from '@/services/storage';
import api from '@/services/api';
import {
  enqueueOfflineMutation,
  getOfflineQueue,
  SECURE_QUEUE_INDEX_KEY,
} from '@/services/offlineQueue.service';
import jarvisService, { JARVIS_SECURE_INDEX_KEY } from '@/services/jarvis.service';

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
});
