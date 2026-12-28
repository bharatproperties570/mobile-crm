import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import PostCallOutcomeSheet, { PostCallSession, formatCallDuration } from '../PostCallOutcomeSheet';
import { addActivity, completeActivity } from '@/services/activities.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
    useRouter: () => ({ push: mockPush }),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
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

jest.mock('@/services/activities.service', () => ({
    completeActivity: jest.fn(),
    addActivity: jest.fn(),
}));

describe('PostCallOutcomeSheet — Phase 3 5-Second Disposition & Follow-up Scheduling', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('formats call durations cleanly', () => {
        expect(formatCallDuration(0)).toBe('Ended');
        expect(formatCallDuration(42)).toBe('42s');
        expect(formatCallDuration(84)).toBe('1m 24s');
    });

    it('completes pending activity via completeActivity and schedules optional next follow-up', async () => {
        (completeActivity as jest.Mock).mockResolvedValueOnce({ success: true });
        (addActivity as jest.Mock).mockResolvedValueOnce({ success: true, data: { _id: 'fu-1' } });
        const onClose = jest.fn();

        const session: PostCallSession = {
            sessionId: 'sess-1',
            mobile: '9876543210',
            entityId: 'lead-1',
            entityType: 'Lead',
            entityName: 'Asha Sharma',
            direction: 'Outgoing Call',
            startTime: Date.now() - 84_000,
            durationSec: 84,
            pendingActivityId: 'act-55',
        };

        const { getByText, getByLabelText } = render(
            <PostCallOutcomeSheet session={session} onClose={onClose} />
        );

        expect(getByText(/Asha Sharma/)).toBeTruthy();
        fireEvent.press(getByLabelText('Select outcome Follow-up'));
        fireEvent.changeText(getByLabelText('Call summary note'), 'Requested brochure for Sector 82');
        fireEvent.press(getByLabelText('Follow up Tomorrow 11 AM'));

        await act(async () => {
            fireEvent.press(getByLabelText('Save Call Log'));
        });

        await waitFor(() => {
            expect(completeActivity).toHaveBeenCalledWith('act-55', {
                outcome: 'Follow-up Required',
                completionNotes: 'Requested brochure for Sector 82 · Duration: 1m 24s',
            });
            expect(addActivity).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'Call',
                    entityType: 'Lead',
                    entityId: 'lead-1',
                    status: 'Pending',
                    dueTime: '11:00',
                }),
                expect.objectContaining({ idempotencyKey: expect.any(String) })
            );
            expect(onClose).toHaveBeenCalled();
        });
    });

    it('hands off to full /outcome form if backend requires stage fields', async () => {
        (completeActivity as jest.Mock).mockResolvedValueOnce({ requiresForm: true, missingFields: ['budget'] });
        const onClose = jest.fn();

        const session: PostCallSession = {
            sessionId: 'sess-2',
            mobile: '9811112222',
            entityId: 'lead-2',
            entityType: 'Lead',
            entityName: 'Vikram',
            direction: 'Incoming Call',
            startTime: Date.now() - 30_000,
            durationSec: 30,
            pendingActivityId: 'act-99',
        };

        const { getByLabelText } = render(
            <PostCallOutcomeSheet session={session} onClose={onClose} />
        );

        await act(async () => {
            fireEvent.press(getByLabelText('Save Call Log'));
        });

        await waitFor(() => {
            expect(Alert.alert).toHaveBeenCalledWith(
                'Additional Stage Fields Required',
                expect.any(String)
            );
            expect(mockPush).toHaveBeenCalledWith({
                pathname: '/outcome',
                params: expect.objectContaining({
                    id: 'act-99',
                    entityId: 'lead-2',
                    entityType: 'Lead',
                }),
            });
        });
    });

    it('creates completed call activity directly when no pending activity exists and supports JARVIS AI handoff', async () => {
        (addActivity as jest.Mock).mockResolvedValueOnce({ success: true, data: { _id: 'act-new' } });
        const onClose = jest.fn();

        const session: PostCallSession = {
            sessionId: 'sess-3',
            mobile: '9991333570',
            entityId: 'deal-7',
            entityType: 'Deal',
            entityName: 'Green Homes E-31',
            direction: 'Outgoing Call',
            startTime: Date.now() - 45_000,
            durationSec: 45,
            pendingActivityId: null,
        };

        const { getByLabelText } = render(
            <PostCallOutcomeSheet session={session} onClose={onClose} />
        );

        fireEvent.press(getByLabelText('Analyze with JARVIS AI'));
        expect(mockPush).toHaveBeenCalledWith({
            pathname: '/outcome',
            params: expect.objectContaining({
                id: 'new',
                entityId: 'deal-7',
                entityType: 'Deal',
                jarvisAutoAnalyze: 'true',
            }),
        });

        await act(async () => {
            fireEvent.press(getByLabelText('Save Call Log'));
        });

        await waitFor(() => {
            expect(completeActivity).not.toHaveBeenCalled();
            expect(addActivity).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'Call',
                    entityType: 'Deal',
                    entityId: 'deal-7',
                    status: 'Completed',
                    completionResult: 'Interested',
                }),
                expect.objectContaining({ idempotencyKey: expect.stringMatching(/^post_call_/) })
            );
        });
    });
});
