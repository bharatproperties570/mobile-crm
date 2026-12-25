import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ContactsScreen from '../(tabs)/contacts';
import { getContacts } from '@/services/contacts.service';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return {
    Swipeable: ({ children, renderLeftActions, renderRightActions }: any) => (
      <View>
        {children}
        {renderLeftActions ? <View testID="swipe-left">{renderLeftActions()}</View> : null}
        {renderRightActions ? <View testID="swipe-right">{renderRightActions()}</View> : null}
      </View>
    ),
  };
});

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      borderStrong: '#CBD5E1',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: (_type: string, val: any) => (typeof val === 'string' ? val : val?.lookup_value || '—'),
    getLookupsByType: () => [],
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [] }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/components/FilterModal', () => () => null);

jest.mock('@/services/activities.service', () => ({
  getOrCreateCallActivity: jest.fn(),
}));

jest.mock('@/services/contacts.service', () => ({
  getContacts: jest.fn(),
  contactFullName: (c: any) => c?.fullName || [c?.name, c?.surname].filter(Boolean).join(' ') || 'Unknown',
  contactPhone: (c: any) => c?.phones?.[0]?.number || c?.mobile || '',
  contactEmail: (c: any) => c?.emails?.[0]?.address || c?.email || '',
  lookupVal: (v: any) => (typeof v === 'string' ? v : v?.lookup_value || v?.name || '—'),
  updateContact: jest.fn(),
}));

describe('ContactsScreen Contact-Detail-Style UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getContacts as jest.Mock).mockResolvedValue({
      data: {
        records: [
          {
            _id: 'c-1',
            name: 'Rohan',
            surname: 'Kapoor',
            fullName: 'Rohan Kapoor',
            phones: [{ number: '9811112222' }],
            emails: [{ address: 'rohan@kapoor.in' }],
            company: 'Kapoor Holdings',
            designation: 'Partner',
            tags: ['Hot'],
            stage: 'Active',
          },
          {
            _id: 'c-2',
            name: 'Neha',
            surname: 'Verma',
            fullName: 'Neha Verma',
            phones: [{ number: '9876500000' }],
            stage: 'New',
          },
        ],
        total: 2,
      },
    });
  });

  it('renders navy Contact Details style hero, underline segment tabs, contact cards with quick actions, and filters cleanly', async () => {
    const { getAllByText, getByText, getByPlaceholderText, queryByText } = render(<ContactsScreen />);

    await waitFor(() => expect(getByText('Rohan Kapoor')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Contacts')).toBeTruthy();
    expect(getByText('2 CRM Relationships')).toBeTruthy();
    expect(getByText('All')).toBeTruthy();
    expect(getByText('Individual')).toBeTruthy();
    expect(getByText('Business')).toBeTruthy();

    expect(getByText('9811112222')).toBeTruthy();
    expect(getByText('rohan@kapoor.in')).toBeTruthy();
    expect(getByText('Partner • Kapoor Holdings')).toBeTruthy();
    expect(getByText('Hot')).toBeTruthy();

    // Call / SMS on right swipe and WhatsApp / Email on left swipe (removed from card body)
    expect(getAllByText('Call').length).toBe(2);
    expect(getAllByText('SMS').length).toBe(2);
    expect(getAllByText('WhatsApp').length).toBe(2);
    expect(getAllByText('Email').length).toBe(2);

    // Filter to Business contacts only
    fireEvent.press(getByText('Business'));
    expect(getByText('Rohan Kapoor')).toBeTruthy();
    expect(queryByText('Neha Verma')).toBeNull();

    // Filter to All and search
    fireEvent.press(getByText('All'));
    fireEvent.changeText(getByPlaceholderText('Search name, phone, company...'), 'Neha');
    expect(getByText('Neha Verma')).toBeTruthy();
    expect(queryByText('Rohan Kapoor')).toBeNull();
  });
});
