import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import BookingDetailScreen from '../booking-detail';
import api from '@/services/api';
import * as Print from 'expo-print';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useLocalSearchParams: () => ({ id: '64a1b2c3d4e5f67890123456' }),
  useFocusEffect: (cb: any) => {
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
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
  };
});

jest.mock('expo-print', () => ({
  printAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: jest.fn((_t: string, v: any) => String(v || '—')),
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({
    findUser: jest.fn(() => ({ fullName: 'Suraj Keshwar' })),
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('BookingDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/document?')) {
        return Promise.resolve({ data: '<html><body>Token Receipt</body></html>' });
      }
      if (url.startsWith('/bookings/')) {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              _id: '64a1b2c3d4e5f67890123456',
              applicationNo: 'BK-2026-88',
              type: 'Sale',
              status: 'Booked',
              bookingDate: '2026-12-20T00:00:00.000Z',
              unitNumber: 'E-31',
              project: { _id: 'p1', name: 'Sector 29' },
              lead: { _id: 'l1', firstName: 'Rohan', lastName: 'Malhotra', mobile: '9876543210' },
              salesAgent: 'u1',
              financials: { dealValue: 15000000, totalPaidAmount: 5000000, totalBalanceAmount: 10000000 },
              paymentSchedule: [
                { _id: 's1', label: 'Token Amount', dueAmount: 5000000, paidAmount: 5000000, status: 'Paid' },
              ],
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('renders Booking detail hero, financials, and prints Token Receipt HTML without errors', async () => {
    const { getByText, getAllByText } = render(<BookingDetailScreen />);

    await waitFor(() => expect(getByText('Rohan Malhotra')).toBeTruthy());

    expect(getAllByText('BK-2026-88').length).toBeGreaterThanOrEqual(1);
    expect(getByText('Total Deal Value')).toBeTruthy();
    expect(getByText('Overview')).toBeTruthy();
    expect(getAllByText('Documents').length).toBeGreaterThanOrEqual(1);

    fireEvent.press(getAllByText('Documents')[0]);
    await waitFor(() => expect(getByText('Token / Payment Receipt')).toBeTruthy());

    fireEvent.press(getByText('Token / Payment Receipt'));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/bookings/64a1b2c3d4e5f67890123456/document?type=Token%20Receipt'
      )
    );
    expect(Print.printAsync).toHaveBeenCalledWith({
      html: '<html><body>Token Receipt</body></html>',
    });
  });
});
