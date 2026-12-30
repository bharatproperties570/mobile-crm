import React, { useEffect, useRef } from 'react';
import { AppState, Platform, Alert, PermissionsAndroid } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { getLeads } from '../services/leads.service';
import CallSyncService from '../services/CallSyncService';
import CallerOverlayService from '../services/CallerOverlayService';
import { useAuth } from '../context/AuthContext';
import { useOptionalCallTracking } from '../context/CallTrackingContext';

let CallKeep: any = null;

export const CALL_MONITOR_PROMPTED_KEY = '@call_monitor_permission_prompted';
const MIN_FOREGROUND_SYNC_GAP_MS = 30_000;

/**
 * Checks/requests Android READ_PHONE_STATE permission without trapping the user
 * in react-native-callkeep's blocking PhoneAccount AlertDialog loop on every mount.
 */
export async function ensurePhoneStatePermission(forcePrompt = false): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
        const permission = PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE;
        const alreadyGranted = await PermissionsAndroid.check(permission);
        if (alreadyGranted) {
            return true;
        }

        if (!forcePrompt) {
            const alreadyPrompted = await AsyncStorage.getItem(CALL_MONITOR_PROMPTED_KEY).catch(() => null);
            if (alreadyPrompted === 'true') {
                return false;
            }
        }

        await AsyncStorage.setItem(CALL_MONITOR_PROMPTED_KEY, 'true').catch(() => {});
        const status = await PermissionsAndroid.request(permission, {
            title: 'Phone State Permission',
            message: 'Allow Bharat Properties CRM to read phone state so incoming lead calls can be identified.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not Now',
        });
        return status === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
        return false;
    }
}

/**
 * Enterprise Call Monitor
 * Handles incoming call detection and "Truecaller" style identification.
 * Note: Requires custom dev client build on Android for background execution.
 */
