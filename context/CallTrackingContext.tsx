import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Linking, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { getActivities } from "@/services/activities.service";
import { safeApiCall, extractList } from "@/services/api.helpers";
import { lookupCallerInfo, CallerInfo } from "@/services/contacts.service";
import CallBanner from "@/components/CallBanner";

export interface ActiveCallBannerInfo extends CallerInfo {
    direction?: 'Incoming Call' | 'Outgoing Call';
    isIncoming?: boolean;
    autoDial?: boolean;
}

interface CallTrackingContextType {
    trackCall: (mobile: string, entityId: string, entityType: string, entityName: string) => void;
    simulateIncomingCall: (mobile: string) => void;
    activeBanner: ActiveCallBannerInfo | null;
    closeBanner: () => void;
    initiateDial: (mobile: string) => void;
}

const CallTrackingContext = createContext<CallTrackingContextType | undefined>(undefined);

export function CallTrackingProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [activeBanner, setActiveBanner] = useState<ActiveCallBannerInfo | null>(null);
    const lookupAbortRef = useRef<AbortController | null>(null);
    const lastCallRef = useRef<{
        mobile: string;
        entityId: string;
        entityType: string;
        entityName: string;
        startTime: number;
        direction: string;
    } | null>(null);

    const updateLastCall = (next: typeof lastCallRef.current) => {
        lastCallRef.current = next;
    };

    const appState = useRef(AppState.currentState);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', nextAppState => {
            if (
                appState.current.match(/inactive|background/) &&
                nextAppState === 'active'
            ) {
                handleAppReturn();
            }
            appState.current = nextAppState;
        });

        return () => {
            subscription.remove();
        };
    }, []);

    const handleIncomingCall = async (
        mobile: string,
        overrideCall?: {
            entityId?: string;
            entityType?: string;
            entityName?: string;
            direction?: 'Incoming Call' | 'Outgoing Call';
            startTime?: number;
        }
    ) => {
        if (lookupAbortRef.current) {
            lookupAbortRef.current.abort();
        }
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        lookupAbortRef.current = controller;

        let info = await lookupCallerInfo(mobile, controller?.signal);
        if (controller?.signal.aborted) return;

        const isIncomingCall = !overrideCall || overrideCall.direction === 'Incoming Call';

        if (!info) {
            const hasExplicitTarget = Boolean(overrideCall?.entityId && overrideCall?.entityType);
            info = {
                name: overrideCall?.entityName || "Unknown Caller",
                mobile,
                type: (hasExplicitTarget ? (overrideCall?.entityType as any) : 'Anonymous'),
                entityId: overrideCall?.entityId || '',
                isMatched: hasExplicitTarget,
                intent: isIncomingCall ? 'Incoming Inquiry' : 'Outgoing Follow-up',
                status: hasExplicitTarget ? 'Active' : 'Unsaved Number',
                contexts: {},
            };
        }

        // Attach pending Call activity briefing when entity is matched and not already present
        if (info.entityId && !info.contexts?.Activity) {
            try {
                const activityRes = await safeApiCall(() => getActivities({
                    entityId: info!.entityId,
                    status: 'Pending',
                    limit: '1'
                }));
                if (controller?.signal.aborted) return;
                const pending = extractList(activityRes.data);
                if (pending.length > 0) {
                    info.pendingActivityId = info.pendingActivityId || pending[0]._id;
                    info.contexts = {
                        ...info.contexts,
                        Activity: {
                            name: pending[0].subject || pending[0].title || pending[0].type,
                            entityId: pending[0]._id,
                            intent: pending[0].type || 'Call',
                            status: pending[0].status || 'Pending',
                            subCategory: pending[0].dueDate ? new Date(pending[0].dueDate).toLocaleDateString('en-IN') : undefined,
                            projectName: pending[0].description || pending[0].subject,
                        },
                    };
                }
            } catch {
                // Best-effort briefing enrichment
            }
        }

        const bannerPayload: ActiveCallBannerInfo = {
            ...info,
            direction: overrideCall?.direction || 'Incoming Call',
            isIncoming: isIncomingCall,
            autoDial: false,
        };
        setActiveBanner(bannerPayload);

        // Preserve explicit Outgoing Call context if lookup completes after dial starts
        const activeCall = lastCallRef.current;
        if (overrideCall || (activeCall && activeCall.mobile === mobile && activeCall.direction === 'Outgoing Call')) {
            updateLastCall({
                mobile,
                entityId: overrideCall?.entityId || activeCall?.entityId || info.entityId,
                entityType: overrideCall?.entityType || activeCall?.entityType || info.type,
                entityName: overrideCall?.entityName || activeCall?.entityName || info.name,
                startTime: overrideCall?.startTime || activeCall?.startTime || Date.now(),
                direction: overrideCall?.direction || activeCall?.direction || 'Outgoing Call'
            });
        } else {
            updateLastCall({
                mobile,
                entityId: info.entityId,
                entityType: info.type,
                entityName: info.name,
                startTime: Date.now(),
                direction: 'Incoming Call'
            });
        }
    };

    const simulateIncomingCall = (mobile: string) => {
        handleIncomingCall(mobile);
    };

    const handleAppReturn = async () => {
        const currentCall = lastCallRef.current;
        if (!currentCall) return;

        const timeSinceCall = Date.now() - currentCall.startTime;
        // If they return within 2 hours, ask to log
        if (timeSinceCall < 2 * 60 * 60 * 1000) {
            // Fetch pending activities for this entity
            const activityRes = await safeApiCall(() => getActivities({
                entityId: currentCall.entityId,
                status: 'Pending',
                type: 'Call'
            }));
            const pendingActivities = extractList(activityRes.data);

            if (pendingActivities.length > 0) {
                Alert.alert(
                    "Call Finished",
                    `Call with ${currentCall.entityName} ended. How would you like to log the intelligence?`,
                    [
                        { text: "Not Now", onPress: () => updateLastCall(null), style: "cancel" },
                        {
                            text: "📝 Manual Form",
                            onPress: () => {
                                const callData = { ...currentCall };
                                updateLastCall(null);
                                router.push({
                                    pathname: "/outcome",
                                    params: {
                                        id: pendingActivities[0]._id,
                                        entityId: callData.entityId,
                                        entityType: callData.entityType,
                                        entityName: callData.entityName,
                                        actType: 'Call',
                                        mobile: callData.mobile,
                                        direction: callData.direction
                                    }
                                });
                            }
                        },
                        {
                            text: "🎙️ JARVIS AI Intelligence",
                            onPress: () => {
                                const callData = { ...currentCall };
                                updateLastCall(null);
                                router.push({
                                    pathname: "/outcome",
                                    params: {
                                        id: pendingActivities[0]._id,
                                        entityId: callData.entityId,
                                        entityType: callData.entityType,
                                        entityName: callData.entityName,
                                        actType: 'Call',
                                        mobile: callData.mobile,
                                        direction: callData.direction,
                                        jarvisAutoAnalyze: 'true'
                                    }
                                });
                            }
                        }
                    ]
                );
            } else {
                Alert.alert(
                    "Call Finished",
                    `Log results for ${currentCall.entityName}?`,
                    [
                        { text: "No", onPress: () => updateLastCall(null), style: "cancel" },
                        {
                            text: "📝 Manual",
                            onPress: () => {
                                const callData = { ...currentCall };
                                updateLastCall(null);
                                router.push({
                                    pathname: "/outcome",
                                    params: {
                                        id: 'new',
                                        entityId: callData.entityId,
                                        entityType: callData.entityType,
                                        entityName: callData.entityName,
                                        actType: 'Call',
                                        status: 'Completed',
                                        mobile: callData.mobile,
                                        direction: callData.direction
                                    }
                                });
                            }
                        },
                        {
                            text: "🎙️ JARVIS AI Intelligence",
                            onPress: () => {
                                const callData = { ...currentCall };
                                updateLastCall(null);
                                router.push({
                                    pathname: "/outcome",
                                    params: {
                                        id: 'new',
                                        entityId: callData.entityId,
                                        entityType: callData.entityType,
                                        entityName: callData.entityName,
                                        actType: 'Call',
                                        status: 'Completed',
                                        mobile: callData.mobile,
                                        direction: callData.direction,
                                        jarvisAutoAnalyze: 'true'
                                    }
                                });
                            }
                        }
                    ]
                );
            }
        } else {
            updateLastCall(null);
        }
    };

    const initiateDial = (mobile: string) => {
        Linking.openURL(`tel:${mobile}`);
    };

    const trackCall = (mobile: string, entityId: string, entityType: string, entityName: string) => {
        const startTime = Date.now();
        // 1. Set outgoing context immediately
        updateLastCall({
            mobile,
            entityId,
            entityType,
            entityName,
            startTime,
            direction: 'Outgoing Call'
        });

        // 2. Immediately open the dial pad (Enterprise Speed UX)
        initiateDial(mobile);

        // 3. Fetch caller banner asynchronously without clobbering outgoing direction
        handleIncomingCall(mobile, {
            entityId,
            entityType,
            entityName,
            startTime,
            direction: 'Outgoing Call'
        });
    };

    return (
        <CallTrackingContext.Provider value={{ 
            trackCall, 
            simulateIncomingCall, 
            activeBanner, 
            closeBanner: () => setActiveBanner(null),
            initiateDial
        }}>
            {children}
            <CallBanner 
                info={activeBanner} 
                onClose={() => setActiveBanner(null)} 
                onDial={initiateDial}
            />
        </CallTrackingContext.Provider>
    );
}

export const useCallTracking = () => {
    const context = useContext(CallTrackingContext);
    if (!context) throw new Error('useCallTracking must be used within CallTrackingProvider');
    return context;
};
