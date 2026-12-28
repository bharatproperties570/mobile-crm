import { useCallback, useEffect, useRef, useState } from "react";
import { InteractionManager, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from "react-native";

export interface UseDetailTabSyncOptions {
    tabCount: number;
    pageWidth: number;
    initialTab?: number;
}

/**
 * Keeps horizontal paged detail sections synchronized with the header tab bar
 * across Web, iOS, and Android.
 *
 * `onMomentumScrollEnd` alone misses slow drags on native and is unreliable on
 * React Native Web, so we listen to `onScroll` (throttled), `onScrollEndDrag`,
 * and `onMomentumScrollEnd`, while suppressing intermediate animated frames
 * triggered by programmatic `onTabPress` / `jumpToTab` calls.
 */
export function useDetailTabSync({
    tabCount,
    pageWidth,
    initialTab = 0,
}: UseDetailTabSyncOptions) {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [visitedTabs, setVisitedTabs] = useState<Record<number, boolean>>(() => ({ [initialTab]: true }));
    const [backgroundHydrated, setBackgroundHydrated] = useState(false);
    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);

    const programmaticTargetRef = useRef<number | null>(null);
    const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const markTabVisited = useCallback((idx: number) => {
        setVisitedTabs((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }));
    }, []);

    useEffect(() => {
        let cancelled = false;
        const scheduleHydration = () => {
            if (!cancelled) setBackgroundHydrated(true);
        };
        if (typeof InteractionManager?.runAfterInteractions === "function") {
            const handle = InteractionManager.runAfterInteractions(scheduleHydration);
            return () => {
                cancelled = true;
                handle?.cancel?.();
            };
        }
        Promise.resolve().then(scheduleHydration);
        return () => {
            cancelled = true;
        };
    }, []);

    const clearProgrammaticLock = useCallback(() => {
        programmaticTargetRef.current = null;
        if (clearTimerRef.current) {
            clearTimeout(clearTimerRef.current);
            clearTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => {
            if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
        };
    }, []);

    const jumpToTab = useCallback(
        (index: number, animated = true) => {
            if (index < 0 || index >= tabCount) return;
            markTabVisited(index);
            setActiveTab(index);

            if (pageWidth <= 0) return;

            if (animated) {
                programmaticTargetRef.current = index;
                if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
                clearTimerRef.current = setTimeout(() => {
                    programmaticTargetRef.current = null;
                    clearTimerRef.current = null;
                }, 450);
            } else {
                clearProgrammaticLock();
            }

            contentScrollViewRef.current?.scrollTo({
                x: index * pageWidth,
                animated,
            });
        },
        [tabCount, pageWidth, clearProgrammaticLock, markTabVisited]
    );

    const onTabPress = useCallback(
        (index: number) => {
            jumpToTab(index, true);
        },
        [jumpToTab]
    );

    const syncFromOffset = useCallback(
        (offsetX: number, forceFinalize = false) => {
            if (pageWidth <= 0 || tabCount <= 0) return;
            const rawIndex = Math.round(offsetX / pageWidth);
            const clampedIndex = Math.max(0, Math.min(tabCount - 1, rawIndex));

            const target = programmaticTargetRef.current;
            if (target !== null) {
                const distanceToTarget = Math.abs(offsetX - target * pageWidth);
                if (forceFinalize || distanceToTarget <= 2) {
                    clearProgrammaticLock();
                    if (!forceFinalize) {
                        markTabVisited(target);
                        setActiveTab((prev) => (prev !== target ? target : prev));
                    }
                }
                return;
            }

            markTabVisited(clampedIndex);
            setActiveTab((prev) => (prev !== clampedIndex ? clampedIndex : prev));
        },
        [pageWidth, tabCount, clearProgrammaticLock, markTabVisited]
    );

    const onScrollBeginDrag = useCallback(() => {
        clearProgrammaticLock();
    }, [clearProgrammaticLock]);

    const onScroll = useCallback(
        (event: NativeSyntheticEvent<NativeScrollEvent>) => {
            const offsetX = event?.nativeEvent?.contentOffset?.x;
            if (typeof offsetX === "number" && Number.isFinite(offsetX)) {
                syncFromOffset(offsetX, false);
            }
        },
        [syncFromOffset]
    );

    const onScrollEnd = useCallback(
        (event: NativeSyntheticEvent<NativeScrollEvent>) => {
            const offsetX = event?.nativeEvent?.contentOffset?.x;
            if (typeof offsetX === "number" && Number.isFinite(offsetX)) {
                syncFromOffset(offsetX, true);
            }
        },
        [syncFromOffset]
    );

    const shouldRenderTab = useCallback(
        (index: number) => activeTab === index || Boolean(visitedTabs[index]) || backgroundHydrated,
        [activeTab, visitedTabs, backgroundHydrated]
    );

    return {
        activeTab,
        setActiveTab,
        tabScrollViewRef,
        contentScrollViewRef,
        onTabPress,
        jumpToTab,
        onScroll,
        shouldRenderTab,
        scrollProps: {
            onScrollBeginDrag,
            onScroll,
            onScrollEndDrag: onScrollEnd,
            onMomentumScrollEnd: onScrollEnd,
            scrollEventThrottle: 16 as const,
        },
    };
}
