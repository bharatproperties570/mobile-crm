import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MissionControlScreen from '../index';
import {
  getAIIntelligenceStats,
  getDashboardStats,
  getMarketPulse,
  getRentalCommandTelemetry,
  getTeamLeaderboard,
} from '@/services/dashboard.service';
import { getActivities } from '@/services/activities.service';

const mockPush = jest.fn();
const mockSimulateIncomingCall = jest.fn();
const mockSetDepartment = jest.fn();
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
  useDepartment: () => {
    const ReactLib = require('react');
    const [dept, setDept] = ReactLib.useState(mockCurrentDept);
    return {
      currentDept: dept,
      config: { color: '#2563EB' },
      setDepartment: (nextDept: string) => {
        mockCurrentDept = nextDept;
        setDept(nextDept);
        mockSetDepartment(nextDept);
      },
    };
  },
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

const mockHasRentalCapability = jest.fn(() => false);
jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    canView: () => true,
    hasRentalCapability: () => mockHasRentalCapability(),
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
  getAIIntelligenceStats: jest.fn(),
  getMarketPulse: jest.fn(),
  getRentalCommandTelemetry: jest.fn(),
  getTeamLeaderboard: jest.fn(),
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
    mockHasRentalCapability.mockReturnValue(false);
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
    (getAIIntelligenceStats as jest.Mock).mockResolvedValue(null);
    (getMarketPulse as jest.Mock).mockResolvedValue(null);
    (getRentalCommandTelemetry as jest.Mock).mockResolvedValue({
      dashboard: null,
      performance: null,
    });
    (getTeamLeaderboard as jest.Mock).mockResolvedValue([]);
    (getActivities as jest.Mock).mockResolvedValue({
      data: [{ _id: 'a1', title: 'Site Visit', type: 'Meeting', time: '04:00 PM', target: 'Palm Greens', entityId: 'l-99', entityType: 'Lead' }],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders Sales Dashboard with Navy Hero Header and preserves every KPI, widget, and handler', async () => {
    const { getByText, getAllByText, getByLabelText, getByTestId, queryByLabelText, queryByText } = render(<MissionControlScreen />);

    await waitFor(() => expect(getByText('Intelligence Pulse')).toBeTruthy());

    // Hero Header & Controls
    expect(getByText('Morning, Suraj')).toBeTruthy();
    expect(getByText('v3.1 ENTERPRISE')).toBeTruthy();
    expect(getByText('Enterprise Analytics')).toBeTruthy();

    // Performance Index
    expect(getByText('Performance Index')).toBeTruthy();
    expect(getByText('12%')).toBeTruthy();
    expect(getAllByText('50%').length).toBeGreaterThanOrEqual(1);

    // Unified single-box KPI Snapshot (Leads, Deals, Inventory, Projects, Revenue — no swipe)
    expect(getByTestId('unified-kpi-card')).toBeTruthy();
    expect(getByLabelText('Leads 25')).toBeTruthy();
    expect(getByLabelText('Deals 12')).toBeTruthy();
    expect(getByLabelText('Inventory 25')).toBeTruthy();
    expect(getByLabelText('Projects 12')).toBeTruthy();
    expect(getByLabelText('Revenue ₹2.5L')).toBeTruthy();

    // Consolidated SaaS Chapters (Quick Action row removed per request)
    expect(queryByText('New Lead')).toBeNull();
    expect(queryByText('Log Call')).toBeNull();
    expect(queryByText('Schedule')).toBeNull();
    expect(getByText('Activities, Execution & SLA')).toBeTruthy();
    expect(queryByText('Follow-up Risk & SLA')).toBeNull();
    expect(getByText('AI Hot Leads & Insights')).toBeTruthy();
    expect(getByText('Pipelines, Revenue & Market')).toBeTruthy();
    expect(getByText('AI Hot Leads')).toBeTruthy();
    expect(getAllByText('Karan Bedi').length).toBeGreaterThanOrEqual(1);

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

    // Quick action + Hero actions work (simulation flask button removed)
    expect(queryByLabelText('Simulate incoming call')).toBeNull();

    // Verify collapsible SaaS chapter toggles cleanly
    fireEvent.press(getByLabelText("Collapse Pipelines, Revenue & Market"));
    expect(getByLabelText("Expand Pipelines, Revenue & Market")).toBeTruthy();
    fireEvent.press(getByLabelText("Expand Pipelines, Revenue & Market"));
    expect(getByLabelText("Collapse Pipelines, Revenue & Market")).toBeTruthy();

    fireEvent.press(getByLabelText('Search CRM'));
    expect(mockPush).toHaveBeenCalledWith('/search');

    fireEvent.press(getByLabelText('Leads 25'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/leads');
    fireEvent.press(getByLabelText('Revenue ₹2.5L'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/bookings');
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
    expect(getByText('9 Total')).toBeTruthy();
    expect(queryByText('Drafting')).toBeNull();
  });

  it('handles backend WON stage, Array autoSuggestions, subject/dueDate activities, stage-summary hotLeads tap, and quick department switcher', async () => {
    (getDashboardStats as jest.Mock).mockResolvedValueOnce({
      data: {
        ...sampleStats,
        leads: [
          { status: 'INCOMING', count: 4 },
          { status: 'WON', count: 7 },
        ],
        deals: [
          { stage: 'INCOMING', count: 2, value: 10000000 },
          { stage: 'WON', count: 3, value: 45000000 },
        ],
        aiAlertHub: {
          hotLeads: [{ id: 'stage-hot', title: 'Hot Leads Spike', message: '6 hot leads ready' }],
          followupFailure: [],
        },
        autoSuggestions: [{ type: 'strategy', text: 'Call web leads within 5 minutes.' }],
      },
    });
    (getActivities as jest.Mock).mockResolvedValueOnce({
      data: [
        {
          _id: 'act-schema-1',
          subject: 'Confirm Token Receipt',
          type: 'Call',
          dueTime: '02:30 PM',
          dueDate: '2026-12-27T09:00:00.000Z',
          participants: [{ name: 'Neha Sharma' }],
        },
      ],
    });

    const { getByText, getAllByText, getByLabelText } = render(<MissionControlScreen />);
    await waitFor(() => expect(getByText('Call web leads within 5 minutes.')).toBeTruthy());

    expect(getByText('₹4.5Cr')).toBeTruthy();
    expect(getByText('Confirm Token Receipt')).toBeTruthy();
    expect(getByText(/02:30 PM.*Neha Sharma/)).toBeTruthy();

    fireEvent.press(getAllByText('Hot Leads Spike')[0]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/leads', params: { filter: 'hot' } });

    fireEvent.press(getByLabelText('Switch to Inventory Dashboard'));
    expect(mockSetDepartment).toHaveBeenCalledWith('Inventory');
    fireEvent.press(getByLabelText('Switch to Post-Sales Dashboard'));
    expect(mockSetDepartment).toHaveBeenCalledWith('Post-Sales');
  });

  it('renders Phase 2 enterprise modules (SLA Compliance, Acquisition & Revenue, Market Pulse, AI ROI, and Rental Command)', async () => {
    (getDashboardStats as jest.Mock).mockResolvedValueOnce({
      data: {
        ...sampleStats,
        performance: {
          ...sampleStats.performance,
          pipelineValue: 32500000,
          pendingCommission: 450000,
          avgResponseTime: '14m',
          leadVelocity: 'High',
        },
        leadTrend: {
          categories: ['Nov 26', 'Dec 26'],
          series: [{ name: 'New Leads', data: [18, 29] }],
        },
        recentDeals: [
          { unitNo: 'C-402', project: 'Emerald Heights', stage: 'Negotiation', value: 12000000 },
        ],
        priceTrendDeals: [
          { locationName: 'Sector 29', price: 9500000 },
        ],
        agenda: {
          siteVisits: [
            { id: 'sv-1', target: 'Plot 101 Sector 41', client: 'Amit', time: '10:00 AM' },
            { id: 'sv-2', target: 'Plot 102 Sector 41', client: 'Rohan', time: '11:00 AM' },
          ],
          tasks: [
            { id: 'tk-1', title: 'Task 1', target: 'Client A', time: '12:00 PM', status: 'pending' },
            { id: 'tk-2', title: 'Task 2', target: 'Client B', time: '01:00 PM', status: 'pending' },
            { id: 'tk-3', title: 'Task 3', target: 'Client C', time: '02:00 PM', status: 'pending' },
            { id: 'tk-4', title: 'Task 4', target: 'Client D', time: '03:00 PM', status: 'overdue' },
            { id: 'tk-5', title: 'Task 5', target: 'Client E', time: '04:00 PM', status: 'pending' },
          ],
        },
      },
    });
    (getAIIntelligenceStats as jest.Mock).mockResolvedValueOnce({
      roiSignals: [
        { label: 'Time Saved', value: '180 mins', detail: 'AI profiling' },
        { label: 'Proactive Reach', value: 9, detail: 'Matches surfaced' },
        { label: 'Client Interest', value: 24, detail: 'Portfolio opens' },
      ],
    });
    (getTeamLeaderboard as jest.Mock).mockResolvedValueOnce([
      { id: 'u1', name: 'Suraj Kumar', dealsClosed: 2, siteVisits: 5, callsCompleted: 12, score: 235 },
    ]);
    (getMarketPulse as jest.Mock).mockResolvedValueOnce({
      hotMarkets: [
        { location: 'Sector 41 Kurukshetra', subCategory: 'Plot', avgClosedRPU: 68000, trendPct: 7.4, dealCount: 6, areaUnit: 'PER_SQ_YD' },
      ],
      stableMarkets: [
        { location: 'Sector 13', subCategory: 'Residential', avgClosedRPU: 54000, trendPct: 0.8, dealCount: 8, areaUnit: 'PER_SQ_YD' },
      ],
      downMarkets: [],
    });
    (getRentalCommandTelemetry as jest.Mock).mockResolvedValueOnce({
      dashboard: {
        periodKey: '2026-12',
        kpis: {
          activeTenanciesCount: 14,
          vacantRentalInventoryCount: 4,
          rentDueThisMonth: 520000,
          rentCollectedThisMonth: 410000,
          overdueCount: 2,
          overdueRentAmount: 65000,
          ownerPayableBalances: 190000,
          upcomingExpiriesCount: 3,
        },
        propertyPerformance: [
          {
            tenancyId: 'ten-1',
            tenancyNumber: 'TEN-2026-09',
            property: { projectName: 'Green Homes', unitNo: 'G-12' },
            rm: { fullName: 'Suraj' },
            totalCollected: 45000,
            overdueBalance: 0,
            renewalStatus: 'Active',
          },
        ],
      },
      performance: { monthlyCollectionRatePercent: 78.8 },
    });

    mockHasRentalCapability.mockReturnValue(true);
    const { getByText, getByLabelText, getAllByText, queryByText, toJSON } = render(<MissionControlScreen />);
    await waitFor(() => expect(getByText('Acquisition & Revenue Telemetry')).toBeTruthy());

    // Verify 6-Month Lead Intake and Top Lead Sources render inside Lead Pipeline before Deal Pipeline
    expect(getAllByText('6-MONTH LEAD INTAKE').length).toBe(1);
    expect(getAllByText('Top Lead Sources').length).toBe(1);
    expect(getAllByText('Deal Pipeline').length).toBe(1);
    expect(getAllByText('Market Pulse & Price Index').length).toBe(1);
    const collectText = (node: any): string => {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(collectText).join('|');
      if (typeof node === 'object' && Array.isArray(node.children)) {
        return node.children.map(collectText).join('|');
      }
      return '';
    };
    const renderedStr = collectText(toJSON());
    expect(renderedStr.indexOf('Pipelines, Revenue & Market')).toBeLessThan(renderedStr.indexOf('Activities, Execution & SLA'));
    expect(renderedStr.indexOf('Lead Pipeline')).toBeLessThan(renderedStr.indexOf('6-MONTH LEAD INTAKE'));
    expect(renderedStr.indexOf('6-MONTH LEAD INTAKE')).toBeLessThan(renderedStr.indexOf('Top Lead Sources'));
    expect(renderedStr.indexOf('Top Lead Sources')).toBeLessThan(renderedStr.indexOf('Acquisition & Revenue Telemetry'));
    expect(renderedStr.indexOf('Acquisition & Revenue Telemetry')).toBeLessThan(renderedStr.indexOf('Deal Pipeline'));
    expect(renderedStr.indexOf('Deal Pipeline')).toBeLessThan(renderedStr.indexOf('PIPELINE VALUE'));
    expect(renderedStr.indexOf('PIPELINE VALUE')).toBeLessThan(renderedStr.indexOf('Market Pulse & Price Index'));
    expect(renderedStr.indexOf('Market Pulse & Price Index')).toBeLessThan(renderedStr.indexOf('RECENT PIPELINE FLOW'));

    // Verify High-Value Agenda shows only top 5 items initially and expands all on toggle press
    expect(getByText('High-Value Agenda')).toBeTruthy();
    expect(getByText('Plot 101 Sector 41')).toBeTruthy();
    expect(getByText('Task 3')).toBeTruthy();
    expect(queryByText('Task 4')).toBeNull();
    expect(queryByText('Task 5')).toBeNull();
    fireEvent.press(getByLabelText('View all 7 high-value agenda items'));
    expect(getByText('Task 4')).toBeTruthy();
    expect(getByText('Task 5')).toBeTruthy();
    fireEvent.press(getByLabelText('Show fewer high-value agenda items'));
    expect(queryByText('Task 5')).toBeNull();

    // Verify Revenue & Market section sits strictly ABOVE RENTAL & FIELD OPS
    expect(renderedStr.indexOf('Pipelines, Revenue & Market')).toBeGreaterThan(-1);
    expect(renderedStr.indexOf('RENTAL & FIELD OPS')).toBeGreaterThan(-1);
    expect(renderedStr.indexOf('Pipelines, Revenue & Market')).toBeLessThan(renderedStr.indexOf('RENTAL & FIELD OPS'));

    // 1. SLA Compliance (real counts, clickable)
    expect(getByText('SLA Compliance')).toBeTruthy();
    fireEvent.press(getByLabelText('Inspect untouched leads'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/leads', params: { filter: 'NFA' } });

    // 2. Acquisition & Revenue Telemetry
    expect(getByText('₹3.25Cr')).toBeTruthy();
    expect(getByText('₹4.5L')).toBeTruthy();
    expect(getByText('14m')).toBeTruthy();
    expect(getByText('Emerald Heights')).toBeTruthy();

    // 3. Market Pulse & Sector Index
    expect(getByText('Sector 41 Kurukshetra')).toBeTruthy();
    expect(getByText('+7.4%')).toBeTruthy();
    fireEvent.press(getByLabelText('Market Pulse Stable'));
    expect(getByText('Sector 13')).toBeTruthy();

    // 4. AI Intelligence & Portfolio ROI + Team Leaderboard
    expect(getByText('AI Intelligence & Portfolio ROI')).toBeTruthy();
    expect(getByText('180 mins')).toBeTruthy();
    expect(getByText('Team Leaderboard')).toBeTruthy();
    expect(getByText('Suraj Kumar')).toBeTruthy();
    expect(getByText('235')).toBeTruthy();

    // 5. Switch to Rental Command Mode
    fireEvent.press(getByLabelText('Switch to Rental Dashboard'));
    await waitFor(() => expect(getByText('Enterprise Rental Command')).toBeTruthy());
    expect(getByText('78.8%')).toBeTruthy();
    expect(getByText('Green Homes #G-12')).toBeTruthy();
  });

  it('filters dashboard immediately across all endpoints when Visibility Center scope changes', async () => {
    const { getByText, getByLabelText } = render(<MissionControlScreen />);
    await waitFor(() => expect(getByText('Enterprise Analytics')).toBeTruthy());

    // Open Visibility Center and select Team within 60s (no cooldown block)
    fireEvent.press(getByLabelText('Open Visibility Center'));
    expect(getByLabelText('Search teams and operators')).toBeTruthy();
    fireEvent.press(getByLabelText('Scope Team Mohali Team'));

    await waitFor(() => expect(getByText('Team: Mohali Team')).toBeTruthy());
    expect(getDashboardStats).toHaveBeenLastCalledWith({ teamId: 't1' });
    expect(getAIIntelligenceStats).toHaveBeenLastCalledWith({ teamId: 't1' });
    expect(getTeamLeaderboard).toHaveBeenLastCalledWith(5, { teamId: 't1' });
    expect(getActivities).toHaveBeenLastCalledWith({ status: 'Pending', limit: 5, teamId: 't1' });

    // Switch immediately to Operator via search input
    fireEvent.press(getByLabelText('Open Visibility Center'));
    fireEvent.changeText(getByLabelText('Search teams and operators'), 'Sneha');
    fireEvent.press(getByLabelText('Scope Operator Sneha Koli'));

    await waitFor(() => expect(getByText('Me: Sneha Koli')).toBeTruthy());
    expect(getDashboardStats).toHaveBeenLastCalledWith({ userId: 'u1' });
    expect(getAIIntelligenceStats).toHaveBeenLastCalledWith({ userId: 'u1' });
    expect(getTeamLeaderboard).toHaveBeenLastCalledWith(5, { userId: 'u1' });
    expect(getActivities).toHaveBeenLastCalledWith({ status: 'Pending', limit: 5, assignedTo: 'u1' });
  });
});