export const useCallMonitor = () => {
    const router = useRouter();
    const { isAuthenticated } = useAuth();
    const callTracking = useOptionalCallTracking();
    const callTrackingRef = useRef(callTracking);
    callTrackingRef.current = callTracking;

    useEffect(() => {
        if (!isAuthenticated) {
            CallerOverlayService.clearOverlayCredentials?.().catch(() => {});
            return;
        }
        if (Platform.OS !== 'android') return;

        CallerOverlayService.syncOverlayConfig?.().catch(() => {});

        let isCancelled = false;
        let interval: ReturnType<typeof setInterval> | null = null;
        let syncTimer: ReturnType<typeof setTimeout> | null = null;
        let lastSyncRunAt = 0;

        const runDeltaCallSync = async (force = false) => {
            if (isCancelled || AppState.currentState !== 'active') return;
            const now = Date.now();
            if (!force && now - lastSyncRunAt < MIN_FOREGROUND_SYNC_GAP_MS) return;
            lastSyncRunAt = now;
            try {
                const res = await CallSyncService.syncLogs();
                handlePendingResolutions(res);
            } catch {
                // Non-fatal
            }
        };

        const appStateSub = AppState.addEventListener?.('change', (nextState) => {
            if (nextState === 'active' && !isCancelled) {
                CallerOverlayService.syncOverlayConfig?.().catch(() => {});
                runDeltaCallSync(false);
            }
        });

        const handlePendingResolutions = (res: any) => {
            if (isCancelled) return;
            if (res?.success && res.pendingResolutions && res.pendingResolutions.length > 0) {
                const pending = res.pendingResolutions[0];
                const tracker = callTrackingRef.current;
                if (tracker?.openPostCallSheet) {
                    tracker.openPostCallSheet({
                        mobile: pending.mobile || '',
                        entityName: pending.entityName || 'CRM Contact',
                        direction: 'Incoming Call',
                        pendingActivityId: pending.activityId ? String(pending.activityId) : null,
                    });
                    return;
                }
                Alert.alert(
                    "📞 Complete Call Activity",
                    `You have a pending Call activity for ${pending.entityName}. Would you like to complete it now?`,
                    [
                        { text: "Skip", style: "cancel" },
                        {
                            text: "Complete",
                            onPress: () => {
                                if (pending.activityId) {
                                    router.push({ pathname: '/outcome', params: { id: String(pending.activityId) } });
                                }
                            }
                        }
                    ]
                );
            }
        };

        const setupCallKeep = async () => {
            try {
                const hasPhoneState = await ensurePhoneStatePermission(false);
                if (!hasPhoneState || isCancelled) return;

                if (!CallKeep) {
                    try {
                        const Module = require('react-native-callkeep');
                        CallKeep = Module.default || Module;
                    } catch {
                        console.warn('[CallMonitor] Native CallKeep module not available.');
                        return;
                    }
                }
                if (!CallKeep?.setup || isCancelled) return;

                // selfManaged: true prevents RNCallKeep._setupAndroid from popping up
                // the blocking "Permissions required -> Open Phone Accounts" dialog loop on every launch.
                await CallKeep.setup({
                    ios: { appName: 'Bharat Properties' },
                    android: {
                        alertTitle: '',
                        alertDescription: '',
                        cancelButton: 'Cancel',
                        okButton: 'OK',
                        additionalPermissions: [],
                        selfManaged: true,
                    }
                });

                if (isCancelled) return;

                if (CallKeep.addEventListener) {
                    CallKeep.addEventListener('didReceiveStartCallAction', async ({ handle }: any) => {
                        if (!isCancelled && handle) {
                            identifyCaller(handle);
                        }
                    });
                    CallKeep.addEventListener('endCall', async () => {
                        if (isCancelled) return;
                        syncTimer = setTimeout(async () => {
                            if (isCancelled) return;
                            await runDeltaCallSync(true);
                        }, 2000);
                    });
                }

                // Sync missed/background calls immediately on startup when authenticated
                runDeltaCallSync(true);

                // Active-only periodic sync (every 5 mins)
                interval = setInterval(async () => {
                    await runDeltaCallSync(false);
                }, 5 * 60 * 1000);
            } catch {
                console.warn('[CallMonitor] Setup failed');
            }
        };

        setupCallKeep();

        return () => {
            isCancelled = true;
            appStateSub?.remove?.();
            if (interval) clearInterval(interval);
            if (syncTimer) clearTimeout(syncTimer);
            if (CallKeep?.removeEventListener) {
                CallKeep.removeEventListener('didReceiveStartCallAction');
                CallKeep.removeEventListener('endCall');
            }
        };
    }, [router, isAuthenticated]);

    const identifyCaller = async (phoneNumber: string) => {
        try {
            const tracker = callTrackingRef.current;
            if (tracker?.notifyIncomingCall) {
                tracker.notifyIncomingCall(phoneNumber);
                return;
            }
            const clean = phoneNumber.replace(/[^0-9]/g, '').slice(-10);
            if (!clean) return;

            const leadsRes = await getLeads({ search: clean, limit: "1" as any });
            const leads = leadsRes?.data ?? leadsRes;

            if (Array.isArray(leads) && leads.length > 0) {
                const lead = leads[0];
                const displayName = `${lead.firstName || ''} ${lead.lastName || ''}`.trim() || 'CRM Lead';

                Alert.alert(
                    "📞 Lead Calling!",
                    `Name: ${displayName}\nStatus: ${lead.status?.lookup_value || 'Active'}\nRequirement: ${lead.requirement?.lookup_value || 'N/A'}`,
                    [
                        {
                            text: "Open CRM",
                            onPress: () => {
                                if (lead._id) {
                                    router.push({ pathname: '/lead-detail', params: { id: String(lead._id) } });
                                }
                            }
                        },
                        { text: "Dismiss" }
                    ],
                    { cancelable: true }
                );
            }
        } catch {
            console.warn('[CallMonitor] Caller lookup error');
        }
    };
};
