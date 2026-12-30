import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import BookingsScreen from '../bookings';
import api from '@/services/api';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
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
  printAsync: jest.fn(),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

const mockUseTheme = jest.fn(() => ({
  isDarkMode: false,
  theme: {
    background: '#F8FAFC',
    card: '#FFFFFF',
    border: '#F1F5F9',
    text: '#0F172A',
    textSecondary: '#475569',
    textLight: '#94A3B8',
    textMuted: '#64748B',
    primary: '#2563EB',
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({
    users: [{ _id: 'u1', id: 'u1', fullName: 'Sneha Koli', name: 'Sneha Koli' }],
    teams: [{ _id: 't1', id: 't1', name: 'Mohali Team' }],
  }),
}));

jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({
    projects: [{ _id: 'p1', id: 'p1', name: 'Green Meadows' }],
  }),
}));

jest.mock('@/services/api.helpers', () => ({
  extractList: (res: any) => {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.records)) return res.records;
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.data?.records)) return res.data.records;
    return [];
  },
  extractTotal: (res: any) => {
    if (!res) return 0;
    if (typeof res.totalCount === 'number') return res.totalCount;
    if (typeof res.total === 'number') return res.total;
    return Array.isArray(res?.records) ? res.records.length : Array.isArray(res?.data) ? res.data.length : 0;
  },
  safeApiCall: async (fn: () => Promise<any>) => {
    try {
      const res = await fn();
      return { data: res?.data ?? res, error: null };
    } catch (e: any) {
      return { data: null, error: e?.message || 'Error' };
    }
  },
  safeApiCallSingle: async (fn: () => Promise<any>) => {
    try {
      const res = await fn();
      return { data: res?.data ?? res, error: null };
    } catch (e: any) {
      return { data: null, error: e?.message || 'Error' };
    }
  },
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
  },
}));

