import React, { useEffect } from 'react';
import { AppState, Platform, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { getLeads } from '../services/leads.service';
import CallSyncService from '../services/CallSyncService';

let CallKeep: any = null;

/**
 * Enterprise Call Monitor
 * Handles incoming call detection and "Truecaller" style identification.
 * Note: Requires custom dev client build on Android for background execution.
 */
export const useCallMonitor = () => {
    const router = useRouter();

    useEffect(() => {
        if (Platform.OS !== 'android') return;

        let isCancelled = false;
        let interval: ReturnType<typeof setInterval> | null = null;
        let syncTimer: ReturnType<typeof setTimeout> | null = null;

        const handlePendingResolutions = (res: any) => {
            if (isCancelled) return;
            if (res?.success && res.pendingResolutions && res.pendingResolutions.length > 0) {
                const pending = res.pendingResolutions[0];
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
                if (!CallKeep) {
                    try {
                        const Module = require('react-native-callkeep');
                        CallKeep = Module.default || Module;
                    } catch (e) {
                        console.warn('[CallMonitor] Native CallKeep module not available.');
                        return;
                    }
                }
                if (!CallKeep?.setup || isCancelled) return;
                await CallKeep.setup({
                    ios: { appName: 'Bharat Properties' },
                    android: {
                        alertTitle: 'Permissions required',
                        alertDescription: 'This app needs access to your phone state to identify leads.',
                        cancelButton: 'Cancel',
                        okButton: 'ok',
                        selfManaged: false,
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
                            const res = await CallSyncService.syncLogs();
                            handlePendingResolutions(res);
                        }, 2000);
                    });
                }

                // Active-only periodic sync (every 15 mins)
                interval = setInterval(async () => {
                    if (isCancelled || AppState.currentState !== 'active') return;
                    const res = await CallSyncService.syncLogs();
                    handlePendingResolutions(res);
                }, 15 * 60 * 1000);
            } catch (e) {
                console.warn('[CallMonitor] Setup failed');
            }
        };

        setupCallKeep();

        return () => {
            isCancelled = true;
            if (interval) clearInterval(interval);
            if (syncTimer) clearTimeout(syncTimer);
            if (CallKeep?.removeEventListener) {
                CallKeep.removeEventListener('didReceiveStartCallAction');
                CallKeep.removeEventListener('endCall');
            }
        };
    }, [router]);

    const identifyCaller = async (phoneNumber: string) => {
        try {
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
        } catch (e) {
            console.warn('[CallMonitor] Caller lookup error');
        }
    };
};
