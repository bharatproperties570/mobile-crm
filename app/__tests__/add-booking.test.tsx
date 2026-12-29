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
});
