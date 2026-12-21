import { PermissionsAndroid, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import CallSyncService from '../CallSyncService';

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

describe('CallSyncService Telephony Reliability & Deduplication (M7)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (Platform as any).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    } as any);
    await SecureStore.deleteItemAsync('last_call_sync_ts');
  });

  it('filters calls strictly after last_call_sync_ts and deduplicates duplicates', async () => {
    await SecureStore.setItemAsync('last_call_sync_ts', '1000');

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

    expect(await SecureStore.getItemAsync('last_call_sync_ts')).toBe('1500');
  });

  it('always releases isSyncing lock on backend error so subsequent syncs succeed', async () => {
    mockLoad.mockResolvedValue([
      { phoneNumber: '9999999999', dateTime: '2000', duration: '10', type: 'MISSED' },
    ]);

    (api.post as jest.Mock)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const failRes = await CallSyncService.syncLogs();
    expect(failRes.success).toBe(false);

    const retryRes = await CallSyncService.syncLogs();
    expect(retryRes.success).toBe(true);
    expect(retryRes.count).toBe(1);
  });
});
