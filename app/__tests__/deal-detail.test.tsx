import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearDetailCacheForTests } from '@/utils/detailCache';
import DealDetailScreen from '../deal-detail';
import { getDealById } from '@/services/deals.service';
import { getUnifiedTimeline } from '@/services/activities.service';
import { getMatchingLeads } from '@/services/leads.service';
import { getDealHealth } from '@/services/stageEngine.service';
import api from '@/services/api';
import * as docService from '@/services/documents.service';

const LEGAL_CAT_ID = '64a000000000000000000002';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'deal-100' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  Link: ({ children }: any) => children,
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

jest.mock('expo-print', () => ({
  printToFileAsync: jest.fn(async () => ({ uri: 'file://mock.pdf' })),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => false),
  shareAsync: jest.fn(),
}));

jest.mock('../components/DealPriceJourneyCard', () => () => null);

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
      textMuted: '#64748B',
      primary: '#2563EB',
      glassBg: '#FFFFFF',
      glassBorder: '#E2E8F0',
    },
  }),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/UserContext', () => ({
  useUsers: () => ({ users: [], findUser: () => null }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [LEGAL_CAT_ID]: 'Legal',
      };
      const key = typeof val === 'object' && val !== null ? val._id : String(val ?? '');
      if (map[key]) return map[key];
      if (/^[a-f0-9]{24}$/i.test(key)) return '—';
      return key || '—';
    },
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('@/services/deals.service', () => ({
  getDealById: jest.fn(),
  sanitizeDeal: (d: any) => d,
  getDealAnalytics: jest.fn(),
}));

jest.mock('@/services/activities.service', () => ({
  getUnifiedTimeline: jest.fn(),
}));

jest.mock('@/services/leads.service', () => ({
  getMatchingLeads: jest.fn(),
}));

jest.mock('@/services/stageEngine.service', () => ({
  getDealHealth: jest.fn(),
}));

