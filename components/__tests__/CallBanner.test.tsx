import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import CallBanner, { CallBannerInfo } from '../CallBanner';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
    useRouter: () => ({ push: mockPush }),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }),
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

describe('CallBanner — Phase 2 Enterprise UI, Route Safety & No Auto-Dial Loop', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    const matchedInfo: CallBannerInfo = {
        name: 'Rohan Verma',
        mobile: '+91 9876543210',
        type: 'Deal',
        entityId: 'deal-1',
        isMatched: true,
        isIncoming: true,
        direction: 'Incoming Call',
        pendingActivityId: 'act-9',
        contexts: {
            Lead: {
                name: 'Rohan Verma',
                entityId: 'lead-1',
                projectName: '65f000000000000000000099', // raw OID must be stripped
                intent: 'Buy',
                budget: 4500000,
                status: 'Hot Lead',
            },
            Deal: {
                name: 'Rohan Verma',
                entityId: 'deal-1',
                projectName: 'Green Homes',
                unitNumber: 'E-31',
                intent: 'Sell',
                budget: '₹1.25 Cr',
                status: 'Negotiation',
            },
            Contact: {
                name: 'Rohan Verma',
                entityId: 'contact-1',
                intent: 'Business',
                status: 'Verified',
            },
            Activity: {
                name: 'Follow-up Call',
                entityId: 'act-9',
                intent: 'Call',
                status: 'Pending',
                subCategory: '26/12/2026',
                projectName: 'Discuss site visit timing',
            },
        },
    };

    it('renders matched caller without auto-dial countdown and supports Contact/Activity routes cleanly', () => {
        const onClose = jest.fn();
        const onDial = jest.fn();

        const { getByText, getByLabelText, queryByText } = render(
            <CallBanner info={matchedInfo} onClose={onClose} onDial={onDial} />
        );

        expect(getByText('INCOMING CALL')).toBeTruthy();
        expect(getByText('₹1.25 Cr')).toBeTruthy();
        expect(queryByText(/Cancel Auto-Dial/)).toBeNull();

        // Advance timers > 3s to confirm no accidental auto-dial loop fires
        jest.advanceTimersByTime(4000);
        expect(onDial).not.toHaveBeenCalled();

        // Switch to Lead tab & verify raw OID is suppressed while INR lakh format renders
        fireEvent.press(getByLabelText('Lead context'));
        expect(queryByText('65f000000000000000000099')).toBeNull();
        expect(getByText('₹45.00L')).toBeTruthy();

        // Switch to Contact tab & verify View Full navigates to /contact-detail
        fireEvent.press(getByLabelText('Contact context'));
        fireEvent.press(getByLabelText('View Full'));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/contact-detail', params: { id: 'contact-1' } });

        // Switch to Activity tab & verify View Full navigates to /activity/[id] (not /activities-detail)
        fireEvent.press(getByLabelText('Activity context'));
        fireEvent.press(getByLabelText('View Full'));
        expect(mockPush).toHaveBeenCalledWith('/activity/act-9');

        // Log Result uses pendingActivityId & direction
        fireEvent.press(getByLabelText('Log Result'));
        expect(mockPush).toHaveBeenCalledWith({
            pathname: '/outcome',
            params: expect.objectContaining({
                id: 'act-9',
                entityId: 'deal-1',
                actType: 'Call',
                mobile: '+91 9876543210',
                direction: 'Incoming Call',
            }),
        });

        // Explicit manual dial icon triggers onDial once
        fireEvent.press(getByLabelText('Dial number'));
        expect(onDial).toHaveBeenCalledWith('+91 9876543210');
    });

    it('shows Unsaved Number briefing and + Save as Lead CTA for unmatched callers (never /anonymous-detail)', () => {
        const onClose = jest.fn();
        const unknownInfo: CallBannerInfo = {
            name: 'Unknown Caller',
            mobile: '9811112222',
            type: 'Anonymous',
            entityId: '',
            isMatched: false,
            isIncoming: true,
            contexts: {},
        };

        const { getByText, getByLabelText, queryByLabelText } = render(
            <CallBanner info={unknownInfo} onClose={onClose} />
        );

        expect(getByText('UNSAVED NUMBER')).toBeTruthy();
        expect(getByText('Unmatched Phone Number')).toBeTruthy();
        expect(queryByLabelText('View Full')).toBeNull();

        fireEvent.press(getByLabelText('Save as Lead'));
        expect(mockPush).toHaveBeenCalledWith({
            pathname: '/add-lead',
            params: {
                mobile: '9811112222',
                name: '',
            },
        });
    });
});
