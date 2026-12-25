import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MissionControlScreen from '../index';
import { getDashboardStats } from '@/services/dashboard.service';
import { getActivities } from '@/services/activities.service';

const mockPush = jest.fn();
const mockSimulateIncomingCall = jest.fn();
let mockCurrentDept = 'Sales';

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

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../assets/images/logo.png', () => 'logo-light');
jest.mock('../../../assets/images/logo_dark.png', () => 'logo-dark');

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
    error: '#EF4444',
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
  Colors: { dark: { textSecondary: '#D1D1D1' } },
}));

jest.mock('@/context/DepartmentContext', () => ({
  useDepartment: () => ({
    currentDept: mockCurrentDept,
    config: { color: '#2563EB' },
  }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({ getLookupValue: (_t: string, v: any) => String(v || '') }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ simulateIncomingCall: mockSimulateIncomingCall }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({
    users: [{ _id: 'u1', fullName: 'Sneha Koli' }],
    teams: [{ _id: 't1', name: 'Mohali Team' }],
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { fullName: 'Suraj Kumar' } }),
}));

jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    canView: () => true,
    hasRentalCapability: () => false,
  }),
}));

jest.mock('@/context/NotificationContext', () => ({
  useNotifications: () => ({
    unreadCount: 2,
    notifications: [
      {
        _id: 'n1',
        title: 'New Lead Assigned',
        message: 'Check Sector 82 lead',
        createdAt: new Date().toISOString(),
        isRead: false,
      },
    ],
    markAsRead: jest.fn(),
    markAllAsRead: jest.fn(),
  }),
}));

jest.mock('@/components/NotificationListModal', () => ({
  NotificationListModal: () => null,
}));

