import { PermissionsAndroid, Platform } from 'react-native';
import api from './api';
import { storage } from './storage';

export const LEGACY_GLOBAL_CALL_SYNC_KEY = 'last_call_sync_ts';
export const CALL_SYNC_CURSOR_PREFIX = 'last_call_sync_ts_u_';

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

export function sanitizeCallSyncUserId(rawId: unknown): string | null {
    if (rawId === null || rawId === undefined) return null;
    const trimmed = String(rawId).trim();
    if (!trimmed) return null;
    const clean = trimmed.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    return clean || null;
}

export function buildCallSyncCursorKey(userId: string): string {
    const clean = sanitizeCallSyncUserId(userId);
    if (!clean) {
        throw new Error('Cannot build call sync cursor key without valid user ID');
    }
    return `${CALL_SYNC_CURSOR_PREFIX}${clean}`;
}

function decodeJwtUserId(token: string | null): string | null {
    if (!token || typeof token !== 'string') return null;
    try {
        const parts = token.split('.');
        if (parts.length < 2) return null;
        const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const pad = normalized.length % 4;
        const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
        const decoded =
            typeof globalThis.atob === 'function'
                ? globalThis.atob(padded)
                : Buffer.from(padded, 'base64').toString('utf8');
        const payload = JSON.parse(decoded);
        return sanitizeCallSyncUserId(payload?.id || payload?._id || payload?.sub);
    } catch {
        return null;
    }
}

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
    private activeUserId: string | null = null;

    private constructor() {}

    public static getInstance(): CallSyncService {
        if (!CallSyncService.instance) {
            CallSyncService.instance = new CallSyncService();
        }
        return CallSyncService.instance;
    }

    public setActiveUserId(userId: string | null): void {
        this.activeUserId = sanitizeCallSyncUserId(userId);
    }

    public async resolveAuthenticatedUserId(): Promise<string | null> {
        try {
            const rawUser = await storage.getItem('userData');
            if (rawUser) {
                const parsed = JSON.parse(rawUser);
                const id = sanitizeCallSyncUserId(parsed?._id || parsed?.id);
                if (id) return id;
            }
        } catch {
            // Fall through to JWT/activeUserId resolution
        }

        try {
            const token = await storage.getItem('authToken');
            const jwtId = decodeJwtUserId(token);
            if (jwtId) return jwtId;
        } catch {
            // Fall through to explicit activeUserId
        }

        return this.activeUserId;
    }

    /**
     * Retires any legacy unscoped global cursor without transferring its timestamp
     * to another or newly signed-in user's cursor.
     */
    public async retireLegacyGlobalCursor(): Promise<void> {
        await storage.deleteItem(LEGACY_GLOBAL_CALL_SYNC_KEY).catch(() => {});
    }

    /**
     * Clears the user-scoped call-sync cursor and any legacy global cursor during logout or account switch.
     */
    public async clearSyncCursor(userId?: string | null): Promise<void> {
        const targets = new Set<string>();
        const explicitId = sanitizeCallSyncUserId(userId);
        if (explicitId) {
            targets.add(buildCallSyncCursorKey(explicitId));
        }
        if (this.activeUserId) {
            targets.add(buildCallSyncCursorKey(this.activeUserId));
        }
        const resolvedId = await this.resolveAuthenticatedUserId().catch(() => null);
        if (resolvedId) {
            targets.add(buildCallSyncCursorKey(resolvedId));
        }

        this.activeUserId = null;

        await Promise.all([
            this.retireLegacyGlobalCursor(),
            ...Array.from(targets).map((key) => storage.deleteItem(key).catch(() => {})),
        ]);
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
     * Fetch call logs from the device and sync to the server under the authenticated user's isolated cursor.
     */
    public async syncLogs(): Promise<{ success: boolean; count: number; error?: string; pendingResolutions?: any[] }> {
        if (this.isSyncing) return { success: false, count: 0, error: 'Sync already in progress' };

        const userId = await this.resolveAuthenticatedUserId();
        if (!userId) {
            return { success: false, count: 0, error: 'Authentication required' };
        }

        const hasPermission = await this.requestPermissions();
        if (!hasPermission) return { success: false, count: 0, error: 'Permission denied' };

        const callLogModule = loadCallLogModule();
        if (!callLogModule) {
            console.warn('[CallSync] Skipping sync: CallLog module not linked.');
            return { success: false, count: 0, error: 'Module not linked' };
        }

        this.isSyncing = true;

        try {
            // Safely retire legacy global cursor without advancing the active user's watermark
            await this.retireLegacyGlobalCursor();

            // 1. Read user-scoped sync cursor so accounts cannot skip or overwrite each other's calls
            const cursorKey = buildCallSyncCursorKey(userId);
            const lastSync = (await storage.getItem(cursorKey)) || '0';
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
                await storage.setItem(cursorKey, String(latestTs || Date.now()));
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