jest.mock('@/utils/format.utils', () => ({
  formatSize: () => '1200 Sq Ft',
  getSizeLabel: () => '1200 Sq Ft',
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('DealDetailScreen Document Lifecycle UX (M16-R2.24 WP2)', () => {
  const sampleDeal = {
    _id: 'deal-100',
    dealNo: 'DEAL-2026-01',
    projectName: 'Skyline Enclave',
    unitNo: 'A-204',
    stage: 'Negotiation',
    documents: [
      {
        url: 'https://legacy.example/deal-ats.pdf',
        documentType: 'Legacy Agreement to Sell',
        documentNo: 'ATS-10',
      },
    ],
  };

  const samplePhase11Docs = [
    {
      documentId: 'deal-doc-pending',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'PENDING',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Pending Deal Draft' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'deal-doc-uploading',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'UPLOADING',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Uploading Deal Draft' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'deal-doc-processing',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'PROCESSING',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Processing Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'deal-doc-validation',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'CONTENT_VALIDATION',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Validating Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'deal-doc-malware',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'MALWARE_POLICY',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Scanning Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'deal-doc-active',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'ACTIVE',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Active Signed Deal PDF' },
      currentVersion: 'ver-deal-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 4096,
    },
    {
      documentId: 'deal-doc-rejected',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'REJECTED',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Rejected Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'deal-doc-quarantined',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'QUARANTINED',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Quarantined Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'deal-doc-unknown',
      entityType: 'Deal',
      entityId: 'deal-100',
      state: 'UNRECOGNIZED_STATUS',
      metadata: { documentCategory: LEGAL_CAT_ID, documentType: 'Unknown State Deal PDF' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    clearDetailCacheForTests();
    await AsyncStorage.clear();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (getDealById as jest.Mock).mockResolvedValue({ data: sampleDeal });
    (getUnifiedTimeline as jest.Mock).mockResolvedValue({ data: [] });
    (getMatchingLeads as jest.Mock).mockResolvedValue({ data: [] });
    (getDealHealth as jest.Mock).mockResolvedValue({ score: 85 });
    (api.post as jest.Mock).mockResolvedValue({ data: { data: null } });
    (api.get as jest.Mock).mockResolvedValue({ data: { stageHistory: [] } });
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: samplePhase11Docs, error: null });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example/deal-active.pdf' },
      error: null,
    });
  });

  it('enforces Phase 11 lifecycle visibility and fail-closed preview rules while preserving legacy documents', async () => {
    const { getAllByText, getByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Legacy Agreement to Sell')).toBeTruthy(), { timeout: 4000 });

    const pressPreviewIconFor = (label: string) => {
      let node: any = getByText(label).parent;
      while (node) {
        const matches = node
          .findAllByType('Ionicons' as any)
          .filter((el: any) => el.props?.name === 'eye-outline');
        if (matches.length === 1) {
          fireEvent.press(matches[0]);
          return;
        }
        if (matches.length > 1) break;
        node = node.parent;
      }
      throw new Error(`Could not locate unique eye-outline preview icon for "${label}"`);
    };

    expect(getAllByText('Incomplete')).toHaveLength(2);
    expect(getAllByText('Scan Pending')).toHaveLength(3);
    expect(getByText('Rejected')).toBeTruthy();
    expect(getByText('Quarantined')).toBeTruthy();
    expect(getByText('Unavailable')).toBeTruthy();
    expect(getByText('Active Signed Deal PDF')).toBeTruthy();

    const incompleteBadges = getAllByText('Incomplete');
    fireEvent.press(incompleteBadges[0]);
    fireEvent.press(incompleteBadges[1]);
    expect(Alert.alert).toHaveBeenCalledWith('Incomplete Upload', expect.stringContaining('uploaded file yet'));

    const scanPendingBadges = getAllByText('Scan Pending');
    fireEvent.press(scanPendingBadges[0]);
    fireEvent.press(scanPendingBadges[1]);
    fireEvent.press(scanPendingBadges[2]);
    expect(Alert.alert).toHaveBeenCalledWith('Security Scan Pending', expect.stringContaining('malware'));

    fireEvent.press(getByText('Rejected'));
    fireEvent.press(getByText('Quarantined'));
    fireEvent.press(getByText('Unavailable'));
    expect(docService.getDownloadUrl).not.toHaveBeenCalled();

    pressPreviewIconFor('Active Signed Deal PDF');
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('deal-doc-active', 'ver-deal-1');
      expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example/deal-active.pdf');
    });

    pressPreviewIconFor('Legacy Agreement to Sell');
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledWith('https://legacy.example/deal-ats.pdf');
    });
    expect(docService.getDownloadUrl).toHaveBeenCalledTimes(1);
  });

  it('renders Lead-style hero header, Journey arrow strip, Activities timeline, and reordered tabs', async () => {
    const { getAllByText, getByText, getByLabelText, queryByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Deal Details')).toBeTruthy(), { timeout: 4000 });

    expect(getByText(/#DEAL-2026-01/)).toBeTruthy();
    expect(getByText('A-204')).toBeTruthy();
    expect(getAllByText('Skyline Enclave').length).toBeGreaterThanOrEqual(1);
    expect(queryByText('Journey Intel')).toBeNull();
    ['Activities', 'Details', 'Analysis', 'Financial', 'Marketing', 'Location', 'Match', 'Owner', 'History', 'Documents'].forEach((tab) =>
      expect(getAllByText(tab).length).toBeGreaterThanOrEqual(1)
    );

    expect(getByText('Nego')).toBeTruthy();
    fireEvent.press(getByText('Nego'));
    expect(getByText('Nego Stage Journey')).toBeTruthy();

    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();
  });

  it('unwraps populated lookup objects on deal intent cleanly without React child errors', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    (getDealById as jest.Mock).mockResolvedValueOnce({
      data: {
        ...sampleDeal,
        intent: {
          _id: 'lkp-intent-1',
          lookup_type: 'Intent',
          lookup_value: 'Sell',
          code: 'SELL',
          isActive: true,
          order: 1,
          __v: 0,
        },
      },
    });

    const { getAllByText, getByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Deal Details')).toBeTruthy(), { timeout: 4000 });
    expect(getAllByText('Sell').length).toBeGreaterThanOrEqual(1);
    const errors = errorSpy.mock.calls.flat().map(String).join(' ');
    expect(errors).not.toContain('Objects are not valid as a React child');
  });

  it('extracts and renders matched leads from matchingLeads response payload', async () => {
    (getMatchingLeads as jest.Mock).mockResolvedValueOnce({
      success: true,
      count: 1,
      matchingLeads: [
        {
          _id: 'lead-match-1',
          firstName: 'Rohan',
          lastName: 'Kapoor',
          mobile: '+919876543210',
          score: 88,
        },
      ],
    });

    const { getAllByText, getByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Deal Details')).toBeTruthy(), { timeout: 4000 });
    fireEvent.press(getAllByText('Match')[0]);

    await waitFor(() => {
      expect(getByText('Rohan Kapoor')).toBeTruthy();
      expect(getByText('+919876543210')).toBeTruthy();
      expect(getByText('88% Match')).toBeTruthy();
    });
  });

  it('omits header stage pill next to Sell and renders full owner details and ownership history source/date', async () => {
    (getDealById as jest.Mock).mockResolvedValueOnce({
      data: {
        ...sampleDeal,
        intent: { lookup_value: 'Sell' },
        block: 'Sector C',
        unitType: { lookup_value: 'Ordinary' },
        isPublished: true,
        inventoryId: {
          _id: 'inv-100',
          owners: [
            {
              _id: 'owner-1',
              name: 'Ramesh',
              surname: 'Verma',
              fatherName: 'Mohan Verma',
              phones: [
                { number: '9876543210', type: 'Personal' },
                { number: '9988776655', type: 'Work' },
              ],
              emails: [{ address: 'ramesh@example.com', type: 'Personal' }],
              personalAddress: {
                hNo: 'H.No 42',
                street: 'Sector 15',
                city: { lookup_value: 'Panchkula' },
                state: { lookup_value: 'Haryana' },
                country: 'India',
                pincode: '134113',
              },
            },
          ],
          associates: [
            {
              relationship: 'Brother',
              contact: {
                _id: 'assoc-1',
                name: 'Karan',
                surname: 'Verma',
                fatherName: 'Mohan Verma',
                phones: [{ number: '9812345678', type: 'Mobile' }],
                emails: [{ address: 'karan@example.com', type: 'Personal' }],
              },
            },
          ],
          ownerHistory: [
            {
              contactId: 'prev-owner-1',
              contactName: 'Suresh Gupta',
              contactMobile: '9811112222',
              type: 'Removed',
              date: '2026-11-10T10:30:00.000Z',
              source: 'Deal by us',
              role: 'Property Owner',
            },
            {
              contactId: 'owner-1',
              contactName: 'Ramesh Verma',
              contactMobile: '9876543210',
              type: 'Added',
              date: '2026-11-10T10:30:00.000Z',
              source: 'Deal by us',
              role: 'Property Owner',
            },
          ],
        },
      },
    });

    const { getAllByText, getByLabelText, getByTestId, getByText, queryByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Deal Details')).toBeTruthy(), { timeout: 4000 });
    expect(queryByText('Promote')).toBeNull();
    expect(queryByText('Mark Lost')).toBeNull();
    expect(getByText('Share')).toBeTruthy();
    fireEvent.press(getByLabelText('Quick add action'));
    expect(getByText('Deal Command Actions')).toBeTruthy();
    expect(getByText('Mark Lost')).toBeTruthy();
    fireEvent.press(getByLabelText('Close Deal Command Actions'));
    expect(getAllByText('Match')).toHaveLength(1);
    await waitFor(() => expect(getByText('Matched Leads')).toBeTruthy(), { timeout: 4000 });
    expect(queryByText('Negotiation · Sell')).toBeNull();
    expect(queryByText(/Block Sector C/)).toBeNull();
    expect(getByText(/Skyline Enclave • Sector C/)).toBeTruthy();
    expect(getAllByText('Ordinary').length).toBeGreaterThanOrEqual(1);
    expect(getByTestId('hero-live-pill')).toBeTruthy();

    fireEvent.press(getAllByText('Owner')[0]);
    await waitFor(() => {
      expect(getByText('Ramesh Verma')).toBeTruthy();
      expect(getAllByText("Father's Name: Mohan Verma")).toHaveLength(2);
      expect(getByText('9876543210')).toBeTruthy();
      expect(getByText('9988776655')).toBeTruthy();
      expect(getByText('ramesh@example.com')).toBeTruthy();
      expect(getByText('H.No 42, Sector 15, Panchkula, Haryana, India, 134113')).toBeTruthy();
      expect(getByText('Associates (1)')).toBeTruthy();
      expect(getByText('Karan Verma')).toBeTruthy();
      expect(getByText('Brother')).toBeTruthy();
      expect(getByText('ASSOCIATE · BROTHER')).toBeTruthy();
      expect(getByText('9812345678')).toBeTruthy();
    });

    fireEvent.press(getAllByText('History')[0]);
    await waitFor(() => {
      expect(getByText('Suresh Gupta')).toBeTruthy();
      expect(getByText('Source: Deal by us')).toBeTruthy();
      expect(getByText('PREVIOUS OWNER')).toBeTruthy();
      expect(getAllByText('Ramesh Verma')).toHaveLength(1);
    });
  });

  it('renders Rental & Lease Commercials in Financial tab and hides Net Landed Cost Sheet on Rent deals', async () => {
    (getDealById as jest.Mock).mockResolvedValue({
      success: true,
      data: {
        _id: 'deal-rent-200',
        dealNo: 'RENT-2026-09',
        projectName: 'Central Park Flower Valley',
        unitNo: 'C-802',
        stage: 'Open',
        intent: { _id: 'intent-rent', lookup_value: 'Rent' },
        price: 42000,
        financialDetails: {
          monthlyRent: 42000,
          securityDeposit: 84000,
          leaseTermMonths: 11,
          lockInMonths: 6,
          escalationPercent: 5,
        },
        rentalConfig: {
          maintenanceCharges: 3200,
          preferredTenantType: 'Family',
        },
      },
    });

    const { getByText, queryByText } = render(<DealDetailScreen />);

    await waitFor(() => expect(getByText('Financial')).toBeTruthy(), { timeout: 4000 });
    fireEvent.press(getByText('Financial'));

    await waitFor(() => {
      expect(getByText('Rental & Lease Commercials')).toBeTruthy();
      expect(getByText('Monthly Rent')).toBeTruthy();
      expect(getByText('Security Deposit')).toBeTruthy();
      expect(getByText('₹42,000')).toBeTruthy();
      expect(getByText('₹84,000')).toBeTruthy();
      expect(getByText('11 Months')).toBeTruthy();
      expect(getByText('Reserve / Convert to Rental Tenancy')).toBeTruthy();
    });
    expect(queryByText('Net Landed Cost Sheet')).toBeNull();
  });
});
