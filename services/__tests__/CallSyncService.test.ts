import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import CallSyncService, {
  CALL_SYNC_PERMISSION_PROMPTED_KEY,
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

async function signInTestUser(userId: string, name = userId, token = makeUnsignedJwt(userId)) {
  CallSyncService.setLogoutInProgress(false);
  await SecureStore.setItemAsync('authToken', token);
  await SecureStore.setItemAsync('userData', JSON.stringify({ _id: userId, name }));
  CallSyncService.setActiveUserId(userId);
}

describe('CallSyncService Telephony Reliability, Account Isolation & In-Flight Safety (M7 / M16-R2.19 / M16-R2.19.1)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockLoad.mockReset();
    (Platform as any).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    } as any);

    CallSyncService.setLogoutInProgress(false);
    CallSyncService.setActiveUserId(null);
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('refreshToken');
    await SecureStore.deleteItemAsync('userData');
    await AsyncStorage.removeItem(CALL_SYNC_PERMISSION_PROMPTED_KEY);
    await SecureStore.deleteItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY);
    await SecureStore.deleteItemAsync(buildCallSyncCursorKey('user-a'));
    await SecureStore.deleteItemAsync(buildCallSyncCursorKey('user-b'));
  });

  it('fails closed when no authenticated session or authToken is present (even if stale userData exists)', async () => {
    const resEmpty = await CallSyncService.syncLogs();
    expect(resEmpty.success).toBe(false);
    expect(resEmpty.error).toMatch(/Authentication required/);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();

    // Stale userData alone without authToken must also fail closed
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Alpha' }));
    const resNoToken = await CallSyncService.syncLogs();
    expect(resNoToken.success).toBe(false);
    expect(resNoToken.error).toMatch(/Authentication required/);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('fails closed when userData is stale relative to JWT authToken', async () => {
    await SecureStore.setItemAsync('authToken', makeUnsignedJwt('user-b'));
    await SecureStore.setItemAsync('userData', JSON.stringify({ _id: 'user-a', name: 'Stale Alpha' }));

    const res = await CallSyncService.syncLogs();
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Session identity mismatch/);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBeNull();
  });

  it('filters calls strictly after the active user cursor and deduplicates duplicates', async () => {
    await signInTestUser('user-a', 'Alpha');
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
    expect(api.post).toHaveBeenCalledWith(
      '/activities/mobile-sync',
      {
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
      },
      expect.objectContaining({
        signal: expect.anything(),
        _expectedSessionUserId: 'user-a',
      })
    );

    expect(await SecureStore.getItemAsync(cursorKeyA)).toBe('1500');
    expect(await SecureStore.getItemAsync(LEGACY_GLOBAL_CALL_SYNC_KEY)).toBeNull();
  });

  it('always releases sync lock and preserves cursor on backend error so unsynced calls retry cleanly', async () => {
    await signInTestUser('user-a', 'Alpha');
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
    await signInTestUser('user-b', 'Beta');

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
    await signInTestUser('user-a', 'Alpha');
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9800000001', dateTime: '5000', duration: '15', type: 'OUTGOING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const resA = await CallSyncService.syncLogs();
    expect(resA.success).toBe(true);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('5000');

    await CallSyncService.clearSyncCursor('user-a');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();

    await signInTestUser('user-b', 'Beta');
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9800000002', dateTime: '3000', duration: '25', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });

    const resB = await CallSyncService.syncLogs();
    expect(resB.success).toBe(true);
    expect(resB.count).toBe(1);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('3000');

    await signInTestUser('user-a', 'Alpha');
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

  it('aborts Account A sync safely when switching to Account B while permissions or native call-log loading is pending', async () => {
    // Sub-case 1: switch while PermissionsAndroid.requestMultiple is pending
    await signInTestUser('user-a', 'Alpha');
    const permDeferred = createDeferred<Record<string, string>>();
    const permStarted = createDeferred<void>();
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockImplementationOnce(() => {
      permStarted.resolve();
      return permDeferred.promise as any;
    });

    const syncAPerm = CallSyncService.syncLogs();
    await permStarted.promise;
    await signInTestUser('user-b', 'Beta');
    permDeferred.resolve({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    });

    const permRes = await syncAPerm;
    expect(permRes.success).toBe(false);
    expect(permRes.error).toMatch(/Session changed during sync/);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();

    // Sub-case 2: switch to B while callLogModule.load(100) is pending
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.GRANTED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.GRANTED,
    } as any);
    await signInTestUser('user-a', 'Alpha');
    await SecureStore.setItemAsync(buildCallSyncCursorKey('user-a'), '1000');
    await SecureStore.setItemAsync(buildCallSyncCursorKey('user-b'), '4000');

    const loadDeferred = createDeferred<any[]>();
    mockLoad.mockReturnValueOnce(loadDeferred.promise);

    const syncALoad = CallSyncService.syncLogs();
    // Yield so syncLogs reaches callLogModule.load(100)
    await new Promise((r) => setTimeout(r, 10));

    await signInTestUser('user-b', 'Beta');
    loadDeferred.resolve([
      { phoneNumber: '9876500000', dateTime: '9000', duration: '30', type: 'OUTGOING' },
    ]);

    const loadRes = await syncALoad;
    expect(loadRes.success).toBe(false);
    expect(loadRes.error).toMatch(/Session changed during sync/);
    // Critical: Account A must NOT dispatch API request with Account B's token!
    expect(api.post).not.toHaveBeenCalled();
    // Neither cursor is modified by the aborted sync
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('1000');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('4000');

    // Account B can still run its own sync cleanly afterward
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9876500001', dateTime: '4500', duration: '15', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });
    const syncB = await CallSyncService.syncLogs();
    expect(syncB.success).toBe(true);
    expect(syncB.count).toBe(1);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('4500');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('1000');
  });

  it('aborts in-flight API sync when switching to Account B, never advancing A or overwriting B cursor', async () => {
    await signInTestUser('user-a', 'Alpha');
    await SecureStore.setItemAsync(buildCallSyncCursorKey('user-a'), '1000');
    await SecureStore.setItemAsync(buildCallSyncCursorKey('user-b'), '4000');

    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9811112222', dateTime: '8888', duration: '40', type: 'OUTGOING' },
    ]);

    const apiDeferred = createDeferred<any>();
    let capturedSignal: AbortSignal | undefined;
    (api.post as jest.Mock).mockImplementationOnce((_url, _body, config) => {
      capturedSignal = config?.signal;
      return apiDeferred.promise;
    });

    const syncA = CallSyncService.syncLogs();
    await new Promise((r) => setTimeout(r, 15));
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    // Switch to Account B while Account A's API call is in flight
    await signInTestUser('user-b', 'Beta');
    expect(capturedSignal?.aborted).toBe(true);

    // Account B runs its own sync immediately without waiting for A's stale HTTP promise
    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9822223333', dateTime: '4200', duration: '20', type: 'INCOMING' },
    ]);
    (api.post as jest.Mock).mockResolvedValueOnce({ data: { success: true, pendingResolutions: [] } });
    const syncB = await CallSyncService.syncLogs();
    expect(syncB.success).toBe(true);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('4200');

    // Stale Account A HTTP call later resolves (simulating an adapter without signal cancellation)
    apiDeferred.resolve({
      data: { success: true, pendingResolutions: [{ activityId: 'act-stale' }] },
      config: {
        _expectedSessionUserId: 'user-a',
        headers: { Authorization: `Bearer ${makeUnsignedJwt('user-a')}` },
      },
    });

    const staleResA = await syncA;
    expect(staleResA.success).toBe(false);
    expect(staleResA.error).toMatch(/Session changed during sync/);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('1000');
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-b'))).toBe('4200');
  });

  it('aborts in-flight sync on logout without resurrecting cleared cursor', async () => {
    await signInTestUser('user-a', 'Alpha');
    await SecureStore.setItemAsync(buildCallSyncCursorKey('user-a'), '1000');

    mockLoad.mockResolvedValueOnce([
      { phoneNumber: '9811113333', dateTime: '7777', duration: '22', type: 'INCOMING' },
    ]);

    const apiDeferred = createDeferred<any>();
    let capturedSignal: AbortSignal | undefined;
    (api.post as jest.Mock).mockImplementationOnce((_url, _body, config) => {
      capturedSignal = config?.signal;
      return apiDeferred.promise;
    });

    const syncPromise = CallSyncService.syncLogs();
    await new Promise((r) => setTimeout(r, 15));
    expect(capturedSignal?.aborted).toBe(false);

    // Logout mid-flight
    await CallSyncService.clearSyncCursor('user-a');
    await SecureStore.deleteItemAsync('authToken');
    await SecureStore.deleteItemAsync('userData');
    expect(capturedSignal?.aborted).toBe(true);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();

    // Even if server responds 200 afterward, cursor must stay deleted
    apiDeferred.resolve({ data: { success: true, pendingResolutions: [] } });
    const res = await syncPromise;
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Session changed during sync/);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();
  });

  it('rejects response when API request carried another user token or lacked Authorization header, while allowing same-user refresh', async () => {
    await signInTestUser('user-a', 'Alpha', makeUnsignedJwt('user-a', 'v1'));
    mockLoad.mockResolvedValue([
      { phoneNumber: '9811114444', dateTime: '6100', duration: '18', type: 'OUTGOING' },
    ]);

    // Case 1: response config shows request carried user-b JWT -> reject & preserve cursor
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true },
      config: {
        _expectedSessionUserId: 'user-a',
        headers: { Authorization: `Bearer ${makeUnsignedJwt('user-b')}` },
      },
    });
    const wrongTokenRes = await CallSyncService.syncLogs();
    expect(wrongTokenRes.success).toBe(false);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();

    // Case 2: response config carried no Authorization header -> reject
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true },
      config: {
        _expectedSessionUserId: 'user-a',
        headers: {},
      },
    });
    const unauthRes = await CallSyncService.syncLogs();
    expect(unauthRes.success).toBe(false);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBeNull();

    // Case 3: same-user silent token refresh during API call succeeds cleanly
    const apiDeferred = createDeferred<any>();
    (api.post as jest.Mock).mockReturnValueOnce(apiDeferred.promise);
    const refreshSync = CallSyncService.syncLogs();
    await new Promise((r) => setTimeout(r, 15));

    const refreshedTokenA = makeUnsignedJwt('user-a', 'v2');
    await SecureStore.setItemAsync('authToken', refreshedTokenA);
    apiDeferred.resolve({
      data: { success: true, pendingResolutions: [] },
      config: {
        _expectedSessionUserId: 'user-a',
        headers: { Authorization: `Bearer ${refreshedTokenA}` },
      },
    });

    const refreshedRes = await refreshSync;
    expect(refreshedRes.success).toBe(true);
    expect(refreshedRes.count).toBe(1);
    expect(await SecureStore.getItemAsync(buildCallSyncCursorKey('user-a'))).toBe('6100');
  });

  it('skips repeated Android permission prompts after decline while honoring already-granted permissions', async () => {
    const checkSpy = jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const reqMultipleSpy = jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValueOnce({
      'android.permission.READ_CALL_LOG': PermissionsAndroid.RESULTS.DENIED,
      'android.permission.READ_PHONE_STATE': PermissionsAndroid.RESULTS.DENIED,
    } as any);

    // First automatic check prompts once and records dismissal
    expect(await CallSyncService.requestPermissions(false)).toBe(false);
    expect(reqMultipleSpy).toHaveBeenCalledTimes(1);

    // Second automatic check must NOT re-prompt
    expect(await CallSyncService.requestPermissions(false)).toBe(false);
    expect(reqMultipleSpy).toHaveBeenCalledTimes(1);

    // When OS permissions are already granted, returns true without requesting again
    checkSpy.mockResolvedValue(true);
    expect(await CallSyncService.requestPermissions(false)).toBe(true);
    expect(reqMultipleSpy).toHaveBeenCalledTimes(1);
  });
});
