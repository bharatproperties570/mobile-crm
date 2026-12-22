import { PermissionsAndroid, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import CallSyncService, {
  LEGACY_GLOBAL_CALL_SYNC_KEY,
  buildCallSyncCursorKey,
} from '../CallSyncService';

const mockLoad = jest.fn();

jest.mock('react-native-call-log', () => ({
  __esModule: true,
  default: {
    load: (...args: any[]) => mockLoad(...args),
  },
}));

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

describe('CallSyncService Telephony Reliability, Account Isolation & Deduplication (M7 / M16-R2.19)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockLoad.mockReset();
    (Platform as any).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    } as any);

    CallSyncService.setActiveUserId(null);
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('refreshToken');
    await SecureStore.deleteItemAsync('userData');
    await SecureStore.deleteItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY);
    await SecureStore.deleteItemAsync(buildCallSyncCursorKey('user-a'));
    await SecureStore.deleteItemAsync(buildCallSyncCursorKey('user-b'));
  });

  it('fails closed when no authenticated user session is present', async () => {
    const res = await CallSyncService.syncLogs();
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Authentication required/);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('filters calls strictly after the active user cursor and deduplicates duplicates', async () => {
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Alpha' }));
    const cursorKeyA = buildCallSyncCursorKey('user-a');
    await SecureStore.setItemAsync(cursorKeyA, '1000');

    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9876543210', dateTime: '900', duration: '12', type: 'INCOMING' }, // older -> skip
      { phoneNumber: '9876543210', dateTime: '1500', duration: '45', type: 'outgoing', name: 'Asha' },
      { phoneNumber: '9876543210', dateTime: '1500', duration: '45', type: 'outgoing', name: 'Asha' }, // dup -> skip
    ]);

    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, pendingResolutions: [] },
    });

    const res = await CallSyncService.syncLogs();
    expect(res.success).toBe(true);
    expect(res.count).toBe(1);
    expect(api.post).toHaveBeenCalledWith('/activities/mobile-sync', {
      calls: [
        {
          id: '9876543210_1500',
          number: '9876543210',
          type: 'OUTGOING',
          duration: 45,
          timestamp: 1500,
          name: 'Asha',
        },
      ],
      messages: [],
    });

    expect(await SecureStore.getItemAsync(cursorKeyA)).toBe('1500');
    expect(await SecureStore.getItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY)).toBeNull();
  });

  it('always releases isSyncing lock and preserves cursor on backend error so unsynced calls retry cleanly', async () => {
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Alpha' }));
    const cursorKeyA = buildCallSyncCursorKey('user-a');

    mockLoad.mockResolvedValue([
      { phoneNumber: '9999999999', dateTime: '2000', duration: '10', type: 'MISSED' },
    ]);

    (api.post as jest.Mock)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const failRes = await CallSyncService.syncLogs();
    expect(failRes.success).toBe(false);
    expect(await SecureStore.getItemAsync(cursorKeyA)).toBeNull();

    const retryRes = await CallSyncService.syncLogs();
    expect(retryRes.success).toBe(true);
    expect(retryRes.count).toBe(1);
    expect(await SecureStore.getItemAsync(cursorKeyA)).toBe('2000');
  });

  it('does NOT transfer legacy global last_call_sync_ts cursor to a user and retires it safely', async () => {
    await SecureStore.setItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY, '9999999');
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-b', name: 'Beta' }));

    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9811111111', dateTime: '2500', duration: '20', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, pendingResolutions: [] },
    });

    const res = await CallSyncService.syncLogs();
    expect(res.success).toBe(true);
    expect(res.count).toBe(1);
    expect(await SecureStore.getItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY)).toBeNull();
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('2500');
  });

  it('isolates sync cursors across Account A -> logout -> Account B and direct account switch', async () => {
    // 1. Account A syncs call at ts=5000
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Alpha' }));
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9800000001', dateTime: '5000', duration: '15', type: 'OUTGOING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const resA = await CallSyncService.syncLogs();
    expect(resA.success).toBe(true);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('5000');

    // 2. Logout clears Account A's cursor; Account B logs in and still receives call at ts=3000 (<5000)
    await CallSyncService.clearSyncCursor('user-a');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();

    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-b', name: 'Beta' }));
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9800000002', dateTime: '3000', duration: '25', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const resB = await CallSyncService.syncLogs();
    expect(resB.success).toBe(true);
    expect(resB.count).toBe(1);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('3000');

    // 3. Switching back to user-a while user-b cursor stays in storage never reuses user-b's cursor
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Alpha' }));
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9800000003', dateTime: '2000', duration: '10', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const resA2 = await CallSyncService.syncLogs();
    expect(resA2.success).toBe(true);
    expect(resA2.count).toBe(1);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('2000');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('3000');
  });
});
