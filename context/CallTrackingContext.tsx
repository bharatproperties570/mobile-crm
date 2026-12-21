import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Linking, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { getActivities } from "@/services/activities.service";
import { safeApiCall, extractList } from "@/services/api.helpers";
import { lookupCallerInfo, CallerInfo } from "@/services/contacts.service";
import CallBanner from "@/components/CallBanner";

interface CallTrackingContextType {
    trackCall: (mobile: string, entityId: string, entityType: string, entityName: string) => void;
    simulateIncomingCall: (mobile: string) => void;
    activeBanner: CallerInfo | null;
    closeBanner: () => void;
    initiateDial: (mobile: string) => void;
}

const CallTrackingContext = createContext<CallTrackingContextType | undefined>(undefined);

export function CallTrackingProvider({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const [activeBanner, setActiveBanner] = useState<CallerInfo | null>(null);
    const [lastCall, setLastCall] = useState<{
        mobile: string;
        entityId: string;
        entityType: string;
        entityName: string;
        startTime: number;
        direction: string;
    } | null>(null);

    const appState = useRef(AppState.currentState);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', nextAppState => {
            if (
                appState.current.match(/inactive|background/) &&
                nextAppState === 'active'
            ) {
                // User returned to app
                handleAppReturn();
            }
            appState.current = nextAppState;
        });

        return () => {
            subscription.remove();
        };
    }, [lastCall]);

    const handleIncomingCall = async (mobile: string) => {
        let info = await lookupCallerInfo(mobile);
        
        if (!info) {
            // Fallback for unidentified numbers or testing
            info = {
                name: "Unidentified Caller",
                mobile: mobile,
                type: 'Anonymous',
                entityId: 'anonymous',
                intent: 'Incoming Inquiry',
                status: 'Potential Lead',
                contexts: {}
            };
        }

        // Check for pending activities for this entity to show in banner
        if (info.entityId !== 'anonymous') {
            const activityRes = await safeApiCall(() => getActivities({
                entityId: info!.entityId,
                status: 'Pending',
                limit: '1'
            }));
            const pending = extractList(activityRes.data);
            if (pending.length > 0) {
                (info as any).activity = `Next: ${pending[0].title || pending[0].type}`;
            }
        } else {
            (info as any).activity = "New Prospect Detection";
        }
        
        setActiveBanner(info);

        // AUTO-LOG: Set lastCall so prompt appears on app return
        setLastCall({
            mobile,
            entityId: info.entityId,
            entityType: info.type,
            entityName: info.name,
            startTime: Date.now(),
            direction: 'Incoming Call'
        });
    };

    const simulateIncomingCall = (mobile: string) => {
        handleIncomingCall(mobile);
    };

    const handleAppReturn = async () => {
        if (!lastCall) return;

        const timeSinceCall = Date.now() - lastCall.startTime;
        // If they return within 2 hours, ask to log
        if (timeSinceCall < 2 * 60 * 60 * 1000) {
            // Fetch pending activities for this entity
            const activityRes = await safeApiCall(() => getActivities({
                entityId: lastCall.entityId,
                status: 'Pending',
                type: 'Call'
            }));
            const pendingActivities = extractList(activityRes.data);

            if (pendingActivities.length > 0) {
                Alert.alert(
                    "Call Finished",
                    `Call with ${lastCall.entityName} ended. How would you like to log the intelligence?`,
                    [
                        { text: "Not Now", onPress: () => setLastCall(null), style: "cancel" },
                        {
                            text: "📝 Manual Form",
                            onPress: () => {
                                const callData = { ...lastCall };
                                setLastCall(null);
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
                                const callData = { ...lastCall };
                                setLastCall(null);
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
                    `Log results for ${lastCall.entityName}?`,
                    [
                        { text: "No", onPress: () => setLastCall(null), style: "cancel" },
                        {
                            text: "📝 Manual",
                            onPress: () => {
                                const callData = { ...lastCall };
                                setLastCall(null);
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
                                const callData = { ...lastCall };
                                setLastCall(null);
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
            setLastCall(null);
        }
    };

    const initiateDial = (mobile: string) => {
        Linking.openURL(`tel:${mobile}`);
    };

    const trackCall = (mobile: string, entityId: string, entityType: string, entityName: string) => {
        // 1. Immediately open the dial pad (Enterprise Speed UX)
        initiateDial(mobile);

        // 2. Fetch info and show the banner in the background (like Truecaller)
        handleIncomingCall(mobile);

        // 3. Prepare for outcome prompt on return
        setLastCall({
            mobile,
            entityId,
            entityType,
            entityName,
            startTime: Date.now(),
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
