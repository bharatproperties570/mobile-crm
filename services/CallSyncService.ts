import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';
import { storage } from './storage';

export const LEGACY_GLOBAL_CALL_SYNC_KEY = 'last_call_sync_ts';
export const CALL_SYNC_CURSOR_PREFIX = 'last_call_sync_ts_u_';
export const CALL_SYNC_PERMISSION_PROMPTED_KEY = '@call_sync_permission_prompted';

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

function parseUserDataId(rawUser: string | null): string | null {
    if (!rawUser) return null;
    try {
        const parsed = JSON.parse(rawUser);
        return sanitizeCallSyncUserId(parsed?._id || parsed?.id);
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

interface SyncSessionSnapshot {
    userId: string;
    token: string;
    jwtUserId: string | null;
    generation: number;
    abortController: AbortController;
    aborted: boolean;
}

class CallSyncService {
    private static instance: CallSyncService;
    private inFlightSync: SyncSessionSnapshot | null = null;
    private activeUserId: string | null = null;
    private sessionGeneration: number = 0;
    private logoutInProgress: boolean = false;
    private pendingCursorWrite: Promise<void> | null = null;

    private constructor() {}

    public static getInstance(): CallSyncService {
        if (!CallSyncService.instance) {
            CallSyncService.instance = new CallSyncService();
        }
        return CallSyncService.instance;
    }

    /**
     * Immediately invalidates and aborts any in-flight call sync so a logout or
     * account switch cannot emit requests or overwrite cursors for another session.
     */
    public invalidateSession(): void {
        this.sessionGeneration += 1;
        if (this.inFlightSync) {
            this.inFlightSync.aborted = true;
            try {
                this.inFlightSync.abortController.abort();
            } catch {
                // Ignore AbortController environment quirks
            }
        }
    }

    public setLogoutInProgress(inProgress: boolean): void {
        this.logoutInProgress = inProgress;
        if (inProgress) {
            this.invalidateSession();
            this.activeUserId = null;
        }
    }

    public setActiveUserId(userId: string | null): void {
        const nextId = sanitizeCallSyncUserId(userId);
        if (nextId !== this.activeUserId || nextId === null) {
            this.invalidateSession();
        }
        this.activeUserId = nextId;
        if (nextId !== null) {
            this.logoutInProgress = false;
        }
    }

    public async resolveAuthenticatedUserId(): Promise<string | null> {
        // Prefer JWT authToken identity because API requests authenticate using authToken;
        // userData may lag behind or be stale during session transitions.
        try {
            const token = await storage.getItem('authToken');
            const jwtId = decodeJwtUserId(token);
            if (jwtId) return jwtId;
        } catch {
            // Fall through to cached userData / activeUserId
        }

        try {
            const rawUser = await storage.getItem('userData');
            const id = parseUserDataId(rawUser);
            if (id) return id;
        } catch {
            // Fall through to explicit activeUserId
        }

        return this.activeUserId;
    }

    private async captureSessionSnapshot(): Promise<{ snapshot: SyncSessionSnapshot | null; error?: string }> {
        if (this.logoutInProgress) {
            return { snapshot: null, error: 'Authentication required' };
        }

        let rawToken: string | null = null;
        let rawUser: string | null = null;
        try {
            [rawToken, rawUser] = await Promise.all([
                storage.getItem('authToken'),
                storage.getItem('userData'),
            ]);
        } catch {
            return { snapshot: null, error: 'Authentication required' };
        }

        const token = typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : null;
        if (!token) {
            return { snapshot: null, error: 'Authentication required' };
        }

        const jwtUserId = decodeJwtUserId(token);
        const userDataId = parseUserDataId(rawUser);
        const activeId = this.activeUserId;

        if (jwtUserId && userDataId && jwtUserId !== userDataId) {
            return { snapshot: null, error: 'Session identity mismatch' };
        }
        if (activeId && jwtUserId && activeId !== jwtUserId) {
            return { snapshot: null, error: 'Session identity mismatch' };
        }
        if (activeId && userDataId && activeId !== userDataId) {
            return { snapshot: null, error: 'Session identity mismatch' };
        }

        const userId = jwtUserId || userDataId || activeId;
        if (!userId) {
            return { snapshot: null, error: 'Authentication required' };
        }

        return {
            snapshot: {
                userId,
                token,
                jwtUserId,
                generation: this.sessionGeneration,
                abortController: new AbortController(),
                aborted: false,
            },
        };
    }

    private responseMatchesSnapshot(snapshot: SyncSessionSnapshot, response: any): boolean {
        const reqConfig = response?.config;
        if (!reqConfig || typeof reqConfig !== 'object') {
            return true;
        }

        if (
            reqConfig._expectedSessionUserId !== undefined &&
            sanitizeCallSyncUserId(reqConfig._expectedSessionUserId) !== snapshot.userId
        ) {
            return false;
        }

        const headers = reqConfig.headers;
        const rawAuthHeader =
            typeof headers?.get === 'function'
                ? headers.get('Authorization') || headers.get('authorization')
                : headers?.Authorization || headers?.authorization;
        const dispatchedToken =
            typeof reqConfig._dispatchedAuthToken === 'string' && reqConfig._dispatchedAuthToken.trim()
                ? reqConfig._dispatchedAuthToken.trim()
                : typeof rawAuthHeader === 'string' && /^Bearer\s+/i.test(rawAuthHeader)
                  ? rawAuthHeader.replace(/^Bearer\s+/i, '').trim()
                  : null;

        if (!dispatchedToken) {
            // If Axios config carries headers/request metadata without any auth token, do not associate response
            return false;
        }

        const dispatchedJwtId = decodeJwtUserId(dispatchedToken);
        if (dispatchedJwtId) {
            return dispatchedJwtId === snapshot.userId;
        }

        if (snapshot.jwtUserId) {
            return false;
        }

        return dispatchedToken === snapshot.token;
    }

    private async isSnapshotStillValid(snapshot: SyncSessionSnapshot, response?: any): Promise<boolean> {
        if (
            this.logoutInProgress ||
            snapshot.aborted ||
            snapshot.abortController.signal.aborted ||
            this.sessionGeneration !== snapshot.generation ||
            this.inFlightSync !== snapshot ||
            (this.activeUserId !== null && this.activeUserId !== snapshot.userId)
        ) {
            return false;
        }

        if (response !== undefined && !this.responseMatchesSnapshot(snapshot, response)) {
            return false;
        }

        let rawToken: string | null = null;
        let rawUser: string | null = null;
        try {
            [rawToken, rawUser] = await Promise.all([
                storage.getItem('authToken'),
                storage.getItem('userData'),
            ]);
        } catch {
            return false;
        }

        const currentToken = typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : null;
        if (!currentToken) {
            return false;
        }

        const currentJwtId = decodeJwtUserId(currentToken);
        const currentUserDataId = parseUserDataId(rawUser);

        if (currentJwtId) {
            if (currentJwtId !== snapshot.userId) {
                return false;
            }
            if (currentUserDataId && currentUserDataId !== snapshot.userId) {
                return false;
            }
        } else {
            if (snapshot.jwtUserId) {
                return false;
            }
            if (currentToken !== snapshot.token) {
                return false;
            }
            if (currentUserDataId && currentUserDataId !== snapshot.userId) {
                return false;
            }
            if (!currentUserDataId && this.activeUserId !== snapshot.userId) {
                return false;
            }
        }

        if (
            this.logoutInProgress ||
            snapshot.aborted ||
            snapshot.abortController.signal.aborted ||
            this.sessionGeneration !== snapshot.generation ||
            this.inFlightSync !== snapshot ||
            (this.activeUserId !== null && this.activeUserId !== snapshot.userId)
        ) {
            return false;
        }

        return true;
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
        const priorActiveId = this.activeUserId;
        this.invalidateSession();
        this.activeUserId = null;

        if (this.pendingCursorWrite) {
            await this.pendingCursorWrite.catch(() => {});
        }

        const targets = new Set<string>();
        const explicitId = sanitizeCallSyncUserId(userId);
        if (explicitId) {
            targets.add(buildCallSyncCursorKey(explicitId));
        }
        if (priorActiveId) {
            targets.add(buildCallSyncCursorKey(priorActiveId));
        }

        const [rawToken, rawUser] = await Promise.all([
            storage.getItem('authToken').catch(() => null),
            storage.getItem('userData').catch(() => null),
        ]);
        const jwtId = decodeJwtUserId(rawToken);
        if (jwtId) {
            targets.add(buildCallSyncCursorKey(jwtId));
        }
        const userDataId = parseUserDataId(rawUser);
        if (userDataId) {
            targets.add(buildCallSyncCursorKey(userDataId));
        }

        await Promise.all([
            this.retireLegacyGlobalCursor(),
            ...Array.from(targets).map((key) => storage.deleteItem(key).catch(() => {})),
        ]);
    }

    /**
     * Request necessary permissions for call log access on Android without
     * repeatedly prompting during background syncs if the user declined.
     */
    public async requestPermissions(forcePrompt = false): Promise<boolean> {
        if (Platform.OS !== 'android') return false;

        try {
            if (typeof PermissionsAndroid.check === 'function') {
                try {
                    const [hasCallLog, hasPhoneState] = await Promise.all([
                        PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG),
                        PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE),
                    ]);
                    if (hasCallLog && hasPhoneState) {
                        return true;
                    }
                } catch {
                    // Fall through to prompted-guard + requestMultiple when native module is unmocked in tests
                }
            }

            if (!forcePrompt) {
                const alreadyDeclined = await AsyncStorage.getItem(CALL_SYNC_PERMISSION_PROMPTED_KEY).catch(() => null);
                if (alreadyDeclined === 'true') {
                    return false;
                }
            }

            const granted = await PermissionsAndroid.requestMultiple([
                PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
                PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
            ]);

            const isGranted =
                granted['android.permission.READ_CALL_LOG'] === PermissionsAndroid.RESULTS.GRANTED &&
                granted['android.permission.READ_PHONE_STATE'] === PermissionsAndroid.RESULTS.GRANTED;

            if (isGranted) {
                await AsyncStorage.removeItem(CALL_SYNC_PERMISSION_PROMPTED_KEY).catch(() => {});
                return true;
            }

            await AsyncStorage.setItem(CALL_SYNC_PERMISSION_PROMPTED_KEY, 'true').catch(() => {});
            return false;
        } catch (err) {
            console.error('[CallSync] Permission error:', err);
            return false;
        }
    }

    /**
     * Fetch call logs from the device and sync to the server under the authenticated user's isolated cursor.
     */
    public async syncLogs(): Promise<{ success: boolean; count: number; error?: string; pendingResolutions?: any[] }> {
        if (this.inFlightSync && !this.inFlightSync.aborted) {
            return { success: false, count: 0, error: 'Sync already in progress' };
        }

        const { snapshot, error } = await this.captureSessionSnapshot();
        if (!snapshot) {
            return { success: false, count: 0, error: error || 'Authentication required' };
        }

        if (snapshot.generation !== this.sessionGeneration || this.logoutInProgress) {
            return { success: false, count: 0, error: 'Session changed during sync' };
        }
        if (this.inFlightSync && !this.inFlightSync.aborted) {
            return { success: false, count: 0, error: 'Sync already in progress' };
        }

        this.inFlightSync = snapshot;

        try {
            const hasPermission = await this.requestPermissions();
            if (!(await this.isSnapshotStillValid(snapshot))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }
            if (!hasPermission) {
                return { success: false, count: 0, error: 'Permission denied' };
            }

            const callLogModule = loadCallLogModule();
            if (!callLogModule) {
                console.warn('[CallSync] Skipping sync: CallLog module not linked.');
                return { success: false, count: 0, error: 'Module not linked' };
            }

            if (!(await this.isSnapshotStillValid(snapshot))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }

            // Safely retire legacy global cursor without advancing the active user's watermark
            await this.retireLegacyGlobalCursor();

            // 1. Read user-scoped sync cursor so accounts cannot skip or overwrite each other's calls
            const cursorKey = buildCallSyncCursorKey(snapshot.userId);
            const lastSync = (await storage.getItem(cursorKey)) || '0';
            const lastSyncNum = parseInt(lastSync, 10) || 0;

            if (!(await this.isSnapshotStillValid(snapshot))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }

            // 2. Fetch logs from device (Limit to last 100 for performance)
            const logs = await callLogModule.load(100);

            if (!(await this.isSnapshotStillValid(snapshot))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }

            const requestConfig: Record<string, any> = {
                signal: snapshot.abortController.signal,
                _expectedSessionUserId: snapshot.userId,
            };
            if (!snapshot.jwtUserId) {
                requestConfig._expectedOpaqueToken = snapshot.token;
            }

            if (!logs || logs.length === 0) {
                if (Platform.OS === 'android') {
                    this.backfillRecentUnrecordedCalls(snapshot, requestConfig).catch(() => {});
                }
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
                if (Platform.OS === 'android') {
                    this.backfillRecentUnrecordedCalls(snapshot, requestConfig).catch(() => {});
                }
                return { success: true, count: 0 };
            }

            // Verify identity right before dispatching API request
            if (!(await this.isSnapshotStillValid(snapshot))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }

            // 4. Send to backend pinned to the captured session
            const response = await api.post('/activities/mobile-sync', { calls, messages: [] }, requestConfig);

            // Re-verify identity and response association before persisting cursor
            if (!(await this.isSnapshotStillValid(snapshot, response))) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }

            if (response.data?.success) {
                const latestTs = calls.reduce((max, c) => Math.max(max, c.timestamp), lastSyncNum);

                if (!(await this.isSnapshotStillValid(snapshot, response))) {
                    return { success: false, count: 0, error: 'Session changed during sync' };
                }

                const writePromise = storage.setItem(cursorKey, String(latestTs || Date.now()));
                this.pendingCursorWrite = writePromise;
                try {
                    await writePromise;
                } finally {
                    if (this.pendingCursorWrite === writePromise) {
                        this.pendingCursorWrite = null;
                    }
                }

                if (!(await this.isSnapshotStillValid(snapshot, response))) {
                    return { success: false, count: 0, error: 'Session changed during sync' };
                }

                // Trigger non-blocking OEM recording auto-match & GDrive backfill for connected calls
                if (Platform.OS === 'android') {
                    this.syncRecordingsForCalls(calls, snapshot, requestConfig).catch(() => {});
                }

                return {
                    success: true,
                    count: calls.length,
                    pendingResolutions: response.data.pendingResolutions || []
                };
            } else {
                throw new Error(response.data?.error || 'Backend failed');
            }

        } catch (err: any) {
            if (
                snapshot.aborted ||
                snapshot.abortController.signal.aborted ||
                err?.code === 'ERR_CANCELED' ||
                err?.code === 'SESSION_IDENTITY_CHANGED' ||
                err?.name === 'CanceledError' ||
                err?.name === 'AbortError'
            ) {
                return { success: false, count: 0, error: 'Session changed during sync' };
            }
            console.warn('[CallSync] Sync failed:', err?.message || 'Unknown error');
            return { success: false, count: 0, error: err?.message || 'Sync failed' };
        } finally {
            if (this.inFlightSync === snapshot) {
                this.inFlightSync = null;
            }
        }
    }

    /**
     * Backfills recordings for recent CRM calls that already synced earlier without a recordingUrl
     * (e.g., when OEM folder was connected after calls synced or dialer saved recording slightly later).
     */
    private async backfillRecentUnrecordedCalls(
        snapshot: SyncSessionSnapshot,
        requestConfig: Record<string, any>
    ): Promise<void> {
        if (Platform.OS !== 'android') return;
        const folderUri = await AsyncStorage.getItem('@samsung_recording_folder_uri').catch(() => null);
        if (!folderUri) return;
        if (!(await this.isSnapshotStillValid(snapshot))) return;

        try {
            const diagRes = await api.get('/activities/mobile-sync-diagnostics', requestConfig);
            const recent = diagRes?.data?.recentCalls;
            if (!Array.isArray(recent) || recent.length === 0) return;

            const candidates: MobileCall[] = recent
                .filter((c: any) => !c?.hasRecording && Number(c?.duration || 0) > 0 && c?.mobileId && c?.phone)
                .map((c: any) => {
                    const dir = String(c?.direction || '').toUpperCase();
                    const type: MobileCall['type'] = dir.includes('MISS')
                        ? 'MISSED'
                        : dir.includes('OUT')
                            ? 'OUTGOING'
                            : 'INCOMING';
                    const parsedTs = c?.timestamp ? new Date(c.timestamp).getTime() : 0;
                    return {
                        id: String(c.mobileId),
                        number: String(c.phone),
                        type,
                        duration: Number(c.duration || 0),
                        timestamp: Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now(),
                        name: c.participantName || undefined,
                    };
                });

            if (candidates.length > 0 && (await this.isSnapshotStillValid(snapshot))) {
                await this.syncRecordingsForCalls(candidates, snapshot, requestConfig);
            }
        } catch {
            // Non-fatal
        }
    }

    /**
     * Scans authorized OEM call-recording folder once per sync batch, matches connected calls
     * deterministically, uploads recordings to CRM/Google Drive, and backfills recordingUrl.
     */
    private async syncRecordingsForCalls(
        calls: MobileCall[],
        snapshot: SyncSessionSnapshot,
        requestConfig: Record<string, any>
    ): Promise<void> {
        if (Platform.OS !== 'android' || !Array.isArray(calls) || calls.length === 0) return;

        const connectedCalls = calls.filter((c) => Number(c?.duration || 0) > 0 && c?.type !== 'MISSED');
        if (connectedCalls.length === 0) return;

        const folderUri = await AsyncStorage.getItem('@samsung_recording_folder_uri').catch(() => null);
        if (!folderUri) return;

        if (!(await this.isSnapshotStillValid(snapshot))) return;

        let storageService: any = null;
        try {
            storageService = require('./storage.service');
        } catch {
            return;
        }
        if (!storageService?.scanRecordingFolder || !storageService?.matchRecordingForCall || !storageService?.uploadMatchedRecording) {
            return;
        }

        const scannedFiles = await storageService.scanRecordingFolder(1440);
        if (!Array.isArray(scannedFiles) || scannedFiles.length === 0) return;

        const backfillCalls: any[] = [];
        for (const call of connectedCalls) {
            if (!(await this.isSnapshotStillValid(snapshot))) return;
            const matched = storageService.matchRecordingForCall(call, scannedFiles);
            if (!matched) continue;

            try {
                const uploadedUrl = await storageService.uploadMatchedRecording(matched, {
                    entityType: 'Lead',
                    entityName: call.name || call.number || 'Mobile Call Logs',
                    signal: snapshot.abortController.signal,
                });
                if (uploadedUrl) {
                    backfillCalls.push({
                        ...call,
                        recordingUrl: uploadedUrl,
                        recordingSource: 'native_oem',
                    });
                }
            } catch {
                // Keep non-fatal; next sync retries unmatched/un-uploaded files via dedupe registry
            }
        }

        if (backfillCalls.length > 0 && (await this.isSnapshotStillValid(snapshot))) {
            await api.post(
                '/activities/mobile-sync',
                { calls: backfillCalls, messages: [] },
                requestConfig
            ).catch(() => {});
        }
    }
}

export default CallSyncService.getInstance();
