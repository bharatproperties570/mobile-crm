import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import api from '@/services/api';
import { createRentalTenancyBooking, getMandates, getRentalTenantLeads } from '@/services/rentalField.service';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

jest.mock('@/context/ThemeContext', () => ({
  SPACING: { field: 14, inputHeight: 50 },
  useTheme: () => ({
    isDark: false,
    theme: {
      background: '#FFFFFF',
      card: '#FFFFFF',
      cardBg: '#FFFFFF',
      inputBg: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#94A3B8',
      primary: '#2563EB',
      error: '#DC2626',
    },
  }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    propertyConfig: {
      Residential: { subCategories: [{ name: 'Apartment', types: [] }] },
    },
    masterFields: { floorLevels: ['Ground Floor'], floorPlans: ['Bedroom'] },
    getLookupValue: (_t: string, v: any) => String(v || ''),
    getLookupsByType: () => [],
    lookups: [],
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({
    users: [{ _id: 'u1', fullName: 'RM Rahul' }],
    loading: false,
    findUser: () => ({ fullName: 'RM Rahul' }),
    findTeam: () => ({ name: 'Rental Team' }),
  }),
}));

jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({
    projects: [{ _id: '507f1f77bcf86cd799439011', name: 'Central Park', blocks: ['Tower A'] }],
    loading: false,
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock('@/services/rentalField.service', () => ({
  createRentalTenancyBooking: jest.fn(),
  getRentalTenantLeads: jest.fn(),
  getMandates: jest.fn(),
}));

jest.mock('@/services/bookings.service', () => ({
  getBookingById: jest.fn(),
  addBooking: jest.fn(),
  updateBooking: jest.fn(),
}));

import AddInventoryScreen from '@/app/add-inventory';
import AddBookingScreen from '@/app/add-booking';

describe('Phase 1 Mobile Core Forms — Rental Intent & Booking Contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url.startsWith('/inventory?project=')) {
        return Promise.resolve({
          data: { data: [{ _id: '507f1f77bcf86cd799439022', unitNo: 'A-401' }] },
        });
      }
      if (url.startsWith('/contacts')) {
        return Promise.resolve({
          data: { data: [{ _id: '507f1f77bcf86cd799439033', name: 'Owner Test' }] },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    (getRentalTenantLeads as jest.Mock).mockResolvedValue([
      { _id: '507f1f77bcf86cd799439044', firstName: 'Rohan', lastName: 'Tenant', mobile: '9999999999' },
    ]);
    (getMandates as jest.Mock).mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439055',
        mandateNumber: 'MND-001',
        expectedRent: 42000,
        expectedSecurityDeposit: 84000,
        propertyId: {
          _id: '507f1f77bcf86cd799439022',
          unitNo: 'A-401',
          projectId: '507f1f77bcf86cd799439011',
        },
      },
    ]);
    (createRentalTenancyBooking as jest.Mock).mockResolvedValue({ _id: 'ten-new-1' });
  });

  it('AddInventoryScreen exposes Listing Intent selector and Expected Monthly Rent when For Rent is selected', async () => {
    const { getByText, getAllByText, queryAllByText } = render(<AddInventoryScreen />);

    await waitFor(() => expect(getByText(/Listing Intent/)).toBeTruthy());
    expect(queryAllByText(/Expected Monthly Rent/i)).toHaveLength(0);

    fireEvent.press(getByText('For Rent'));

    await waitFor(() => {
      expect(getAllByText(/Expected Monthly Rent/i).length).toBeGreaterThan(0);
    });
  });

  it('AddBookingScreen switches cleanly to Rental Lease contract and posts to /rental/tenancies', async () => {
    const { getByText, queryByText } = render(<AddBookingScreen />);

    await waitFor(() => expect(getByText('Rent')).toBeTruthy());
    fireEvent.press(getByText('Rent'));

    await waitFor(() => {
      expect(getByText('SEARCH TENANT LEAD')).toBeTruthy();
      expect(getByText('PREFILL FROM LIVE RENTAL MANDATE (OPTIONAL)')).toBeTruthy();
    });

    // Select Mandate prefill + Tenant Lead
    fireEvent.press(getByText(/A-401 · ₹42,000\/mo/i));
    fireEvent.press(getByText('Rohan Tenant'));

    // Jump to Financials step (Step 2): should show Rental Lease fields and hide Sale fields
    fireEvent.press(getByText('Financials'));
    await waitFor(() => {
      expect(getByText('LEASE START DATE')).toBeTruthy();
      expect(getByText('MONTHLY RENT (₹)')).toBeTruthy();
      expect(getByText('SECURITY DEPOSIT (₹)')).toBeTruthy();
    });
    expect(queryByText('TOTAL DEAL VALUE')).toBeNull();
    expect(queryByText('TOKEN AMOUNT')).toBeNull();

    // Jump to Brokerage step (Step 3): should show Owner/Tenant fixed brokerage instead of Seller %
    fireEvent.press(getByText('Brokerage'));
    await waitFor(() => {
      expect(getByText('OWNER BROKERAGE (₹)')).toBeTruthy();
      expect(getByText('TENANT BROKERAGE (₹)')).toBeTruthy();
    });
    expect(queryByText('SELLER BROKERAGE (%)')).toBeNull();

    // Finalize Rental Reservation
    fireEvent.press(getByText('Confirm'));
    await waitFor(() => expect(getByText('FINALIZE BOOKING')).toBeTruthy());
    fireEvent.press(getByText('FINALIZE BOOKING'));

    await waitFor(() => {
      expect(createRentalTenancyBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          propertyId: '507f1f77bcf86cd799439022',
          tenantLeadId: '507f1f77bcf86cd799439044',
          monthlyRent: 42000,
          securityDepositAmount: 84000,
        })
      );
    });
  });
});