jest.mock('@/hooks/useOfflineSync', () => ({
  useOfflineSync: () => ({
    pendingCount: 0,
    failedCount: 0,
    conflictCount: 0,
    migrationError: null,
    refreshQueueStats: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock('@/services/dashboard.service', () => ({
  getDashboardStats: jest.fn(),
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
}));

jest.mock('@/services/rentalField.service', () => ({
  getFieldCommandSummary: jest.fn().mockResolvedValue(null),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({
      data: {
        success: true,
        data: {
          totalBookings: 9,
          activeBookings: 7,
          totalPaidValue: 4500000,
          pendingCount: 2,
          bookedCount: 3,
          agreementCount: 1,
          registryCount: 3,
        },
      },
    }),
  },
}));

describe('MissionControlScreen (Dashboard)', () => {
  const sampleStats = {
    success: true,
    projects: 12,
    reengagedCount: 5,
    nfaCount: 3,
    performance: {
      target: 10000000,
      achieved: 5000000,
      remaining: 5000000,
      conversion: 50,
      trend: 12,
      revenue: 250000,
    },
    leads: [
      { status: 'INCOMING', count: 8 },
      { status: 'PROSPECT', count: 6 },
      { status: 'OPPORTUNITY', count: 4 },
      { status: 'NEGOTIATION', count: 2 },
      { status: 'CLOSED', count: 5 },
    ],
    deals: [
      { stage: 'Incoming', count: 3 },
      { stage: 'Prospect', count: 4 },
      { stage: 'Opportunity', count: 2 },
      { stage: 'Negotiation', count: 1 },
      { stage: 'Closed', count: 2 },
    ],
    inventoryHealth: [
      { status: 'Available', count: 15 },
      { status: 'Blocked', count: 3 },
      { status: 'Sold', count: 7 },
    ],
    activities: { overdue: 2, today: 4, upcoming: 6 },
    activityTypeBreakdown: [{ _id: 'Call', count: 18 }, { _id: 'WhatsApp', count: 10 }],
    leadSourceStats: [{ source: 'MagicBricks', count: 14 }],
    aiAlertHub: {
      hotLeads: [{ id: 'h1', entityId: 'l-99', title: 'Karan Bedi', message: 'Viewed Aerocity 3 times' }],
      followupFailure: [],
    },
    projectList: [{ _id: 'p1', name: 'Palm Greens', location: 'Airport Road', units: { available: 9 } }],
    recentActivityFeed: [
      { type: 'Call', subject: 'Follow-up Call with Karan', dueTime: '11:00 AM', dueDate: new Date().toISOString(), entityId: 'l-99', entityType: 'Lead' },
    ],
    autoSuggestions: {
      strategy: [{ type: 'strategy', text: 'Prioritize Sector 82 hot inquiries today.' }],
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentDept = 'Sales';
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});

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
        error: '#EF4444',
      },
    });

    (getDashboardStats as jest.Mock).mockResolvedValue({ data: sampleStats });
    (getActivities as jest.Mock).mockResolvedValue({
      data: [{ _id: 'a1', title: 'Site Visit', type: 'Meeting', time: '04:00 PM', target: 'Palm Greens', entityId: 'l-99', entityType: 'Lead' }],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Sales Dashboard with Navy Hero Header and preserves every KPI, widget, and handler', async () => {
    const { getByText, getAllByText, getByLabelText } = render(<MissionControlScreen />);

    await waitFor(() => expect(getByText('Intelligence Pulse')).toBeTruthy());

    // Hero Header & Controls
    expect(getByText('Morning, Suraj')).toBeTruthy();
    expect(getByText('v3.1 ENTERPRISE')).toBeTruthy();
    expect(getByText('Enterprise Analytics')).toBeTruthy();

    // Performance Index
    expect(getByText('Performance Index')).toBeTruthy();
    expect(getByText('12%')).toBeTruthy();
    expect(getAllByText('50%').length).toBeGreaterThanOrEqual(1);

    // Quick Actions & AI Hot Leads
    expect(getByText('New Lead')).toBeTruthy();
    expect(getByText('Log Call')).toBeTruthy();
    expect(getByText('Schedule')).toBeTruthy();
    expect(getByText('AI Hot Leads')).toBeTruthy();
    expect(getAllByText('Karan Bedi').length).toBeGreaterThanOrEqual(2);

    // Activity Monitor & Agenda
    expect(getByText('Activity Monitor')).toBeTruthy();
    expect(getByText('Overdue')).toBeTruthy();
    expect(getByText('Today')).toBeTruthy();
    expect(getByText('Upcoming')).toBeTruthy();
    expect(getByText('Site Visit')).toBeTruthy();

    // Analytics, Pipelines, AI Recommendations, Command Log
    expect(getByText('Weekly Activity Mix')).toBeTruthy();
    expect(getByText('Top Lead Sources')).toBeTruthy();
    expect(getByText('MagicBricks')).toBeTruthy();
    expect(getByText('Lead Pipeline')).toBeTruthy();
    expect(getByText('Deal Pipeline')).toBeTruthy();
    expect(getByText('Won Value')).toBeTruthy();
    expect(getByText('Win Rate')).toBeTruthy();
    expect(getByText('Prioritize Sector 82 hot inquiries today.')).toBeTruthy();
    expect(getByText('Follow-up Call with Karan')).toBeTruthy();

    // Quick action + Hero actions work
    fireEvent.press(getByLabelText('Simulate incoming call'));
    expect(mockSimulateIncomingCall).toHaveBeenCalledWith('9416031737');

    fireEvent.press(getByLabelText('Search CRM'));
    expect(mockPush).toHaveBeenCalledWith('/search');

    fireEvent.press(getByText('New Lead'));
    expect(mockPush).toHaveBeenCalledWith('/(modals)/add-lead');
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
        error: '#EF4444',
      } as any,
    });

    const { getByText } = render(<MissionControlScreen />);
    await waitFor(() => expect(getByText('Intelligence Pulse')).toBeTruthy());

    expect(getByText('Lead Pipeline')).toBeTruthy();
    expect(getByText('Deal Pipeline')).toBeTruthy();
  });

  it('renders Inventory Department widgets & ProjectQuickList', async () => {
    mockCurrentDept = 'Inventory';
    const { getByText } = render(<MissionControlScreen />);

    await waitFor(() => expect(getByText('Project Overview')).toBeTruthy());
    expect(getByText('Inventory Health')).toBeTruthy();
    expect(getByText('Recent Projects')).toBeTruthy();
    expect(getByText('Palm Greens')).toBeTruthy();
    expect(getByText('9 Avail')).toBeTruthy();

    fireEvent.press(getByText('Add New Project'));
    expect(mockPush).toHaveBeenCalledWith('/add-project');
  });

  it('renders Post-Sales Department with live booking pipeline stats instead of hardcoded values', async () => {
    mockCurrentDept = 'Post-Sales';
    const { getByText, queryByText } = render(<MissionControlScreen />);

    await waitFor(() => expect(getByText('Booking & Agreement Pipeline')).toBeTruthy());
    expect(getByText('Active Bookings')).toBeTruthy();
    expect(getByText('Pending')).toBeTruthy();
    expect(getByText('Booked')).toBeTruthy();
    expect(getByText('Agreement')).toBeTruthy();
    expect(getByText('Registry')).toBeTruthy();
    expect(queryByText('Drafting')).toBeNull();
    expect(queryByText('25')).toBeNull();
  });
});
