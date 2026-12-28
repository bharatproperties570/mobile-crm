import React from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Text, TouchableOpacity } from 'react-native';
import { CallTrackingProvider, useCallTracking } from '../CallTrackingContext';
import { lookupCallerInfo } from '@/services/contacts.service';
import { getActivities } from '@/services/activities.service';

jest.mock('expo-router', () => ({
    useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/context/ThemeContext', () => ({
    useTheme: () => ({
        isDarkMode: false,
        paletteId: 'default',
        theme: {
            background: '#F8FAFC',
            card: '#FFFFFF',
            border: '#E2E8F0',
            text: '#0F172A',
            textSecondary: '#475569',
            textLight: '#64748B',
            primary: '#2563EB',
            heroBg: '#0B1E3D',
        },
    }),
}));

jest.mock('@/services/contacts.service', () => ({
    lookupCallerInfo: jest.fn(),
}));

jest.mock('@/services/activities.service', () => ({
    getActivities: jest.fn(),
    completeActivity: jest.fn(),
    addActivity: jest.fn(),
}));

function Harness() {
    const {
        trackCall,
        openPostCallSheet,
        simulateIncomingCall,
        activeBanner,
        postCallSession,
    } = useCallTracking();

    return (
        <>
            <Text testID="banner-name">{activeBanner?.name || 'none'}</Text>
            <Text testID="post-call-name">{postCallSession?.entityName || 'none'}</Text>
            <Text testID="post-call-id">{postCallSession?.sessionId || 'none'}</Text>
            <TouchableOpacity
                testID="trigger-track"
                onPress={() => trackCall('9876543210', 'lead-1', 'Lead', 'Karan Bedi')}
            />
            <TouchableOpacity
                testID="trigger-simulate"
                onPress={() => simulateIncomingCall('9876543210')}
            />
            <TouchableOpacity
                testID="trigger-post-call"
                onPress={() =>
                    openPostCallSheet({
                        mobile: '9876543210',
                        entityId: 'lead-1',
                        entityType: 'Lead',
                        entityName: 'Karan Bedi',
                        pendingActivityId: 'act-1',
                    })
                }
            />
        </>
    );
}

describe('CallTrackingContext — Phase 3 Unified Call Session & Zero Duplicate Alerts', () => {
    jest.setTimeout(15000);
    let appStateListener: ((next: string) => void) | null = null;

    beforeEach(() => {
        jest.clearAllMocks();
        appStateListener = null;
        jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type: any, cb: any) => {
            appStateListener = cb;
            return { remove: jest.fn() } as any;
        });
        (lookupCallerInfo as jest.Mock).mockResolvedValue({
            name: 'Karan Bedi',
            mobile: '9876543210',
            type: 'Lead',
            entityId: 'lead-1',
            isMatched: true,
            contexts: { Lead: { name: 'Karan Bedi', entityId: 'lead-1' } },
        });
        (getActivities as jest.Mock).mockResolvedValue({ data: [{ _id: 'act-1', subject: 'Follow-up' }] });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('opens PostCallOutcomeSheet without Alert.alert and deduplicates duplicate triggers within 45s', async () => {
        const { getByTestId } = render(
            <CallTrackingProvider>
                <Harness />
            </CallTrackingProvider>
        );

        // Simulate incoming call -> sets CallBanner cleanly
        await act(async () => {
            fireEvent.press(getByTestId('trigger-simulate'));
        });
        await waitFor(() => expect(getByTestId('banner-name').props.children).toBe('Karan Bedi'));
        expect(Alert.alert).not.toHaveBeenCalled();

        // Trigger post-call sheet once -> dismisses banner and sets session
        await act(async () => {
            fireEvent.press(getByTestId('trigger-post-call'));
        });
        expect(getByTestId('post-call-name').props.children).toBe('Karan Bedi');
        expect(getByTestId('banner-name').props.children).toBe('none');
        const firstSessionId = getByTestId('post-call-id').props.children;

        // Second call within 45s dedup window must be ignored
        await act(async () => {
            fireEvent.press(getByTestId('trigger-post-call'));
        });
        expect(getByTestId('post-call-id').props.children).toBe(firstSessionId);
        expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('ignores instant (< 4s) dialer cancel returns and opens PostCallOutcomeSheet on return after real call', async () => {
        const nowSpy = jest.spyOn(Date, 'now');
        let currentNow = 1_700_000_000_000;
        nowSpy.mockImplementation(() => currentNow);

        const { getByTestId } = render(
            <CallTrackingProvider>
                <Harness />
            </CallTrackingProvider>
        );

        await act(async () => {
            fireEvent.press(getByTestId('trigger-track'));
        });
        expect(Linking.openURL).toHaveBeenCalledWith('tel:9876543210');

        // Background + quick return after 1.5s -> should NOT nag agent
        await act(async () => {
            appStateListener?.('background');
        });
        currentNow += 1_500;
        await act(async () => {
            appStateListener?.('active');
        });
        expect(getByTestId('post-call-name').props.children).toBe('none');

        // Background + real 20s call return -> opens PostCallOutcomeSheet (never Alert.alert)
        await act(async () => {
            appStateListener?.('background');
        });
        currentNow += 20_000;
        await act(async () => {
            appStateListener?.('active');
        });

        await waitFor(() => {
            expect(getByTestId('post-call-name').props.children).toBe('Karan Bedi');
        });
        expect(Alert.alert).not.toHaveBeenCalled();
    });
});
