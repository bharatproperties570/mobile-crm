import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useOfflineSync } from '../useOfflineSync';
import api from '../../services/api';
import {
  clearOfflineQueue,
  OFFLINE_QUEUE_STORAGE_KEY,
} from '../../services/offlineQueue.service';

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { _id: 'caller-1', role: { name: 'Caller' } },
  }),
}));

jest.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    request: jest.fn(),
  },
}));

describe('useOfflineSync — General CRM Queue Visibility & Control (M16-R2.5)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await clearOfflineQueue();
  });

  it('surfaces accurate pending, failed, conflict, and capacity status for general CRM users and supports manual sync & conflict clearing', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });

    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'crm_p1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Pending call' },
          idempotencyKey: 'hook-p-1',
          createdAt: nowIso,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'crm_f1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Failed call' },
          idempotencyKey: 'hook-f-1',
          createdAt: nowIso,
          attempts: 5,
          status: 'failed',
        },
        {
          id: 'crm_c1',
          method: 'PUT',
          url: '/activities/1',
          payload: { status: 'Completed' },
          idempotencyKey: 'hook-c-1',
          createdAt: nowIso,
          attempts: 1,
          status: 'conflict',
        },
      ])
    );

    const { result } = renderHook(() => useOfflineSync());

    await waitFor(() => {
      expect(result.current.pendingCount).toBe(1);
      expect(result.current.failedCount).toBe(1);
      expect(result.current.conflictCount).toBe(1);
    });
    expect(result.current.migrationStatus).toBe('ok');
    expect(result.current.migrationError).toBeNull();
    expect(result.current.capacityExceeded).toBe(false);

    (api.request as jest.Mock).mockResolvedValueOnce({ data: { success: true } });
    let flushSummary: any = null;
    await act(async () => {
      flushSummary = await result.current.syncNow();
    });

    expect(flushSummary).toEqual({
      synced: 1,
      conflicts: 0,
      failed: 0,
      remaining: 2,
      abortedForAuth: false,
    });

    await waitFor(() => {
      expect(result.current.pendingCount).toBe(0);
      expect(result.current.failedCount).toBe(1);
      expect(result.current.conflictCount).toBe(1);
    });

    await act(async () => {
      await result.current.clearConflicts();
    });

    await waitFor(() => {
      expect(result.current.conflictCount).toBe(0);
      expect(result.current.failedCount).toBe(1);
    });
  });

  it('surfaces blocked migration/corruption error cleanly when SecureStore persistence fails', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });

    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'crm_err_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Pending failure test' },
          idempotencyKey: 'hook-err-1',
          createdAt: new Date().toISOString(),
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
    (SecureStore.setItemAsync as jest.Mock).mockRejectedValue(new Error('Keystore locked'));

    try {
      const { result } = renderHook(() => useOfflineSync());

      await waitFor(() => {
        expect(result.current.migrationStatus).toBe('blocked');
        expect(result.current.migrationError).toMatch(/Offline queue migration failed/i);
      });
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
    }
  });
});
