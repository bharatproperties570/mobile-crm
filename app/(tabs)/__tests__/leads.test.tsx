import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import LeadsScreen from '../leads';
import { getLeads } from '@/services/leads.service';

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

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    getLookupsByType: () => [],
    getLookupValue: (type: string, val: any) => {
      if (val && typeof val === 'object') return val.lookup_value || val.name || '—';
      if (type === 'Stage') return 'Opportunity';
      if (type === 'Source') return 'MagicBricks';
      if (type === 'Requirement') return 'Buy';
      if (type === 'SubCategory') return 'Residential';
      if (type === 'PropertyType') return 'Plot';
      if (type === 'City') return 'Chandigarh';
      return val ? String(val) : '—';
    },
  }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [], findUser: () => ({ fullName: 'Sneha Koli' }) }),
}));

jest.mock('@/context/ProjectContext', () => ({
  useProjects: () => ({ projects: [] }),
}));

jest.mock('@/services/leads.service', () => ({
  getLeads: jest.fn(),
  leadName: (l: any) => [l?.firstName, l?.lastName].filter(Boolean).join(' ') || 'Unnamed',
  updateLead: jest.fn(),
  deleteLead: jest.fn(),
}));

jest.mock('@/services/deals.service', () => ({
  getMatchingDeals: jest.fn(),
}));

jest.mock('@/services/stageEngine.service', () => ({
  getLeadScores: jest.fn().mockResolvedValue({}),
  getStageDensity: jest.fn().mockResolvedValue({
    success: true,
    totalLeads: 24,
    density: [
      { stage: 'Incoming', count: 8 },
      { stage: 'Prospect', count: 6 },
      { stage: 'Opportunity', count: 5 },
      { stage: 'Negotiation', count: 3 },
      { stage: 'Closed Won', count: 2 },
    ],
  }),
}));

describe('LeadsScreen Lead-Style UI & Full Field Preservation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getLeads as jest.Mock).mockResolvedValue({
      stats: {
        total: 24,
        hot: 6,
        today: 3,
        fresh: 5,
        pipeline: { incoming: 8, prospect: 6, opportunity: 5, negotiation: 3, won: 2, lost: 0 },
      },
      data: [
        {
          _id: 'lead-1',
          firstName: 'Aarav',
          lastName: 'Mehta',
          mobile: '9988776655',
          leadScore: 88,
          stage: 'stage-opp',
          source: 'src-mb',
          requirement: 'req-buy',
          subType: 'sub-res',
          sizeType: 'size-plot',
          budgetMax: 20000000,
          projectName: ['Skyline Enclave'],
          locCity: 'Chandigarh',
          owner: '65a1b2c3d4e5f60011223399',
          interactionCounts: { siteVisit: 2, meeting: 1 },
          createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        },
      ],
    });
  });

  it('renders Lead-style navy hero, live stage metrics without KPI boxes, full-width location pill, swipe actions, and ActionSheet', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const { getAllByText, getByLabelText, getByText, queryByText } = render(<LeadsScreen />);

    await waitFor(() => expect(getByText('Aarav Mehta')).toBeTruthy(), { timeout: 4000 });

    // Navy Hero without Hot / Today / Fresh KPI boxes
    expect(getByText('SALES PIPELINE')).toBeTruthy();
    expect(getByText('24 Total Records')).toBeTruthy();
    expect(queryByText('Today')).toBeNull();
    expect(queryByText('Fresh')).toBeNull();
    expect(queryByText('Hot')).toBeNull();

    // Live backend counts & percentages in JourneyIntel-style arrow stage tabs (no "All" box)
    expect(queryByText('All')).toBeNull();
    expect(queryByText('100%')).toBeNull();
    expect(getByText('8 · 33%')).toBeTruthy();
    expect(getByText('6 · 25%')).toBeTruthy();

    // Tapping a stage filters by that stage; tapping the same active stage again resets back to all leads
    fireEvent.press(getByText('Incoming'));
    await waitFor(() => {
      const lastCall = (getLeads as jest.Mock).mock.calls.at(-1)?.[0];
      expect(lastCall).toMatchObject({ status: 'incoming' });
    });

    fireEvent.press(getByText('Incoming'));
    await waitFor(() => {
      const lastCall = (getLeads as jest.Mock).mock.calls.at(-1)?.[0];
      expect(lastCall?.status).toBeUndefined();
      expect(lastCall?.stage).toBeUndefined();
    });

    // Preserved LeadCard fields
    expect(getByText('88')).toBeTruthy();
    expect(getAllByText('OPPORTUNITY').length).toBeGreaterThanOrEqual(1);
    expect(getByText('MAGICBRICKS')).toBeTruthy();
    expect(getByText('9988776655')).toBeTruthy();
    expect(getByText('₹2.00 Cr')).toBeTruthy();
    expect(getByText('Buy')).toBeTruthy();
    expect(getByText('Residential • Plot')).toBeTruthy();
    expect(getByText('Skyline Enclave, Chandigarh')).toBeTruthy();
    expect(getByText('Sneha Koli')).toBeTruthy();
    expect(getByLabelText('2 Site Visit')).toBeTruthy();
    expect(getByLabelText('1 Meeting')).toBeTruthy();

    // Swipe actions
    expect(getByText('Call')).toBeTruthy();
    expect(getByText('Chat')).toBeTruthy();
    expect(getByText('SMS')).toBeTruthy();
    expect(getByText('Email')).toBeTruthy();

    // Filter button uses unified funnel-outline icon matching sibling list screens
    const filterBtn = getByLabelText('Filter leads');
    const filterIcons = filterBtn.findAllByType('Ionicons' as any);
    expect(filterIcons[0]?.props?.name).toBe('funnel-outline');

    // Add Lead trigger & ActionSheet
    fireEvent.press(getByLabelText('Add lead'));
    expect(mockPush).toHaveBeenCalledWith('/add-lead');

    fireEvent.press(getByLabelText('Actions for Aarav Mehta'));
    expect(getByText('Match')).toBeTruthy();
    expect(getByText('Sequence')).toBeTruthy();

    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Unexpected text node');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('uses dark card and surface colors in Black/Dark theme (#121212)', async () => {
    mockUseTheme.mockReturnValue({
      isDarkMode: true,
      theme: {
        background: '#121212',
        card: '#181818',
        border: 'rgba(255, 255, 255, 0.08)',
        borderStrong: 'rgba(255, 255, 255, 0.15)',
        inputBg: '#282828',
        text: '#FFFFFF',
        textSecondary: '#D1D1D1',
        textLight: '#808080',
        textMuted: '#A0A0A0',
        primary: '#1DB954',
      } as any,
    });

    const { getByText, UNSAFE_getAllByType } = render(<LeadsScreen />);
    await waitFor(() => expect(getByText('Aarav Mehta')).toBeTruthy(), { timeout: 4000 });

    const { View } = require('react-native');
    const views = UNSAFE_getAllByType(View);
    const hasDarkCard = views.some((v: any) => {
      const flat = Array.isArray(v.props?.style) ? Object.assign({}, ...v.props.style.filter(Boolean)) : v.props?.style;
      return flat?.backgroundColor === '#181818' && flat?.borderRadius === 16;
    });
    const hasWhiteCard = views.some((v: any) => {
      const flat = Array.isArray(v.props?.style) ? Object.assign({}, ...v.props.style.filter(Boolean)) : v.props?.style;
      return flat?.backgroundColor === '#FFFFFF' && flat?.borderRadius === 16;
    });

    expect(hasDarkCard).toBe(true);
    expect(hasWhiteCard).toBe(false);
  });
});
