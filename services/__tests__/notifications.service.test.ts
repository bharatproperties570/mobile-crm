import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import api from '@/services/api';
import {
  PUSH_PREF_STORAGE_KEY,
  PUSH_TOKEN_STORAGE_KEY,
  getPushNotificationPreference,
  registerDeviceForPushNotifications,
  scheduleActivityReminder,
  setPushNotificationPreference,
  syncPushPreferenceToServer,
  unregisterDeviceForPushNotifications,
} from '../notifications.service';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(undefined),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 'ExponentPushToken[test-123]' }),
  scheduleNotificationAsync: jest.fn().mockResolvedValue('notif-id'),
  cancelAllScheduledNotificationsAsync: jest.fn().mockResolvedValue(undefined),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { HIGH: 4 },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: null,
    expoConfig: { extra: { eas: { projectId: '8a273a2e-193d-4d23-86b9-3e41ba6c398a' } } },
  },
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    post: jest.fn().mockResolvedValue({ data: { success: true } }),
    put: jest.fn().mockResolvedValue({ data: { success: true } }),
    delete: jest.fn().mockResolvedValue({ data: { success: true } }),
  },
}));

describe('notifications.service — Real Push Preference & Device Token Lifecycle', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('defaults push preference to true and respects persisted false', async () => {
    expect(await getPushNotificationPreference()).toBe(true);
    await setPushNotificationPreference(false);
    expect(await getPushNotificationPreference()).toBe(false);
    expect(await AsyncStorage.getItem(PUSH_PREF_STORAGE_KEY)).toBe('false');
  });

  it('registers Expo push token when enabled, caches token, and skips when disabled', async () => {
    const tok = await registerDeviceForPushNotifications();
    expect(tok).toBe('ExponentPushToken[test-123]');
    expect(api.post).toHaveBeenCalledWith('/auth/register-device', {
      token: 'ExponentPushToken[test-123]',
      platform: expect.any(String),
    });
    expect(await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)).toBe('ExponentPushToken[test-123]');

    jest.clearAllMocks();
    await setPushNotificationPreference(false);
    const skipped = await registerDeviceForPushNotifications();
    expect(skipped).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('unregisters device token, cancels scheduled reminders, and prevents scheduling when disabled', async () => {
    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, 'ExponentPushToken[saved-tok]');
    const ok = await unregisterDeviceForPushNotifications();
    expect(ok).toBe(true);
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith('/auth/register-device', {
      data: { token: 'ExponentPushToken[saved-tok]' },
    });
    expect(await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)).toBeNull();

    await setPushNotificationPreference(false);
    const scheduled = await scheduleActivityReminder({
      _id: 'a1',
      type: 'Call',
      subject: 'Follow up',
      dueDate: '2099-01-01',
      dueTime: '12:00',
    });
    expect(scheduled).toBe(false);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('syncs push opt-in/opt-out preference to /auth/profile', async () => {
    const ok = await syncPushPreferenceToServer(false);
    expect(ok).toBe(true);
    expect(api.put).toHaveBeenCalledWith('/auth/profile', {
      notifications: { push: false },
    });
  });
});
