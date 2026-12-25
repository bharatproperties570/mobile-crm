import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CALL_MONITOR_PROMPTED_KEY, ensurePhoneStatePermission } from '../CallMonitor';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

jest.mock('@/services/leads.service', () => ({
  getLeads: jest.fn(),
}));

jest.mock('@/services/CallSyncService', () => ({
  __esModule: true,
  default: { syncLogs: jest.fn() },
}));

describe('CallMonitor Android Phone State Permission Guard', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'android';
  });

  afterAll(() => {
    (Platform as any).OS = originalOs;
  });

  it('returns true immediately without prompting when READ_PHONE_STATE is already granted', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValueOnce(true);
    const reqSpy = jest.spyOn(PermissionsAndroid, 'request');

    const ok = await ensurePhoneStatePermission(false);
    expect(ok).toBe(true);
    expect(reqSpy).not.toHaveBeenCalled();
  });

  it('prompts at most once automatically and remembers dismissal across launches', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    const reqSpy = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);

    const firstAttempt = await ensurePhoneStatePermission(false);
    expect(firstAttempt).toBe(false);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(CALL_MONITOR_PROMPTED_KEY, 'true');
    expect(reqSpy).toHaveBeenCalledTimes(1);

    // Second launch: already prompted -> does NOT spam dialog again
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');
    const secondAttempt = await ensurePhoneStatePermission(false);
    expect(secondAttempt).toBe(false);
    expect(reqSpy).toHaveBeenCalledTimes(1);

    // Explicit user opt-in (forcePrompt = true) re-prompts cleanly
    reqSpy.mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
    const forcedAttempt = await ensurePhoneStatePermission(true);
    expect(forcedAttempt).toBe(true);
    expect(reqSpy).toHaveBeenCalledTimes(2);
  });
});
