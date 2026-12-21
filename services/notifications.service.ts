import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import api from './api';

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

export const requestNotificationPermissions = async () => {
    if (isAndroidExpoGo) return false;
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
    if (isAndroidExpoGo) return;
    await Notifications.cancelAllScheduledNotificationsAsync();
};

export const registerDeviceForPushNotifications = async (): Promise<string | null> => {
    if (isAndroidExpoGo || Platform.OS === 'web') return null;
    try {
        const granted = await requestNotificationPermissions();
        if (!granted) return null;

        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('crm-default', {
                name: 'CRM Alerts',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
            }).catch(() => {});
        }

        const projectId =
            Constants?.expoConfig?.extra?.eas?.projectId ||
            (Constants as any)?.easConfig?.projectId;
        const tokenResponse = await Notifications.getExpoPushTokenAsync(
            projectId ? { projectId } : undefined
        );
        const pushToken = tokenResponse?.data;
        if (!pushToken) return null;

        await api.post('/auth/register-device', {
            token: pushToken,
            platform: Platform.OS,
        });
        return pushToken;
    } catch (err) {
        console.warn('[Notifications] Device registration skipped');
        return null;
    }
};

export const addNotificationResponseListener = (
    onTap: (data: Record<string, any>) => void
) => {
    if (isAndroidExpoGo || Platform.OS === 'web') {
        return { remove: () => {} };
    }
    return Notifications.addNotificationResponseReceivedListener((response) => {
        const data = (response?.notification?.request?.content?.data || {}) as Record<string, any>;
        onTap(data);
    });
};
