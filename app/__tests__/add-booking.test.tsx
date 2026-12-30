import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AddBookingScreen from '../add-booking';
import api from '../../services/api';

const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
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

jest.mock('../../context/ThemeContext', () => ({
  useTheme: () => ({ theme: { background: '#FFFFFF', text: '#0F172A' }, isDark: false }),
  SPACING: { field: 16, inputHeight: 52 },
}));

jest.mock('../../context/ProjectContext', () => ({
  useProjects: () => ({
    projects: [
      {
        _id: 'proj-1',
        name: 'HUDA Sector 17',
        blocks: [{ name: 'Block A' }, { name: 'Block B' }],
        address: { city: 'Kurukshetra' },
      },
    ],
    loading: false,
  }),
}));

jest.mock('../../context/UserContext', () => ({
  useUsers: () => ({
    users: [{ _id: 'user-1', fullName: 'Vikram RM' }],
    loading: false,
  }),
}));

jest.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

describe('AddBookingScreen enterprise speed & Project -> Block -> Deal cascade', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockImplementation((url: string, config?: any) => {
      if (url.startsWith('/contacts')) {
        return Promise.resolve({
          data: { data: [{ _id: 'contact-1', name: 'Aarav Buyer', mobile: '9876543210' }] },
        });
      }
      if (url === '/deals') {
        expect(config?.params?.project).toBe('HUDA Sector 17');
        return Promise.resolve({
          data: {
            records: [
              {
                _id: 'deal-a101',
                dealId: 'SELL-101',
                projectName: 'HUDA Sector 17',
                block: 'Block A',
                unitNo: '101',
                price: 8500000,
                stage: 'Negotiation',
                inventoryId: { _id: 'inv-101', unitNo: '101', block: 'Block A' },
                owner: { _id: 'owner-1', name: 'Ramesh Owner', fatherName: 'Suresh' },
              },
              {
                _id: 'deal-b202',
                dealId: 'SELL-202',
                projectName: 'HUDA Sector 17',
                block: 'Block B',
                unitNo: '202',
                price: 9200000,
                stage: 'Open',
                inventoryId: { _id: 'inv-202', unitNo: '202', block: 'Block B' },
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
  });

  it('opens immediately without blocking spinner, skips heavy rental/deal preloads on Sale, and omits duplicate deal picker on Step 0', async () => {
    const { getByText, queryByText } = render(<AddBookingScreen />);

    // Renders Step 0 immediately without waiting on network
    expect(getByText('Client & Deal Context')).toBeTruthy();
    expect(getByText('CONTINUE')).toBeTruthy();
    expect(queryByText('SYNCING ENTERPRISE CORE...')).toBeNull();
    expect(queryByText('LINK EXISTING DEAL (OPTIONAL)')).toBeNull();

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/contacts?limit=40');
    });

    const calledUrls = (api.get as jest.Mock).mock.calls.map((c) => c[0]);
    expect(calledUrls.some((u: string) => u.startsWith('/deals'))).toBe(false);
    expect(calledUrls.some((u: string) => u.includes('/rental'))).toBe(false);
  });

  it('cascades Project Name -> Block -> Deal (Unit Number) cleanly on Step 1', async () => {
    const { getByText, queryByText } = render(<AddBookingScreen />);

    // Advance to Step 1 (Deal)
    fireEvent.press(getByText('CONTINUE'));
    expect(getByText('Deal Selection')).toBeTruthy();

    // Open Project selector and choose HUDA Sector 17
    fireEvent.press(getByText('Select Project Name...'));
    await waitFor(() => expect(getByText('HUDA Sector 17')).toBeTruthy());
    fireEvent.press(getByText('HUDA Sector 17'));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/deals', {
        params: { project: 'HUDA Sector 17', limit: 500, sortBy: 'unitNo', sortOrder: 'asc' },
      });
    });

    // Select Block A
    fireEvent.press(getByText('Select Block...'));
    await waitFor(() => expect(getByText('Block A')).toBeTruthy());
    fireEvent.press(getByText('Block A'));

    // Open Deal (Unit No.) modal -> should show Unit 101 from Block A, NOT Unit 202 from Block B
    fireEvent.press(getByText('Select Deal (Unit Number)...'));
    await waitFor(() => expect(getByText('Unit 101 · SELL-101')).toBeTruthy());
    expect(queryByText('Unit 202 · SELL-202')).toBeNull();

    fireEvent.press(getByText('Unit 101 · SELL-101'));

    await waitFor(() => {
      expect(getByText(/Owner: Ramesh Owner/)).toBeTruthy();
    });
  });

  it('loads Real Estate Agents for Channel Partner, shows Token Receipt & deducts Token in Remaining Balance', async () => {
    (api.get as jest.Mock).mockImplementation((url: string, config?: any) => {
      if (url === '/contacts' && config?.params?.role === 'realEstateAgents') {
        return Promise.resolve({
          data: {
            success: true,
            records: [{ _id: 'cp-agent-1', name: 'Rajesh', surname: 'Realtor', phones: [{ number: '9815000033' }] }],
          },
        });
      }
      if (url.startsWith('/contacts')) {
        return Promise.resolve({
          data: {
            records: [{ _id: 'c-1', name: 'Mohan', surname: 'Buyer', mobile: '9999999999' }],
          },
        });
      }
      if (url.startsWith('/users')) {
        return Promise.resolve({
          data: { data: [{ _id: 'u-1', fullName: 'Active RM', status: 'Active' }] },
        });
      }
      if (url.startsWith('/teams')) {
        return Promise.resolve({
          data: { data: [{ _id: 'team-1', name: 'Sector 17 Desk' }] },
        });
      }
      if (url.startsWith('/lookups')) {
        return Promise.resolve({
          data: { data: [{ _id: 'bank-1', lookup_value: 'HDFC Bank' }] },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    const { getByText, getAllByPlaceholderText, getAllByDisplayValue, UNSAFE_getAllByType } = render(<AddBookingScreen />);

    // Step 0 -> Step 1 -> Step 2 (Financials)
    fireEvent.press(getByText('CONTINUE'));
    fireEvent.press(getByText('CONTINUE'));

    // Enter Deal Value and Token Amount -> Token Receipt block renders and Remaining Balance deducts Token
    const [dealValueInput, tokenAmountInput] = getAllByPlaceholderText('₹ 0.00');
    fireEvent.changeText(dealValueInput, '5000000');
    fireEvent.changeText(tokenAmountInput, '250000');

    await waitFor(() => {
      expect(getByText('TOKEN RECEIPT & LEDGER SYNC')).toBeTruthy();
      expect(getByText(/₹\s?47,50,000|₹\s?4,750,000/)).toBeTruthy();
    });

    // Step 2 -> Step 3 (Brokerage & Partner) and enable Channel Partner switch -> fetches role=realEstateAgents
    fireEvent.press(getByText('CONTINUE'));
    const switches = UNSAFE_getAllByType(require('react-native').Switch);
    fireEvent(switches[0], 'valueChange', true);

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/contacts', { params: { role: 'realEstateAgents', limit: 150 } });
      expect(getByText('Rajesh Realtor')).toBeTruthy();
    });
  });

  it('pre-fills proposedRent from Owner Approved VisitBatch selectedPropertyId in Rent mode', async () => {
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url.startsWith('/rental/mandates')) {
        return Promise.resolve({
          data: {
            success: true,
            data: [{
              _id: 'mnd-1',
              mandateNumber: 'MND-501',
              expectedRent: 50000,
              propertyId: { _id: 'prop-1', unitNo: '804', block: 'Block B', projectId: 'proj-1' },
            }],
          },
        });
      }
      if (url.startsWith('/rental/visit-batches')) {
        return Promise.resolve({
          data: {
            success: true,
            data: [{
              _id: 'vb-1',
              batchNumber: 'VB-804',
              selectedPropertyId: { _id: 'prop-1', unitNo: '804', block: 'Block B', projectId: 'proj-1' },
              selectedMandateId: { _id: 'mnd-1', expectedRent: 50000 },
              tenantLeadId: { _id: 'lead-1', firstName: 'Rohan' },
              application: {
                applicationStatus: 'Owner Approved',
                proposedRent: 62000,
                proposedDeposit: 124000,
                leaseMonths: 11,
              },
            }],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    const { getByText, getAllByDisplayValue } = render(<AddBookingScreen />);
    fireEvent.press(getByText('Rent'));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/rental/mandates', { params: { status: 'Active', limit: 50 } });
      expect(api.get).toHaveBeenCalledWith('/rental/visit-batches?limit=50');
      expect(getByText(/VB-804 · Rohan · 804/)).toBeTruthy();
    });

    fireEvent.press(getByText(/VB-804 · Rohan · 804/));

    // Step 0 -> Step 1 -> Step 2 (Rental Financials) should carry proposedRent 62000 & securityDeposit 124000
    fireEvent.press(getByText('CONTINUE'));
    fireEvent.press(getByText('CONTINUE'));

    await waitFor(() => {
      expect(getAllByDisplayValue('62000').length).toBeGreaterThanOrEqual(2);
      expect(getAllByDisplayValue('124000').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('activates missing Rental Mandate inline on Step 1 when Rent Deal unit lacks an Active Mandate', async () => {
    (api.get as jest.Mock).mockImplementation((url: string) => {
      if (url.startsWith('/deals')) {
        return Promise.resolve({
          data: {
            records: [{
              _id: 'deal-154',
              dealId: 'DEAL-154',
              projectName: 'HUDA Sector 17',
              block: 'Second Block',
              unitNo: '154',
              intent: 'Rent',
              price: 26000,
              stage: 'Open',
              inventoryId: { _id: 'inv-154', unitNo: '154', block: 'Second Block' },
            }],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    (api.post as jest.Mock) = jest.fn().mockResolvedValue({
      data: {
        success: true,
        data: {
          mandate: { _id: 'mnd-154', status: 'Active', propertyId: 'inv-154' },
        },
      },
    });

    const { getByText, queryByText } = render(<AddBookingScreen />);
    fireEvent.press(getByText('Rent'));
    fireEvent.press(getByText('CONTINUE'));

    fireEvent.press(getByText('Select Project Name...'));
    await waitFor(() => expect(getByText('HUDA Sector 17')).toBeTruthy());
    fireEvent.press(getByText('HUDA Sector 17'));

    await waitFor(() => expect(getByText('Select Block...')).toBeTruthy());
    fireEvent.press(getByText('Select Block...'));
    await waitFor(() => expect(getByText('Second Block')).toBeTruthy());
    fireEvent.press(getByText('Second Block'));

    fireEvent.press(getByText('Select Deal (Unit Number)...'));
    await waitFor(() => expect(getByText('Unit 154 · DEAL-154')).toBeTruthy());
    fireEvent.press(getByText('Unit 154 · DEAL-154'));

    await waitFor(() => {
      expect(getByText('Sync & Activate Mandate (Go Live)')).toBeTruthy();
    });

    fireEvent.press(getByText('Sync & Activate Mandate (Go Live)'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/rental/deals/deal-154/sync-mandate',
        expect.objectContaining({ autoActivate: true, mandateType: 'Exclusive' })
      );
      expect(queryByText('Sync & Activate Mandate (Go Live)')).toBeNull();
    });
  });
});
