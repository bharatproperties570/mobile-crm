import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { getActivities } from "@/services/activities.service";
import { safeApiCall, extractList } from "@/services/api.helpers";
import { lookupCallerInfo, CallerInfo } from "@/services/contacts.service";
import CallBanner from "@/components/CallBanner";
import PostCallOutcomeSheet, { PostCallSession } from "@/components/PostCallOutcomeSheet";

export interface ActiveCallBannerInfo extends CallerInfo {
    direction?: 'Incoming Call' | 'Outgoing Call';
    isIncoming?: boolean;
    autoDial?: boolean;
}

export interface OpenPostCallOptions {
    mobile?: string;
    entityId?: string;
    entityType?: string;
    entityName: string;
    direction?: 'Incoming Call' | 'Outgoing Call' | 'Missed Call' | string;
    startTime?: number;
    durationSec?: number;
    pendingActivityId?: string | null;
}

interface CallTrackingContextType {
    trackCall: (mobile: string, entityId: string, entityType: string, entityName: string) => void;
    notifyIncomingCall: (mobile: string) => void;
    simulateIncomingCall: (mobile: string) => void;
    openPostCallSheet: (opts: OpenPostCallOptions) => void;
    closePostCallSheet: () => void;
    activeBanner: ActiveCallBannerInfo | null;
    postCallSession: PostCallSession | null;
    closeBanner: () => void;
    initiateDial: (mobile: string) => void;
}

const CallTrackingContext = createContext<CallTrackingContextType | undefined>(undefined);

const DEDUP_WINDOW_MS = 45_000;
const MIN_OUTGOING_APP_RETURN_MS = 4_000;

