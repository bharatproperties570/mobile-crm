import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DealsScreen from '../deals';
import { getDeals } from '@/services/deals.service';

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
    GestureHandlerRootView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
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
      danger: '#EF4444',
    },
  }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupValue: (type: string, val: any) => {
      if (val && typeof val === 'object') return val.lookup_value || '—';
      return val ? String(val) : '—';
    },
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [], loading: false, findUser: () => ({ fullName: 'Sneha Koli' }) }),
}));

jest.mock('@/components/FilterModal', () => () => null);

jest.mock('@/services/deals.service', () => ({
  getDeals: jest.fn(),
  updateDeal: jest.fn(),
}));

jest.mock('@/services/stageEngine.service', () => ({
  getDealScores: jest.fn().mockResolvedValue({}),
}));

describe('DealsScreen Lead-Style UI & Full Card Preservation', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (getDeals as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'deal-1',
          unitNo: 'B-204',
          unitType: 'Corner Plot',
          subCategory: 'Residential',
          projectName: 'Emerald Greens',
          block: 'Block C',
          intent: 'Sell',
          isPublished: true,
          sizeLabel: '300 Sq Yd',
          location: 'Sector 82',
          stage: 'Negotiation',
          dealProbability: 82,
          matched: 4,
          price: 15000000,
          owner: { fullName: 'Amit Verma', phones: [{ number: '9876543210' }] },
          associatedContact: { fullName: 'Rohit Kapoor', phones: [{ number: '9811122233' }] },
          assignedTo: '65a1b2c3d4e5f60011223399',
          lastActivity: { type: 'Call', content: 'Client requested final quote' },
          createdAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    });
  });

  it('renders Lead-style navy hero, pipeline chevron strip, all Deal card fields, swipe actions, and Action Hub', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getAllByText, getByLabelText, getByTestId, getByText, queryByText } = render(<DealsScreen />);

    await waitFor(() => expect(getByText('B-204')).toBeTruthy(), { timeout: 4000 });

    // Navy Hero & Journey-style Double-Sided Arrow Pipeline Strip
    expect(getByText('Deals')).toBeTruthy();
    expect(getByText('1 active opportunities')).toBeTruthy();
    expect(getByText('Nego')).toBeTruthy();
    expect(getByText('1 · 100%')).toBeTruthy();

    fireEvent.press(getByText('Nego'));
    expect(getByText('B-204')).toBeTruthy();
    fireEvent.press(getByText('Nego'));

    // All preserved DealCard fields
    expect(getByText('Corner Plot · Residential')).toBeTruthy();
    expect(getByText(/Emerald Greens/)).toBeTruthy();
    expect(getByText(/Block C/)).toBeTruthy();
    expect(getByText('SELL')).toBeTruthy();
    expect(queryByText('LIVE')).toBeNull();
    expect(getByTestId('deal-live-dot-deal-1')).toBeTruthy();
    expect(getByText('300 Sq Yd')).toBeTruthy();
    expect(getByText('Sector 82')).toBeTruthy();
    expect(getAllByText('Negotiation').length).toBeGreaterThanOrEqual(1);
    expect(getByText('4 MATCHES')).toBeTruthy();
    expect(getByText('Call: Client requested final quote')).toBeTruthy();
    expect(getByText('Owner: Amit Verma')).toBeTruthy();
    expect(getByText('Associate: Rohit Kapoor')).toBeTruthy();
    expect(getByText('Sneha Koli')).toBeTruthy();

    // Swipe actions
    expect(getByText('WhatsApp')).toBeTruthy();
    expect(getByText('SMS')).toBeTruthy();

    // Header Add trigger & Action Hub
    fireEvent.press(getByLabelText('Add deal'));
    expect(mockPush).toHaveBeenCalledWith('/add-deal');

    fireEvent.press(getByLabelText('Actions for B-204'));
    expect(getByText('Builtup')).toBeTruthy();
    expect(getAllByText('Quote')).toHaveLength(2);

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('switches to Map View cleanly without crashing even with string coordinates or missing native Google Maps key', async () => {
    (getDeals as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          _id: 'deal-map-1',
          unitNo: 'C-108',
          projectName: 'Sector 32 Ansal',
          intent: 'Sell',
          stage: 'Open',
          price: 8500000,
          inventoryId: {
            _id: 'inv-map-1',
            latitude: '29.956128',
            longitude: '76.9013',
          },
        },
      ],
    });

    const { getByLabelText, getByText } = render(<DealsScreen />);
    await waitFor(() => expect(getByText('C-108')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByLabelText('Map view'));
    await waitFor(() => expect(getByText('1 of 1 deals mapped')).toBeTruthy());
    expect(getByText('Sector 32 Ansal')).toBeTruthy();

    fireEvent.press(getByLabelText('List view'));
    await waitFor(() => expect(getByText('C-108')).toBeTruthy());
  });
});
