import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import InventoryScreen from '../inventory';
import { getInventory } from '@/services/inventory.service';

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

jest.mock('@/components/MapComponent', () => ({
  MapView: () => null,
  Marker: () => null,
  Callout: () => null,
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
      success: '#10B981',
      warning: '#F59E0B',
      danger: '#EF4444',
    },
  }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupsByType: () => [],
    getLookupValue: (type: string, val: any) => {
      if (type === 'Status') return String(val || 'Available');
      if (type === 'Category') return 'Plot';
      if (type === 'SubCategory') return 'Residential';
      if (type === 'UnitType') return 'Corner Plot';
      return String(val || '—');
    },
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [], findUser: () => null }),
}));

jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({ projects: [] }),
}));

jest.mock('@/services/inventory.service', () => ({
  getInventory: jest.fn(),
  updateInventory: jest.fn(),
  getInventoryBlocks: jest.fn().mockResolvedValue(['Block A', 'Block B']),
}));

describe('InventoryScreen Lead-Style UI & Full Field Preservation', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (getInventory as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'inv-1',
          unitNo: 'A-101',
          projectName: 'Skyline Enclave',
          block: 'Block B',
          status: 'Available',
          sizeLabel: '250 Sq Yd',
          owners: [{ name: 'Rajesh Sharma', phones: [{ number: '9876543210' }] }],
          associates: [{ name: 'Vikram Singh', phones: [{ number: '9123456789' }] }],
        },
      ],
      activeCount: 1,
      inactiveCount: 0,
    });
  });

  it('renders Lead-style hero header, Active/Inactive metrics, all inventory card fields, swipe actions, and Action Hub', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getByLabelText, getByPlaceholderText, getByText } = render(<InventoryScreen />);

    await waitFor(() => expect(getByText('A-101')).toBeTruthy(), { timeout: 4000 });

    // Hero & quick filter metrics
    expect(getByText('Inventory')).toBeTruthy();
    expect(getByText('ACTIVE')).toBeTruthy();
    expect(getByText('INACTIVE')).toBeTruthy();
    expect(getByText('100%')).toBeTruthy();

    // Preserved InventoryCard fields
    expect(getByText('Residential · Corner Plot')).toBeTruthy();
    expect(getByText(/Skyline Enclave/)).toBeTruthy();
    expect(getByText(/Block B/)).toBeTruthy();
    expect(getByText('250 Sq Yd')).toBeTruthy();
    expect(getByText('Active')).toBeTruthy();
    expect(getByText('Rajesh Sharma')).toBeTruthy();
    expect(getByText(/9876543210/)).toBeTruthy();
    expect(getByText('Vikram Singh')).toBeTruthy();
    expect(getByText(/9123456789/)).toBeTruthy();

    // Swipe actions & search
    expect(getByText('Call')).toBeTruthy();
    expect(getByText('WhatsApp')).toBeTruthy();
    expect(getByPlaceholderText('Search project or unit...')).toBeTruthy();

    // Add button & Action Hub menu trigger
    fireEvent.press(getByLabelText('Add inventory'));
    expect(mockPush).toHaveBeenCalledWith('/add-inventory');

    fireEvent.press(getByLabelText('Actions for A-101'));
    expect(getByText('Builtup')).toBeTruthy();
    expect(getByText('Create Deal')).toBeTruthy();

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('renders populated contact-nested associates and Web CRM Sell/Rent/Lease deal card colors', async () => {
    (getInventory as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'inv-sell',
          unitNo: 'S-101',
          projectName: 'Skyline',
          block: 'A',
          status: 'Available',
          primaryDealIntent: 'sell',
          owners: [{ name: 'Owner One', phones: [{ number: '9800000001' }] }],
          associates: [
            {
              relationship: 'Brother',
              contact: { name: 'Assoc', surname: 'Brother', phones: [{ number: '9800000002' }] },
            },
          ],
        },
        {
          _id: 'inv-rent',
          unitNo: 'R-202',
          projectName: 'Skyline',
          block: 'B',
          status: 'Available',
          primaryDealIntent: 'rent',
        },
        {
          _id: 'inv-lease',
          unitNo: 'L-303',
          projectName: 'Skyline',
          block: 'C',
          status: 'Available',
          primaryDealIntent: 'lease',
        },
      ],
      activeCount: 3,
      inactiveCount: 0,
    });

    const { getByTestId, getByText } = render(<InventoryScreen />);
    await waitFor(() => expect(getByText('S-101')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Assoc Brother (Brother)')).toBeTruthy();
    expect(getByText(/9800000002/)).toBeTruthy();

    expect(StyleSheet.flatten(getByTestId('inventory-card-inv-sell').props.style)).toMatchObject({
      backgroundColor: '#ffe4e6',
      borderLeftColor: '#ec4899',
      borderLeftWidth: 4,
    });
    expect(StyleSheet.flatten(getByTestId('inventory-card-inv-rent').props.style)).toMatchObject({
      backgroundColor: '#fef9c3',
      borderLeftColor: '#f59e0b',
      borderLeftWidth: 4,
    });
    expect(StyleSheet.flatten(getByTestId('inventory-card-inv-lease').props.style)).toMatchObject({
      backgroundColor: '#dbeafe',
      borderLeftColor: '#3b82f6',
      borderLeftWidth: 4,
    });
  });

  it('aligns with Web CRM Inventory filters: opens InventoryFilterModal, syncs Active statusCategory, and applies Web sort options', async () => {
    const { getByLabelText, getByText, queryByText } = render(<InventoryScreen />);
    await waitFor(() => expect(getByText('A-101')).toBeTruthy(), { timeout: 4000 });

    // Open Web-CRM-aligned Sort modal (7 sort options)
    fireEvent.press(getByLabelText('Sort inventory'));
    expect(getByText('Unit Sequence')).toBeTruthy();
    expect(getByText('Size (Small to Large)')).toBeTruthy();
    expect(getByText('Price (High to Low)')).toBeTruthy();
    expect(getByText('Last Contacted')).toBeTruthy();
    fireEvent.press(getByText('Size (Small to Large)'));

    await waitFor(() => {
      expect(getInventory).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: 'size', sortOrder: '1' }),
        expect.any(Object)
      );
    });

    // Quick Active metric sends statusCategory: 'Active' without polluting filters.status
    fireEvent.press(getByText('ACTIVE'));
    await waitFor(() => {
      expect(getInventory).toHaveBeenLastCalledWith(
        expect.objectContaining({ statusCategory: 'Active' }),
        expect.any(Object)
      );
    });

    // Open Enterprise Filter Drawer
    fireEvent.press(getByLabelText('Filter inventory'));
    expect(getByText('SAVED VIEWS')).toBeTruthy();
    expect(getByText('DEAL INTENT & PIPELINE LINK')).toBeTruthy();
    expect(getByText('OWNER & STAKEHOLDER READINESS')).toBeTruthy();
    expect(getByText('BUDGET / VALUATION')).toBeTruthy();
    expect(getByText('Rental & Mandate Controls')).toBeTruthy();

    fireEvent.press(getByText('For Sale'));
    fireEvent.press(getByText('No Owner'));
    fireEvent.press(getByText('Apply Filters (2)'));

    await waitFor(() => {
      expect(getInventory).toHaveBeenLastCalledWith(
        expect.objectContaining({ intent: 'For Sale', ownerStatus: 'no_owner' }),
        expect.any(Object)
      );
    });

    // Active Filter Chips appear and remove cleanly
    expect(getByText('Intent: For Sale')).toBeTruthy();
    expect(getByText('Owner Readiness: No Owner (Outreach)')).toBeTruthy();
    fireEvent.press(getByText('Clear All'));
    await waitFor(() => {
      expect(queryByText('Intent: For Sale')).toBeNull();
    });
  });

  it('switches to Inventory Map View cleanly and handles string/address coordinates without crashing', async () => {
    (getInventory as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          _id: 'inv-map-1',
          unitNo: 'E-31',
          projectName: 'Sector 29 Green Homes',
          block: 'E',
          status: 'Available',
          sizeLabel: '123 Sq Yd',
          address: { latitude: '29.956128', longitude: '76.9013' },
        },
      ],
      activeCount: 1,
      inactiveCount: 0,
    });

    const { getByLabelText, getByText } = render(<InventoryScreen />);
    await waitFor(() => expect(getByText('E-31')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByLabelText('Map view'));
    await waitFor(() => expect(getByText('1 of 1 units mapped')).toBeTruthy());
    expect(getByText('Sector 29 Green Homes · E')).toBeTruthy();

    fireEvent.press(getByLabelText('List view'));
    await waitFor(() => expect(getByText('E-31')).toBeTruthy());
  });
});
