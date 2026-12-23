import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ContactsScreen from '../contacts';
import { getContacts } from '@/services/contacts.service';

const mockTrackCall = jest.fn();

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

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-gesture-handler', () => {
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    Swipeable: ReactLib.forwardRef(({ children, renderLeftActions, renderRightActions }: any, ref: any) => {
      ReactLib.useImperativeHandle(ref, () => ({ close: jest.fn() }));
      return (
        <View>
          {children}
          {renderLeftActions ? renderLeftActions() : null}
          {renderRightActions ? renderRightActions() : null}
        </View>
      );
    }),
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
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: mockTrackCall }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: () => '—',
    getLookupsByType: () => [],
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [] }),
}));

jest.mock('@/components/FilterModal', () => () => null);

jest.mock('@/services/activities.service', () => ({
  getOrCreateCallActivity: jest.fn(),
}));

jest.mock('@/services/contacts.service', () => ({
  getContacts: jest.fn(),
  updateContact: jest.fn(),
  contactFullName: (c: any) => c.fullName || [c.name, c.surname].filter(Boolean).join(' ') || 'Unnamed',
  contactPhone: (c: any) => c.phones?.[0]?.number || c.mobile || c.phone || '',
  contactEmail: (c: any) => c.emails?.[0]?.address || c.email || '',
  lookupVal: (v: any) => (typeof v === 'string' ? v : v?.lookup_value || ''),
}));

describe('ContactsScreen PII Logging & Action Integrity (M16-R2.24 WP1)', () => {
  const sampleContact = {
    _id: 'contact-1',
    name: 'Priya',
    surname: 'Sharma',
    fullName: 'Priya Sharma',
    phones: [{ number: '9876543210' }],
    emails: [{ address: 'priya.sharma@example.com' }],
    stage: 'warm',
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (getContacts as jest.Mock).mockResolvedValue({
      records: [sampleContact],
      total: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves dial, SMS, WhatsApp, and email actions while never console-logging phone or email PII', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getByText } = render(<ContactsScreen />);

    await waitFor(() => {
      expect(getByText('Priya Sharma')).toBeTruthy();
    }, { timeout: 5000 });

    fireEvent.press(getByText('WhatsApp'));
    fireEvent.press(getByText('SMS'));
    fireEvent.press(getByText('Email'));
    fireEvent.press(getByText('Call'));

    expect(Linking.openURL).toHaveBeenCalledWith('whatsapp://send?phone=919876543210');
    expect(Linking.openURL).toHaveBeenCalledWith('sms:9876543210');
    expect(Linking.openURL).toHaveBeenCalledWith('mailto:priya.sharma@example.com');
    expect(mockTrackCall).toHaveBeenCalledWith('9876543210', 'contact-1', 'Contact', 'Priya Sharma');

    const serializedLogs = [
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]
      .flat()
      .map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry)))
      .join(' ');

    expect(serializedLogs).not.toContain('9876543210');
    expect(serializedLogs).not.toContain('priya.sharma@example.com');
    expect(serializedLogs).not.toContain('whatsapp://send');
    expect(serializedLogs).not.toContain('sms:');
    expect(serializedLogs).not.toContain('mailto:');
  });
});
