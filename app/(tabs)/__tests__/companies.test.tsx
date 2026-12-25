import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CompaniesScreen from '../companies';
import { getCompanies } from '@/services/companies.service';
import { getCompanyGroups } from '@/services/companyGroups.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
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
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
  };
});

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

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [] }),
}));

const COMP_TYPE_ID = '64c100000000000000000001';
const IND_ID = '64c100000000000000000002';
const CITY_ID = '64c100000000000000000003';
const STATE_ID = '64c100000000000000000004';

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [COMP_TYPE_ID]: 'Developer',
        [IND_ID]: 'Real Estate',
        [CITY_ID]: 'Panchkula',
        [STATE_ID]: 'Haryana',
      };
      const idStr = typeof val === 'object' && val !== null ? String(val._id || '') : String(val ?? '');
      if (map[idStr]) return map[idStr];
      if (/^[a-f0-9]{24}$/i.test(idStr)) return '—';
      return idStr || '—';
    },
  }),
}));

jest.mock('@/components/FilterModal', () => () => null);

jest.mock('@/services/companies.service', () => ({
  getCompanies: jest.fn(),
  updateCompany: jest.fn(),
}));

jest.mock('@/services/companyGroups.service', () => ({
  getCompanyGroups: jest.fn(),
  bulkAssignCompanies: jest.fn(),
  createCompanyGroup: jest.fn(),
  deleteCompanyGroup: jest.fn(),
}));

describe('CompaniesScreen Lead-Style UI & Full Data Preservation', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (getCompanyGroups as jest.Mock).mockResolvedValue({
      data: [{ _id: 'grp-1', name: 'VIP Brokers', color: '#6366F1', category: 'Broker' }],
    });
    (getCompanies as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'comp-1',
          name: 'Apex Realtors',
          isVerifiedBroker: true,
          companyType: 'Channel Partner',
          industry: 'Real Estate Agent',
          relationshipType: 'Channel Partner',
          groups: ['grp-1'],
          phones: [{ phoneNumber: '9876543210' }],
          emails: [{ address: 'hello@apexrealtors.in' }],
          addresses: {
            registeredOffice: { city: 'Chandigarh', state: 'Punjab' },
          },
        },
      ],
    });
  });

  it('renders Lead-style navy hero, tabs, all company card data, swipe actions, and Action Hub', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getAllByText, getByLabelText, getByText } = render(<CompaniesScreen />);

    await waitFor(() => expect(getByText('Apex Realtors')).toBeTruthy(), { timeout: 4000 });

    // Hero & tabs
    expect(getByText('Companies')).toBeTruthy();
    expect(getByText('1 industry partners')).toBeTruthy();
    expect(getByText('All')).toBeTruthy();
    expect(getByText('Verified')).toBeTruthy();
    expect(getByText('Partners')).toBeTruthy();
    expect(getByText('Developers')).toBeTruthy();

    // Preserved CompanyCard fields
    expect(getByText('Channel Partner • Real Estate Agent')).toBeTruthy();
    expect(getByText('VIP BROKERS')).toBeTruthy();
    expect(getByText('9876543210')).toBeTruthy();
    expect(getByText('hello@apexrealtors.in')).toBeTruthy();
    expect(getByText(/Chandigarh/)).toBeTruthy();

    // Swipe actions
    expect(getByText('Call')).toBeTruthy();
    expect(getByText('WhatsApp')).toBeTruthy();

    // Action triggers
    fireEvent.press(getByLabelText('Add company'));
    expect(mockPush).toHaveBeenCalledWith('/add-company');

    fireEvent.press(getByLabelText('Actions for Apex Realtors'));
    expect(getByText('Add Employee')).toBeTruthy();
    expect(getAllByText('Verified')).toHaveLength(2);

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('resolves raw 24-hex ObjectIds on company cards into human-readable lookup values', async () => {
    (getCompanies as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          _id: 'comp-2',
          name: 'Horizon Estates',
          companyType: COMP_TYPE_ID,
          industry: IND_ID,
          phones: [{ phoneNumber: '9988001122' }],
          addresses: {
            registeredOffice: { city: CITY_ID, state: STATE_ID },
          },
        },
      ],
    });

    const { getByText, queryByText } = render(<CompaniesScreen />);
    await waitFor(() => expect(getByText('Horizon Estates')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Developer • Real Estate')).toBeTruthy();
    expect(getByText('Panchkula, Haryana')).toBeTruthy();
    expect(queryByText(COMP_TYPE_ID)).toBeNull();
    expect(queryByText(CITY_ID)).toBeNull();
  });
});
