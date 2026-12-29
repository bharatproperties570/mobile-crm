import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { TABS_CONFIG } from '@/app/(tabs)/_layout';
import { RentalScreenHeader } from '@/components/RentalAccessGuard';
import BookingsScreen from '@/app/(tabs)/bookings';
import AccountsScreen from '@/app/(tabs)/accounts';
import CompanyDetailScreen from '@/app/company-detail';
import api from '@/services/api';
import { getRentalCommandTelemetry } from '@/services/dashboard.service';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearchParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  Tabs: Object.assign(({ children }: any) => children, { Screen: () => null }),
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => false }),
  useNavigation: () => ({ canGoBack: () => false }),
  useLocalSearchParams: () => mockSearchParams,
  useFocusEffect: (cb: any) => {
    const ReactLocal = require('react');
    ReactLocal.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@shopify/flash-list', () => {
  const { FlatList } = require('react-native');
  return { FlashList: FlatList };
});

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
      borderStrong: '#CBD5E1',
      text: '#0F172A',
      textLight: '#64748B',
      textSecondary: '#475569',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [], teams: [], findUser: () => null, findTeam: () => null }),
}));
jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({ projects: [] }),
}));
jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({ getLookupValue: (_t: string, v: any) => (typeof v === 'string' ? v : '—') }),
}));
jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));
jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ isAdmin: true, hasRentalCapability: () => true, canAccessTab: () => true }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/services/bookings.service', () => ({
  getBookings: jest.fn().mockResolvedValue({ data: [], totalCount: 0, stats: {} }),
  closeBooking: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn().mockResolvedValue({ data: [] }),
}));
jest.mock('@/services/dashboard.service', () => ({
  getRentalCommandTelemetry: jest.fn().mockResolvedValue({
    dashboard: { periodKey: '2026-12', kpis: { activeTenanciesCount: 9 } },
    performance: {
      monthlyCollectionRatePercent: 93,
      occupancyRatePercent: 87,
      outstandingRentAgeing: { days1To30: 15000, days31To60: 5000, days61Plus: 0 },
    },
  }),
}));
jest.mock('@/services/rentalField.service', () => ({
  refreshOverdueRentSchedules: jest.fn().mockResolvedValue({}),
  expireOverdueReservations: jest.fn().mockResolvedValue({}),
  generateRentObligations: jest.fn().mockResolvedValue({}),
  getFieldCommandSummary: jest.fn().mockResolvedValue({}),
  getTenancies: jest.fn().mockResolvedValue([]),
  getRentObligations: jest.fn().mockResolvedValue([]),
  getRentalOwnerStatements: jest.fn().mockResolvedValue([]),
  getRentalSettlements: jest.fn().mockResolvedValue([]),
  getRentalSettlementEligibility: jest.fn().mockResolvedValue({ eligible: true }),
  recordManualRentalPayment: jest.fn().mockResolvedValue({}),
  approveRentalOwnerStatement: jest.fn().mockResolvedValue({}),
  generateRentalOwnerStatement: jest.fn().mockResolvedValue({}),
  createRentalSettlement: jest.fn().mockResolvedValue({}),
  releaseRentalSettlement: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/hooks/usePaginatedSearch', () => ({
  usePaginatedSearch: () => ({
    items: [],
    setItems: jest.fn(),
    search: '',
    setSearch: jest.fn(),
    setFilters: jest.fn(),
    loading: false,
    searching: false,
    filtering: false,
    revalidating: false,
    refreshing: false,
    loadingMore: false,
    loadMore: jest.fn(),
    refresh: jest.fn(),
    reload: jest.fn(),
  }),
}));
jest.mock('@/hooks/useDetailTabSync', () => ({
  useDetailTabSync: () => ({
    activeTab: 7,
    tabScrollViewRef: { current: null },
    contentScrollViewRef: { current: null },
    onTabPress: jest.fn(),
    shouldRenderTab: () => true,
    scrollProps: {},
  }),
}));
jest.mock('@/utils/detailCache', () => ({
  readDetailSnapshot: jest.fn().mockResolvedValue(null),
  writeDetailSnapshot: jest.fn().mockResolvedValue(undefined),
  getDetailMemoryCache: jest.fn().mockReturnValue(null),
  getSeededDetailEntity: jest.fn().mockReturnValue(null),
}));

describe('Phase 3 — Mobile Consolidation & rental-field Decommission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = {};
  });

  it('keeps rental-field out of TABS_CONFIG and routes fallback headers to activities?field=today', () => {
    const names = TABS_CONFIG.map((t) => t.name);
    expect(names).not.toContain('rental-field');
    expect(names).toContain('accounts');

    const { fireEvent } = require('@testing-library/react-native');
    const { UNSAFE_getAllByType } = render(<RentalScreenHeader title="Inspections" />);
    const { TouchableOpacity } = require('react-native');
    fireEvent.press(UNSAFE_getAllByType(TouchableOpacity)[0]);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/activities?field=today');
  });

  it('BookingsScreen honors type=Rental&view=Analytics params and displays Rental Portfolio & Ageing telemetry', async () => {
    mockSearchParams = { type: 'Rental', view: 'Analytics' };
    (api.get as jest.Mock).mockResolvedValue({ data: { stats: { totalBookings: 4, registryCount: 2 } } });

    const { findByText } = render(<BookingsScreen />);
    await waitFor(() => {
      expect(getRentalCommandTelemetry).toHaveBeenCalled();
    });
    expect(await findByText(/Rental Portfolio & Ageing/i)).toBeTruthy();
    expect(await findByText('93%')).toBeTruthy();
    expect(await findByText('87%')).toBeTruthy();
  });

  it('AccountsScreen honors mode=settlements route parameter', async () => {
    mockSearchParams = { mode: 'settlements' };
    (api.get as jest.Mock).mockResolvedValue({ data: { data: {} } });

    const { findByText } = render(<AccountsScreen />);
    expect(await findByText(/Settlements & 2230/i)).toBeTruthy();
  });

  it('CompanyDetailScreen fetches /rental/companies/:id/summary and renders Corporate Rental Portfolio tab', async () => {
    mockSearchParams = { id: 'comp-101' };
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-101') {
        return Promise.resolve({ data: { success: true, data: { _id: 'comp-101', name: 'Acme Realty Pvt Ltd', employees: [] } } });
      }
      if (url === '/rental/companies/comp-101/summary') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              contactCount: 3,
              mandates: [{ _id: 'm1', mandateNumber: 'RMND-10', expectedMonthlyRent: 45000, status: 'Active' }],
              tenancies: [{ _id: 't1', tenancyNumber: 'RTEN-10', monthlyRent: 45000, status: 'Active' }],
              statements: [],
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true, data: [] } });
    });

    const { findByText } = render(<CompanyDetailScreen />);
    expect(await findByText(/Corporate Rental Portfolio \(3 Linked Contacts\)/i)).toBeTruthy();
    expect(await findByText(/RTEN-10/i)).toBeTruthy();
    expect(await findByText(/RMND-10/i)).toBeTruthy();
  });
});
