import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import CompanyDetailScreen from '../company-detail';
import api from '@/services/api';
import { getActivities } from '@/services/activities.service';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'comp-100' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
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

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#2563EB',
      success: '#10B981',
      danger: '#EF4444',
    },
  }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

const DESIG_ID = '64d100000000000000000001';

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [DESIG_ID]: 'Senior Sales Director',
      };
      const idStr = typeof val === 'object' && val !== null ? String(val._id || '') : String(val ?? '');
      if (map[idStr]) return map[idStr];
      if (/^[a-f0-9]{24}$/i.test(idStr)) return '—';
      return idStr || '—';
    },
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
}));

describe('CompanyDetailScreen Lead-Style UI Parity', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    const sampleCompany = {
      _id: 'comp-100',
      name: 'Apex Builders Pvt Ltd',
      companyType: 'Developer',
      industry: 'Real Estate',
      companySubCategory: 'Residential Luxury',
      phones: [{ phoneNumber: '9811223344' }],
      emails: [{ address: 'info@apexbuilders.in' }],
      panNumber: 'ABCDE1234F',
      gstNumber: '07ABCDE1234F1Z5',
      cinNumber: 'U45201DL2020PTC123456',
      website: 'https://apexbuilders.in',
      owner: { fullName: 'Sneha Koli' },
      teams: [{ name: 'Enterprise Desk' }],
      source: 'Direct',
      isPreferredPartner: true,
      authorizedSignatory: {
        name: 'Vikram Sethi',
        mobile: '9811223399',
        email: 'vikram@apexbuilders.in',
      },
      addresses: {
        registeredOffice: {
          hNo: 'Plot 18',
          street: 'Sector 18',
          city: 'Gurugram',
          state: 'Haryana',
          pincode: '122015',
        },
      },
      employees: [
        { _id: 'emp-1', fullName: 'Vikram Sethi', designation: DESIG_ID },
      ],
    };

    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/companies/comp-100') return Promise.resolve({ data: { success: true, data: sampleCompany } });
      if (url === '/projects') return Promise.resolve({ data: { data: [{ _id: 'p-1', name: 'Apex Heights', category: 'High Rise' }] } });
      if (url === '/companies/comp-100/associated-assets') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              properties: [
                {
                  _id: 'i-assoc-1',
                  unitNo: 'B-202',
                  status: 'Available',
                  projectName: 'Apex Heights',
                  price: 18500000,
                  associates: [{ contact: 'emp-1', relationship: 'Partner' }],
                },
              ],
              deals: [],
            },
          },
        });
      }
      if (url === '/deals') return Promise.resolve({ data: { records: [{ _id: 'd-100001', stage: 'Closed', price: 25000000, projectName: { name: 'Apex Heights' } }] } });
      if (url === '/inventory') {
        return Promise.resolve({
          data: {
            records: [
              {
                _id: 'i-1',
                unitNo: 'T1-901',
                status: 'Available',
                projectName: 'Apex Heights',
                price: 25000000,
                owners: ['emp-1'],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    (getActivities as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'c-act-1',
          type: 'Task',
          subject: 'Sign Channel Partner MOU',
          description: 'Review final commercial terms',
          status: 'Pending',
          createdAt: '2026-03-21T10:00:00.000Z',
        },
      ],
    });
  });

  it('renders Lead-style hero header, Activities timeline with Tasks/Notes filters, and all preserved company sections', async () => {
    const { getAllByText, getByText, getByLabelText, queryByText } = render(<CompanyDetailScreen />);

    await waitFor(() => expect(getByText('Apex Builders Pvt Ltd')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Company Details')).toBeTruthy();
    expect(getByText('GST: 07ABCDE1234F1Z5')).toBeTruthy();
    expect(getByText('Developer')).toBeTruthy();
    expect(getByText(/Real Estate · Preferred Partner/)).toBeTruthy();

    ['Activities', 'Overview', 'Address', 'Employees', 'Deals', 'Inventory', 'Projects'].forEach((tab) =>
      expect(getAllByText(tab).length).toBeGreaterThanOrEqual(1)
    );

    expect(getByText('Enterprise Desk')).toBeTruthy();
    expect(getByText('Sneha Koli')).toBeTruthy();
    expect(getAllByText('Apex Heights').length).toBeGreaterThanOrEqual(3);
    expect(getByText('Senior Sales Director')).toBeTruthy();
    expect(queryByText(DESIG_ID)).toBeNull();
    expect(getByText('Owned Inventory')).toBeTruthy();
    expect(getByText('Associated Inventory')).toBeTruthy();
    expect(getByText('Unit T1-901')).toBeTruthy();
    expect(getByText('Unit B-202')).toBeTruthy();
    expect(queryByText('₹1.85Cr')).toBeNull();
    expect(getByText(/Sign Channel Partner MOU/)).toBeTruthy();

    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();
  });
});