export function CallTrackingProvider({ children }: { children: React.ReactNode }) {
    const [activeBanner, setActiveBanner] = useState<ActiveCallBannerInfo | null>(null);
    const [postCallSession, setPostCallSession] = useState<PostCallSession | null>(null);
    const lookupAbortRef = useRef<AbortController | null>(null);
    const recentSessionMapRef = useRef<Map<string, number>>(new Map());
    const lastCallRef = useRef<{
        mobile: string;
        entityId: string;
        entityType: string;
        entityName: string;
        startTime: number;
        direction: string;
        pendingActivityId?: string | null;
    } | null>(null);

    const updateLastCall = (next: typeof lastCallRef.current) => {
        lastCallRef.current = next;
    };

    const openPostCallSheet = useCallback((opts: OpenPostCallOptions) => {
        const cleanDigits = String(opts.mobile || '').replace(/\D/g, '').slice(-10);
        const dedupKey = cleanDigits || opts.pendingActivityId || opts.entityId || opts.entityName;
        const now = Date.now();

        if (dedupKey) {
            const lastShownAt = recentSessionMapRef.current.get(dedupKey);
            if (lastShownAt && now - lastShownAt < DEDUP_WINDOW_MS) {
                return;
            }
            recentSessionMapRef.current.set(dedupKey, now);
            // Prune stale entries
            for (const [k, ts] of recentSessionMapRef.current.entries()) {
                if (now - ts >= DEDUP_WINDOW_MS) recentSessionMapRef.current.delete(k);
            }
        }

        const startTime = opts.startTime || now;
        const elapsedSec =
            typeof opts.durationSec === 'number'
                ? opts.durationSec
                : Math.max(0, Math.round((now - startTime) / 1000));

        setActiveBanner(null);
        setPostCallSession({
            sessionId: `${dedupKey || 'call'}_${now}`,
            mobile: opts.mobile || '',
            entityId: opts.entityId || '',
            entityType: opts.entityType || 'Lead',
            entityName: opts.entityName || 'CRM Caller',
            direction: opts.direction || 'Outgoing Call',
            startTime,
            durationSec: elapsedSec > 0 && elapsedSec < 7200 ? elapsedSec : undefined,
            pendingActivityId: opts.pendingActivityId || null,
        });
    }, []);

    const closePostCallSheet = useCallback(() => {
        setPostCallSession(null);
    }, []);

    const appState = useRef(AppState.currentState);
    const backgroundedAtRef = useRef<number | null>(null);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', nextAppState => {
            if (nextAppState.match(/inactive|background/)) {
                backgroundedAtRef.current = Date.now();
            } else if (
                appState.current.match(/inactive|background/) &&
                nextAppState === 'active'
            ) {
                const bgDuration = backgroundedAtRef.current ? Date.now() - backgroundedAtRef.current : 0;
                backgroundedAtRef.current = null;
                handleAppReturn(bgDuration);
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
                direction: overrideCall?.direction || activeCall?.direction || 'Outgoing Call',
                pendingActivityId: info.pendingActivityId || activeCall?.pendingActivityId || null,
            });
        } else {
            // Simulation/preview only sets CallBanner; real call-end hooks open PostCallOutcomeSheet
            if (overrideCall) {
                updateLastCall({
                    mobile,
                    entityId: info.entityId,
                    entityType: info.type,
                    entityName: info.name,
                    startTime: Date.now(),
                    direction: 'Incoming Call',
                    pendingActivityId: info.pendingActivityId || null,
                });
            }
        }
    };

    const notifyIncomingCall = useCallback((mobile: string) => {
        handleIncomingCall(mobile, { direction: 'Incoming Call', startTime: Date.now() });
    }, []);

    const simulateIncomingCall = useCallback((mobile: string) => {
        handleIncomingCall(mobile);
    }, []);

    const handleAppReturn = async (bgDurationMs = 0) => {
        const currentCall = lastCallRef.current;
        if (!currentCall) return;

        const timeSinceCall = Date.now() - currentCall.startTime;
        // Ignore accidental/cancelled instant dialer opens (< 4s) and stale (> 2h) calls
        if (timeSinceCall >= 2 * 60 * 60 * 1000) {
            updateLastCall(null);
            return;
        }
        if (bgDurationMs > 0 && bgDurationMs < MIN_OUTGOING_APP_RETURN_MS) {
            return;
        }

        const callSnapshot = { ...currentCall };
        updateLastCall(null);

        let pendingActId = callSnapshot.pendingActivityId || null;
        if (!pendingActId && callSnapshot.entityId && callSnapshot.entityId !== 'anonymous') {
            try {
                const activityRes = await safeApiCall(() => getActivities({
                    entityId: callSnapshot.entityId,
                    status: 'Pending',
                    type: 'Call',
                    limit: '1',
                }));
                const pendingActivities = extractList(activityRes.data);
                if (pendingActivities.length > 0) {
                    pendingActId = String(pendingActivities[0]._id);
                }
            } catch {
                // Non-fatal: still open quick disposition sheet
            }
        }

        openPostCallSheet({
            mobile: callSnapshot.mobile,
            entityId: callSnapshot.entityId,
            entityType: callSnapshot.entityType,
            entityName: callSnapshot.entityName,
            direction: callSnapshot.direction,
            startTime: callSnapshot.startTime,
            durationSec: Math.round(timeSinceCall / 1000),
            pendingActivityId: pendingActId,
        });
    };

    const initiateDial = useCallback((mobile: string) => {
        Linking.openURL(`tel:${mobile}`);
    }, []);

    const closeBanner = useCallback(() => {
        setActiveBanner(null);
    }, []);

    const handleIncomingCallRef = useRef<any>(null);
    handleIncomingCallRef.current = handleIncomingCall;

    const trackCall = useCallback((mobile: string, entityId: string, entityType: string, entityName: string) => {
        const startTime = Date.now();
        updateLastCall({
            mobile,
            entityId,
            entityType,
            entityName,
            startTime,
            direction: 'Outgoing Call'
        });

        initiateDial(mobile);

        handleIncomingCallRef.current?.(mobile, {
            entityId,
            entityType,
            entityName,
            startTime,
            direction: 'Outgoing Call'
        });
    }, [initiateDial]);

    const contextValue = useMemo(() => ({
        trackCall,
        notifyIncomingCall,
        simulateIncomingCall,
        openPostCallSheet,
        closePostCallSheet,
        activeBanner,
        postCallSession,
        closeBanner,
        initiateDial
    }), [
        trackCall,
        notifyIncomingCall,
        simulateIncomingCall,
        openPostCallSheet,
        closePostCallSheet,
        activeBanner,
        postCallSession,
        closeBanner,
        initiateDial
    ]);

    return (
        <CallTrackingContext.Provider value={contextValue}>
            {children}
            <CallBanner
                info={activeBanner}
                onClose={closeBanner}
                onDial={initiateDial}
            />
            <PostCallOutcomeSheet
                session={postCallSession}
                onClose={closePostCallSheet}
            />
        </CallTrackingContext.Provider>
    );
}

export const useCallTracking = () => {
    const context = useContext(CallTrackingContext);
    if (!context) throw new Error('useCallTracking must be used within CallTrackingProvider');
    return context;
};

export const useOptionalCallTracking = () => {
    return useContext(CallTrackingContext);
};
