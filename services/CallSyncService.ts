import { PermissionsAndroid, Platform } from 'react-native';
import api from './api';
import * as SecureStore from 'expo-secure-store';

let CallLog: any = null;
const loadCallLogModule = () => {
    if (CallLog) return CallLog;
    try {
        if (Platform.OS === 'android') {
            const mod = require('react-native-call-log');
            CallLog = mod?.default || mod;
        }
    } catch (e) {
        console.warn('[CallSync] Native call-log module not available. This is normal in Expo Go.');
    }
    return CallLog;
};
loadCallLogModule();

export interface MobileCall {
    id: string;
    number: string;
    type: 'INCOMING' | 'OUTGOING' | 'MISSED' | 'UNKNOWN';
    duration: number;
    timestamp: number;
    name?: string;
}

class CallSyncService {
    private static instance: CallSyncService;
    private isSyncing: boolean = false;

    private constructor() {}

    public static getInstance(): CallSyncService {
        if (!CallSyncService.instance) {
            CallSyncService.instance = new CallSyncService();
        }
        return CallSyncService.instance;
    }

    /**
     * Request necessary permissions for call log access on Android.
     */
    public async requestPermissions(): Promise<boolean> {
        if (Platform.OS !== 'android') return false;

        try {
            const granted = await PermissionsAndroid.requestMultiple([
                PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
                PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
            ]);

            return (
                granted['android.permission.READ_CALL_LOG'] === PermissionsAndroid.RESULTS.GRANTED &&
                granted['android.permission.READ_PHONE_STATE'] === PermissionsAndroid.RESULTS.GRANTED
            );
        } catch (err) {
            console.error('[CallSync] Permission error:', err);
            return false;
        }
    }

    /**
     * Fetch call logs from the device and sync to the server.
     */
    public async syncLogs(): Promise<{ success: boolean; count: number; error?: string; pendingResolutions?: any[] }> {
        if (this.isSyncing) return { success: false, count: 0, error: 'Sync already in progress' };

        const hasPermission = await this.requestPermissions();
        if (!hasPermission) return { success: false, count: 0, error: 'Permission denied' };

        const callLogModule = loadCallLogModule();
        if (!callLogModule) {
            console.warn('[CallSync] Skipping sync: CallLog module not linked.');
            return { success: false, count: 0, error: 'Module not linked' };
        }

        this.isSyncing = true;

        try {
            // 1. Get last sync timestamp so we only transmit delta records
            const lastSync = await SecureStore.getItemAsync('last_call_sync_ts') || '0';
            const lastSyncNum = parseInt(lastSync, 10) || 0;

            // 2. Fetch logs from device (Limit to last 100 for performance)
            const logs = await callLogModule.load(100);

            if (!logs || logs.length === 0) {
                return { success: true, count: 0 };
            }

            // 3. Filter delta logs & map safely with explicit radix and duplicate prevention
            const seenIds = new Set<string>();
            const calls: any[] = [];
            for (const log of logs) {
                const ts = parseInt(String(log?.dateTime ?? '0'), 10) || 0;
                if (ts <= lastSyncNum) continue;

                const num = String(log?.phoneNumber || '').trim();
                const id = `${num}_${ts}`;
                if (!num || seenIds.has(id)) continue;
                seenIds.add(id);

                calls.push({
                    id,
                    number: num,
                    type: String(log?.type || 'UNKNOWN').toUpperCase(),
                    duration: parseInt(String(log?.duration ?? '0'), 10) || 0,
                    timestamp: ts,
                    name: log?.name || null
                });
            }

            if (calls.length === 0) {
                return { success: true, count: 0 };
            }

            // 4. Send to backend
            const response = await api.post('/activities/mobile-sync', { calls, messages: [] });

            if (response.data?.success) {
                const latestTs = calls.reduce((max, c) => Math.max(max, c.timestamp), lastSyncNum);
                await SecureStore.setItemAsync('last_call_sync_ts', String(latestTs || Date.now()));
                return {
                    success: true,
                    count: calls.length,
                    pendingResolutions: response.data.pendingResolutions || []
                };
            } else {
                throw new Error(response.data?.error || 'Backend failed');
            }

        } catch (err: any) {
            console.warn('[CallSync] Sync failed:', err?.message || 'Unknown error');
            return { success: false, count: 0, error: err?.message || 'Sync failed' };
        } finally {
            this.isSyncing = false;
        }
    }
}

export default CallSyncService.getInstance();
