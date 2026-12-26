import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';

export const PUSH_PREF_STORAGE_KEY = '@pref_push_notifications';
export const PUSH_TOKEN_STORAGE_KEY = '@push_device_token';

const isAndroidExpoGo = Platform.OS === 'android' && Constants.appOwnership === 'expo';

if (!isAndroidExpoGo) {
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldShowAlert: true,
            shouldPlaySound: true,
            shouldSetBadge: true,
            shouldShowBanner: true,
            shouldShowList: true,
        }),
    });
}

export const getStoredPushPreferenceRaw = async (): Promise<string | null> => {
    try {
        return await AsyncStorage.getItem(PUSH_PREF_STORAGE_KEY);
    } catch {
        return null;
    }
};

export const getPushNotificationPreference = async (): Promise<boolean> => {
    const raw = await getStoredPushPreferenceRaw();
    return raw === null ? true : raw === 'true';
};

export const setPushNotificationPreference = async (enabled: boolean): Promise<void> => {
    await AsyncStorage.setItem(PUSH_PREF_STORAGE_KEY, String(Boolean(enabled))).catch(() => {});
};

export const isNativePushSupported = (): boolean => {
    return Platform.OS !== 'web' && !isAndroidExpoGo;
};

export const requestNotificationPermissions = async () => {
    if (!isNativePushSupported()) return false;
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
    }
    return finalStatus === 'granted';
};

export const scheduleActivityReminder = async (activity: any) => {
    try {
        const enabled = await getPushNotificationPreference();
        if (!enabled) return false;

        const granted = await requestNotificationPermissions();
        if (!granted) return false;

        const trigger = new Date(`${activity.dueDate}T${activity.dueTime}:00`);
        // Schedule 15 minutes before
        const reminderTime = new Date(trigger.getTime() - 15 * 60000);

        if (reminderTime < new Date()) return false;

        await Notifications.scheduleNotificationAsync({
            content: {
                title: `Reminder: ${activity.type}`,
                body: activity.subject,
                data: { id: activity._id },
            },
            trigger: reminderTime as any,
        });

        return true;
    } catch (e) {
        console.error("Failed to schedule notification", e);
        return false;
    }
};

export const cancelAllReminders = async () => {
    if (isAndroidExpoGo || Platform.OS === 'web') return;
    await Notifications.cancelAllScheduledNotificationsAsync();
};

const getProjectId = () =>
    Constants?.expoConfig?.extra?.eas?.projectId ||
    (Constants as any)?.easConfig?.projectId;

export const registerDeviceForPushNotifications = async (): Promise<string | null> => {
    if (!isNativePushSupported()) return null;
    try {
        const enabled = await getPushNotificationPreference();
        if (!enabled) return null;

        const granted = await requestNotificationPermissions();
        if (!granted) return null;

        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('crm-default', {
                name: 'CRM Alerts',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
            }).catch(() => {});
        }

        const projectId = getProjectId();
        const tokenResponse = await Notifications.getExpoPushTokenAsync(
            projectId ? { projectId } : undefined
        );
        const pushToken = tokenResponse?.data;
        if (!pushToken) return null;

        await api.post('/auth/register-device', {
            token: pushToken,
            platform: Platform.OS,
        });
        await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, pushToken).catch(() => {});
        return pushToken;
    } catch (err) {
        console.warn('[Notifications] Device registration skipped');
        return null;
    }
};

export const unregisterDeviceForPushNotifications = async (): Promise<boolean> => {
    await cancelAllReminders().catch(() => {});
    if (!isNativePushSupported()) return true;

    try {
        let token = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY).catch(() => null);
        if (!token) {
            const { status } = await Notifications.getPermissionsAsync();
            if (status === 'granted') {
                const projectId = getProjectId();
                const res = await Notifications.getExpoPushTokenAsync(
                    projectId ? { projectId } : undefined
                ).catch(() => null);
                token = res?.data || null;
            }
        }

        if (token) {
            await api.delete('/auth/register-device', { data: { token } }).catch(() => {});
        }
        await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY).catch(() => {});
        return true;
    } catch {
        return false;
    }
};

export const syncPushPreferenceToServer = async (enabled: boolean): Promise<boolean> => {
    try {
        await api.put('/auth/profile', { notifications: { push: Boolean(enabled) } });
        return true;
    } catch {
        return false;
    }
};

export const addNotificationResponseListener = (
    onTap: (data: Record<string, any>) => void
) => {
    if (!isNativePushSupported()) {
        return { remove: () => {} };
    }
    return Notifications.addNotificationResponseReceivedListener((response) => {
        const data = (response?.notification?.request?.content?.data || {}) as Record<string, any>;
        onTap(data);
    });
};
