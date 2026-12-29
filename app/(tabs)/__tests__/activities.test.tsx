import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ActivitiesScreen from '../activities';
import { getActivities } from '@/services/activities.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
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

jest.mock('expo-av', () => ({
  Audio: {
    Sound: {
      createAsync: jest.fn(),
    },
  },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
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

const mockUseTheme = jest.fn(() => ({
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
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({
    findUser: () => ({ _id: 'u1', fullName: 'Suraj Kushwaha' }),
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { _id: 'u1', fullName: 'Suraj Kushwaha' } }),
}));

jest.mock('@/hooks/useOfflineSync', () => ({
  useOfflineSync: () => ({
    pendingCount: 0,
    failedCount: 0,
    conflictCount: 0,
    migrationError: null,
    syncNow: jest.fn(),
  }),
}));

jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    canView: () => true,
    hasRentalCapability: () => false,
  }),
}));

jest.mock('@/services/projects.service', () => ({
  getProjects: jest.fn().mockResolvedValue({ data: [{ _id: 'p1', name: 'Emerald Floors' }] }),
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
  deleteActivity: jest.fn(),
  updateActivity: jest.fn(),
}));

describe('ActivitiesScreen', () => {
  jest.setTimeout(15000);
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString();
  const yesterdayIso = new Date(Date.now() - 86400000).toISOString();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});

    mockUseTheme.mockReturnValue({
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
    });

    (getActivities as jest.Mock).mockResolvedValue({
      data: [
        {
          _id: 'act-1',
          type: 'Call',
          subject: 'Follow up on Sector 82 plot quote',
          status: 'Pending',
          priority: 'High',
          dueDate: tomorrowIso,
          dueTime: '03:30 PM',
          entityId: 'lead-1',
          entityType: 'Lead',
          relatedTo: [{ name: 'Rajesh Sharma', mobile: '9876543210' }],
          assignedTo: { _id: 'u1', fullName: 'Suraj Kushwaha', team: 'Sales' },
        },
        {
          _id: 'act-2',
          type: 'Site Visit',
          subject: 'Visit Emerald Floors Unit B-101',
          status: 'Completed',
          priority: 'Normal',
          dueDate: yesterdayIso,
          entityId: 'deal-2',
          entityType: 'Deal',
          relatedTo: [{ name: 'Ananya Verma', mobile: '9988776655' }],
          assignedTo: { _id: 'u1', fullName: 'Suraj Kushwaha' },
        },
      ],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Navy Hero Header, KPIs, and preserves all ActivityCard data', async () => {
    const { getByText, getAllByText, getByLabelText, getByPlaceholderText } = render(<ActivitiesScreen />);

    await waitFor(() => expect(getByText('Follow up on Sector 82 plot quote')).toBeTruthy());

    expect(getByText('Activities')).toBeTruthy();
    expect(getByText('PENDING')).toBeTruthy();
    expect(getByText('TODAY')).toBeTruthy();
    expect(getByText('OVERDUE')).toBeTruthy();
    expect(getByText('DONE')).toBeTruthy();
    expect(getByPlaceholderText('Search Client or Subject...')).toBeTruthy();

    // Activity card details preserved
    expect(getByText('CALL')).toBeTruthy();
    expect(getByText('Rajesh Sharma')).toBeTruthy();
    expect(getByText('9876543210')).toBeTruthy();
    expect(getByText('High')).toBeTruthy();
    expect(getAllByText('Suraj Kushwaha').length).toBeGreaterThanOrEqual(1);
    expect(getByText('SAL')).toBeTruthy();

    // Sort modal opens with ActionSheetHeader
    fireEvent.press(getByLabelText('Sort activities'));
    expect(getByText('Sort Activities')).toBeTruthy();
    expect(getByText('Due Date')).toBeTruthy();
    fireEvent.press(getByLabelText('Close sort activities'));

    // Switching Status tab to Completed shows completed site visit
    fireEvent.press(getAllByText('Completed')[0]);
    expect(getByText('Visit Emerald Floors Unit B-101')).toBeTruthy();
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('Fetch activities error'), expect.anything());
  });

  it('opens Web-CRM-aligned ActivityFilterModal, applies multi-section filters, and clears filter chips', async () => {
    const { getAllByText, getByLabelText, getByText, queryByText } = render(<ActivitiesScreen />);

    await waitFor(() => expect(getByText('Follow up on Sector 82 plot quote')).toBeTruthy());

    // Open Enterprise Activity Filter Drawer
    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Activity Filters')).toBeTruthy();
    expect(getByText('Overdue Tasks')).toBeTruthy();
    expect(getByText('Activity Origin')).toBeTruthy();
    expect(getByText('Status (Dynamic SLA) & Priority')).toBeTruthy();
    expect(getByText('Related CRM Module & Project')).toBeTruthy();
    expect(getByText('Team & Assignment')).toBeTruthy();
    expect(getByText('Outcome, Purpose & Sentiment')).toBeTruthy();
    expect(getByText('Workflow Flags')).toBeTruthy();

    fireEvent.press(getAllByText('Mobile Call Sync').slice(-1)[0]);
    fireEvent.press(getAllByText('High').slice(-1)[0]);
    fireEvent.press(getByText('Apply Filters (2)'));

    await waitFor(() => {
      expect(getActivities).toHaveBeenLastCalledWith(
        expect.objectContaining({
          origin: 'Mobile Sync',
          priority: 'High',
        }),
        expect.any(Object)
      );
    });

    expect(getByText('Origin: Mobile Sync')).toBeTruthy();
    expect(getByText('Priority: High')).toBeTruthy();

    fireEvent.press(getByText('Clear All'));
    await waitFor(() => {
      expect(queryByText('Origin: Mobile Sync')).toBeNull();
    });
  }, 15000);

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

    const { getByText } = render(<ActivitiesScreen />);
    await waitFor(() => expect(getByText('Follow up on Sector 82 plot quote')).toBeTruthy());
    expect(getByText('Activities')).toBeTruthy();
  });
});