describe('BookingsScreen', () => {
  const futureDate = new Date(Date.now() + 20 * 86400000).toISOString();
  const sampleBookings = [
    {
      _id: 'b1',
      id: 'BK-2026-01',
      status: 'Booked',
      health: 'On Track',
      type: 'Sale',
      dealDate: futureDate,
      property: { projectName: 'Green Meadows', unitNo: 'A-402' },
      customer: { buyer: { name: 'Rohan Malhotra' } },
      financials: {
        dealValue: 10000000,
        totalPaidAmount: 4000000,
        totalBalanceAmount: 6000000,
      },
    },
    {
      _id: 'b2',
      id: 'BK-2026-02',
      status: 'Registry',
      health: 'Critical',
      type: 'Sale',
      dealDate: futureDate,
      property: { projectName: 'Palm Greens', unitNo: 'B-101' },
      customer: { buyer: { name: 'Ananya Verma' } },
      financials: {
        dealValue: 18000000,
        totalPaidAmount: 18000000,
        totalBalanceAmount: 0,
      },
    },
  ];

  const sampleStats = {
    totalDealValue: 28000000,
    totalPaidValue: 22000000,
    totalBalanceValue: 6000000,
    totalCount: 2,
    pendingCount: 2,
    bookedCount: 5,
    agreementCount: 3,
    registryCount: 1,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});

    mockUseTheme.mockReturnValue({
      isDarkMode: false,
      theme: {
        background: '#F8FAFC',
        card: '#FFFFFF',
        border: '#F1F5F9',
        text: '#0F172A',
        textSecondary: '#475569',
        textLight: '#94A3B8',
        textMuted: '#64748B',
        primary: '#2563EB',
      },
    });

    (api.get as jest.Mock).mockImplementation((url: string, config?: any) => {
      if (url === '/bookings' || url.startsWith('/bookings?')) {
        const params = config?.params || {};
        const searchTerm = String(params.search || '').toLowerCase();
        const statusFilter = String(params.status || '').split(',').filter(Boolean);
        const healthFilter = String(params.health || '').split(',').filter(Boolean);
        const filteredRows = sampleBookings.filter((b) => {
          if (searchTerm && !JSON.stringify(b).toLowerCase().includes(searchTerm)) return false;
          if (statusFilter.length > 0 && !statusFilter.includes(b.status)) return false;
          if (healthFilter.length > 0 && !healthFilter.includes(b.health)) return false;
          return true;
        });
        return Promise.resolve({
          data: {
            data: filteredRows,
            totalCount: filteredRows.length,
            facets: {
              statuses: [
                { value: 'Booked', count: 1 },
                { value: 'Registry', count: 1 },
              ],
              healths: [
                { value: 'On Track', count: 1 },
                { value: 'Critical', count: 1 },
              ],
            },
          },
        });
      }
      if (url === '/bookings/dashboard/stats') {
        return Promise.resolve({ data: { data: sampleStats } });
      }
      if (url === '/bookings/b1') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              _id: 'b1',
              financials: { dealValue: 10000000, commissionSeller: 1, commissionBuyer: 1 },
              transactions: [{ paymentPurpose: 'Token Amount', amount: 500000, paymentMode: 'RTGS', paidDate: futureDate }],
              paymentSchedule: [{ id: '1', label: 'Agreement Milestone', dueAmount: 2000000, dueDate: '2026-12-30', status: 'Pending', paidAmount: 0 }],
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Navy Hero Header, KPIs, quick filter presets, and preserves every BookingCard field', async () => {
    const { getByText, getAllByText } = render(<BookingsScreen />);

    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    expect(getByText('Command Centre')).toBeTruthy();
    expect(getByText('Bookings, Collections & Ledger')).toBeTruthy();

    // Quick preset strip (Web CRM parity)
    expect(getByText('All Post-Sales')).toBeTruthy();
    expect(getByText('At Risk & Escalations')).toBeTruthy();
    expect(getByText('Overdue & Balance Pending')).toBeTruthy();

    // KPI Cards
    expect(getByText('Total Value')).toBeTruthy();
    expect(getByText('Collected')).toBeTruthy();
    expect(getByText('Pending')).toBeTruthy();
    expect(getByText('Total Deals')).toBeTruthy();

    // BookingCard fields
    expect(getByText('A-402')).toBeTruthy();
    expect(getByText('Green Meadows')).toBeTruthy();
    expect(getByText('BOOKED')).toBeTruthy();
    expect(getByText('On Track')).toBeTruthy();
    expect(getByText('Rohan Malhotra')).toBeTruthy();
    expect(getByText('40%')).toBeTruthy();
    expect(getByText('Balance Due')).toBeTruthy();
    expect(getAllByText('DOCS').length).toBeGreaterThanOrEqual(1);
    expect(getAllByText('PAY').length).toBeGreaterThanOrEqual(1);
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('Failed to fetch'), expect.anything());
  });

  it('renders cleanly in Black/Dark theme (#121212)', async () => {
    mockUseTheme.mockReturnValue({
      isDarkMode: true,
      theme: {
        background: '#121212',
        card: '#181818',
        border: 'rgba(255, 255, 255, 0.08)',
        text: '#FFFFFF',
        textSecondary: '#D1D1D1',
        textLight: '#A0A0A0',
        textMuted: '#A0A0A0',
        primary: '#1DB954',
      } as any,
    });

    const { getByText } = render(<BookingsScreen />);
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    expect(getByText('Command Centre')).toBeTruthy();
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('Failed to fetch'), expect.anything());
  });

  it('opens BookingFilterModal, applies multi-filters + server query params, shows active chips, and clears', async () => {
    const { getByText, getByLabelText, queryByText } = render(<BookingsScreen />);
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    // Tap quick preset pill first
    fireEvent.press(getByText('At Risk & Escalations'));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/bookings',
        expect.objectContaining({
          params: expect.objectContaining({ health: 'At Risk,Delayed,Critical' }),
        })
      )
    );
    expect(getByText('BK-2026-02')).toBeTruthy();
    expect(queryByText('BK-2026-01')).toBeNull();

    // Clear All chips
    fireEvent.press(getByText('Clear All'));
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    // Open Enterprise BookingFilterModal
    fireEvent.press(getByLabelText('Open booking filters'));
    expect(getByText('Booking Filters & Sort')).toBeTruthy();
    expect(getByText('Highest Deal Value')).toBeTruthy();

    fireEvent.press(getByText('Registry (1)'));
    fireEvent.press(getByText('Highest Deal Value'));
    fireEvent.press(getByText('Apply Filters (1)'));

    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/bookings',
        expect.objectContaining({
          params: expect.objectContaining({
            status: 'Registry',
            sortBy: 'totalDealAmount',
          }),
        })
      )
    );
    expect(getByText('Stage: Registry')).toBeTruthy();
    expect(getByText('Sort: Highest Deal Value')).toBeTruthy();
    expect(getByText('BK-2026-02')).toBeTruthy();
    expect(queryByText('BK-2026-01')).toBeNull();
  });

  it('opens dedicated Sort modal from Hero Sort button and sorts via Web CRM options', async () => {
    const { getByText, getByLabelText, queryByText } = render(<BookingsScreen />);
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    fireEvent.press(getByLabelText('Sort bookings'));
    expect(getByText('Sort Bookings')).toBeTruthy();
    expect(getByText('Highest Balance Due')).toBeTruthy();
    expect(getByText('Highest Commission Pending')).toBeTruthy();
    expect(getByText('Health Risk (Critical First)')).toBeTruthy();

    fireEvent.press(getByText('Highest Balance Due'));

    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(
        '/bookings',
        expect.objectContaining({
          params: expect.objectContaining({ sortBy: 'totalBalanceAmount' }),
        })
      )
    );
    expect(getByText('Sort: Highest Balance Due')).toBeTruthy();

    fireEvent.press(getByText('Sort: Highest Balance Due'));
    expect(queryByText('Sort: Highest Balance Due')).toBeNull();
  });

  it('supports Analytics tab, Ledger view, Documents modal, Add button, and PaymentScheduleDrawer', async () => {
    const { getByText, getAllByText, getByLabelText } = render(<BookingsScreen />);
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());

    // Header Add booking button
    fireEvent.press(getByLabelText('Add booking'));
    expect(mockPush).toHaveBeenCalledWith('/add-booking');

    // Open consolidated Accounts Cashbook tab inside Bookings
    fireEvent.press(getByText('Accounts'));
    expect(getByText('Sale Ledger')).toBeTruthy();
    expect(getByText('Rent Collections')).toBeTruthy();
    expect(getByText('Owner Statements')).toBeTruthy();

    // Open Analytics tab
    fireEvent.press(getByText('Analytics'));
    expect(getByText('Conversion Pipeline')).toBeTruthy();
    expect(getByText('Registry Rate')).toBeTruthy();

    // Back to Deals & open Documents modal
    fireEvent.press(getByText('Deals'));
    fireEvent.press(getAllByText('DOCS')[0]);
    expect(getByText('Generate Documents')).toBeTruthy();
    expect(getByText('Token (Short Agreement)')).toBeTruthy();

    // Open PaymentScheduleDrawer via PAY
    fireEvent.press(getAllByText('PAY')[0]);
    await waitFor(() => expect(getByText('Payment Schedule')).toBeTruthy());
    expect(getByText('Commission Tracker')).toBeTruthy();
  });

  it('auto-reloads bookings list when SyncEvents.BOOKING_UPDATED is emitted', async () => {
    const { getByText } = render(<BookingsScreen />);
    await waitFor(() => expect(getByText('BK-2026-01')).toBeTruthy());
    const initialCalls = (api.get as jest.Mock).mock.calls.filter(([u]: any[]) => u === '/bookings').length;

    const { DeviceEventEmitter } = require('react-native');
    DeviceEventEmitter.emit('booking-updated', { bookingId: 'bk-new-99' });

    await waitFor(() => {
      const nextCalls = (api.get as jest.Mock).mock.calls.filter(([u]: any[]) => u === '/bookings').length;
      expect(nextCalls).toBeGreaterThan(initialCalls);
    });
  });
});
