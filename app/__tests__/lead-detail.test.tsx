import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearDetailCacheForTests } from '@/utils/detailCache';
import LeadDetailScreen from '../lead-detail';
import { getLeadById, getMatchingInventory } from '@/services/leads.service';
import { getActivities, getUnifiedTimeline } from '@/services/activities.service';
import { getInventoryByContact } from '@/services/inventory.service';
import { getMatchingDeals } from '@/services/deals.service';
import api from '@/services/api';
import * as docService from '@/services/documents.service';

const KYC_CAT_ID = '64a000000000000000000009';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'lead-100' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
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

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [KYC_CAT_ID]: 'KYC',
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
  default: { get: jest.fn() },
}));

jest.mock('@/services/leads.service', () => ({
  getLeadById: jest.fn(),
  getMatchingInventory: jest.fn(),
  leadName: (l: any) => [l?.firstName, l?.lastName].filter(Boolean).join(' ') || 'Lead',
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
  getOrCreateCallActivity: jest.fn(),
  getUnifiedTimeline: jest.fn(),
}));

jest.mock('@/services/inventory.service', () => ({
  getInventoryByContact: jest.fn(),
}));

jest.mock('@/services/deals.service', () => ({
  getMatchingDeals: jest.fn(),
}));

jest.mock('@/services/stageEngine.service', () => ({
  STAGE_COLORS: {},
}));

jest.mock('@/hooks/useLeadIntelligence', () => ({
  useLeadIntelligence: () => ({
    purchaseIntent: { level: 'Moderate', emoji: '', color: '#F59E0B' },
    closingProbability: { score: 50, stages: [] },
    riskLevel: { status: 'Stable', color: '#10B981', reason: 'Active' },
    playbookAction: 'Follow up',
    score: 50,
  }),
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('LeadDetailScreen Document Lifecycle UX (M16-R2.24 WP2)', () => {
  const sampleLead = {
    _id: 'lead-100',
    firstName: 'Aarav',
    lastName: 'Mehta',
    mobile: '9988776655',
    documents: [
      {
        url: 'https://legacy.example/lead-kyc.pdf',
        documentType: 'Legacy KYC PDF',
        documentNo: 'LEG-KYC-1',
      },
    ],
  };

  const samplePhase11Docs = [
    {
      documentId: 'doc-pending',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'PENDING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Pending Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'doc-uploading',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'UPLOADING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Uploading Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'doc-processing',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'PROCESSING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Processing Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'doc-validation',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'CONTENT_VALIDATION',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Validating Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'doc-malware',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'MALWARE_POLICY',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Scanning Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'doc-active',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'ACTIVE',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Verified Lead Agreement' },
      currentVersion: 'ver-active-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 4096,
    },
    {
      documentId: 'doc-rejected',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'REJECTED',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Rejected Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'doc-quarantined',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'QUARANTINED',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Quarantined Lead Proof' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'doc-unknown',
      entityType: 'Lead',
      entityId: 'lead-100',
      state: 'MYSTERY_TERMINAL',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Unknown State Lead Proof' },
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
    (getLeadById as jest.Mock).mockResolvedValue({ data: sampleLead });
    (getUnifiedTimeline as jest.Mock).mockResolvedValue({ data: [] });
    (getMatchingDeals as jest.Mock).mockResolvedValue({ data: [] });
    (getMatchingInventory as jest.Mock).mockResolvedValue({ data: [] });
    (getActivities as jest.Mock).mockResolvedValue({ data: [] });
    (getInventoryByContact as jest.Mock).mockResolvedValue({ data: [] });
    (api.get as jest.Mock).mockResolvedValue({ data: { stageHistory: [] } });
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: samplePhase11Docs, error: null });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example/lead-active.pdf' },
      error: null,
    });
  });

  it('enforces Phase 11 lifecycle visibility and fail-closed preview rules while preserving legacy documents', async () => {
    const { getAllByText, getByText } = render(<LeadDetailScreen />);

    await waitFor(() => expect(getByText('Aarav Mehta')).toBeTruthy(), { timeout: 4000 });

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
    expect(getByText('Legacy KYC PDF')).toBeTruthy();
    expect(getByText('Verified Lead Agreement')).toBeTruthy();

    // Non-active lifecycle groups do not expose a preview eye action and never call getDownloadUrl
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

    // Active document opens via authorized backend download-url endpoint
    pressPreviewIconFor('Verified Lead Agreement');
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('doc-active', 'ver-active-1');
      expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example/lead-active.pdf');
    });

    // Legacy document opens its URL directly without calling Phase 11 download-url
    pressPreviewIconFor('Legacy KYC PDF');
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledWith('https://legacy.example/lead-kyc.pdf');
    });
    expect(docService.getDownloadUrl).toHaveBeenCalledTimes(1);
  });

  it('renders hero header, activities timeline with due dates, tasks, notes, and preserves all lead detail fields', async () => {
    const richLead = {
      ...sampleLead,
      leadId: '22886',
      email: 'aarav.mehta@example.com',
      lead_classification: 'Hot',
      leadScore: 88,
      stage: 'Site Visit Scheduled',
      source: 'MagicBricks',
      subSource: 'Premium Listing',
      tags: ['NRI', 'Urgent'],
      notes: 'Buyer prefers corner plot',
      description: 'Looking for immediate possession',
      requirement: 'Buy',
      propertyType: 'Residential',
      subType: 'Plot',
      budget: '2 Cr',
      purpose: 'End Use',
      assignment: {
        assignedTo: { fullName: 'Sneha Koli' },
        team: [{ name: 'Alpha Team' }],
      },
      contactDetails: {
        title: 'Mr.',
        phones: [{ number: '9988776655' }, { number: '9876543210' }],
        emails: [{ address: 'aarav.mehta@example.com' }],
        company: 'Mehta Infra',
        designation: 'Director',
        personalAddress: {
          hNo: 'Flat 302',
          street: 'Green Valley Apt',
          city: 'Pune',
          state: 'Maharashtra',
        },
        educations: [{ education: 'MBA', degree: 'Finance', school: 'IIM' }],
        loans: [{ loanType: 'Home', loanAmount: '5000000', bank: 'HDFC' }],
        incomes: [{ incomeType: 'Business', amount: '2500000' }],
      },
    };

    const sampleTimeline = [
      {
        _id: 'act-1',
        source: 'activity',
        type: 'call',
        title: 'Outbound Call : Status : Busy',
        description: 'Reason: Call Rejected',
        status: 'Pending',
        actor: 'Sneha Koli',
        dueDate: '2026-03-21T16:18:00.000Z',
        timestamp: '2026-03-21T14:08:00.000Z',
        metadata: { details: { duration: 0, note: 'Callback requested at 5 PM' } },
      },
      {
        _id: 'act-2',
        source: 'activity',
        type: 'task',
        title: 'Send Floor Plan PDF',
        status: 'Pending',
        actor: 'Sneha Koli',
        dueDate: '2026-03-22T10:00:00.000Z',
        timestamp: '2026-03-21T12:00:00.000Z',
        metadata: { details: { tasks: [{ subject: 'Verify plot availability', reminderTime: '10:00' }] } },
      },
    ];

    (getLeadById as jest.Mock).mockResolvedValue({ data: richLead });
    (getUnifiedTimeline as jest.Mock).mockResolvedValue({ data: sampleTimeline });
    (getMatchingDeals as jest.Mock).mockResolvedValue({
      data: [{
        _id: 'deal-match-1',
        unitNo: 'A-101',
        projectName: 'Skyline',
        score: 92,
        price: '2.1 Cr',
        stage: 'Negotiation',
        matchDetails: ['Location Match', 'Category Alignment', 'Budget Fit', 'Facing Bonus'],
      }],
    });

    const { getAllByText, getByText, getByLabelText, queryByText } = render(<LeadDetailScreen />);

    await waitFor(() => expect(getByText('Mr. Aarav Mehta')).toBeTruthy(), { timeout: 4000 });

    // Hero header parity (stage pill under name removed since stage arrows are in hero)
    expect(getByText('Lead Details')).toBeTruthy();
    expect(getByText(/#22886/)).toBeTruthy();
    expect(getByText('Hot • 88')).toBeTruthy();
    expect(queryByText('Site Visit Scheduled')).toBeNull();
    expect(getByText('9988776655, 9876543210')).toBeTruthy();
    expect(getAllByText('aarav.mehta@example.com').length).toBeGreaterThanOrEqual(1);
    expect(getAllByText('Flat 302, Green Valley Apt, Pune, Maharashtra').length).toBeGreaterThanOrEqual(1);
    expect(getByText(/Last activity:/)).toBeTruthy();

    // Hero action labels
    expect(getByText('Call')).toBeTruthy();
    expect(getByText('WhatsApp')).toBeTruthy();
    expect(getAllByText('Email')).toHaveLength(1);
    expect(getAllByText('SMS')).toHaveLength(1);
    expect(getByText('Share')).toBeTruthy();

    // Details section: Lead Information (First Name / Last Name) and Title removed; Requirement Main Need removed
    expect(queryByText('Lead Information')).toBeNull();
    expect(queryByText('First Name')).toBeNull();
    expect(queryByText('Last Name')).toBeNull();
    expect(queryByText('Title')).toBeNull();
    expect(queryByText('Main Need')).toBeNull();

    // Match card: all horizontal tags visible, stage above price, sticky Share button on selection
    expect(getByText('92% Match')).toBeTruthy();
    expect(getByText('Location Match')).toBeTruthy();
    expect(getByText('Category Alignment')).toBeTruthy();
    expect(getByText('Budget Fit')).toBeTruthy();
    expect(getByText('Facing Bonus')).toBeTruthy();
    expect(queryByText('WA')).toBeNull();

    fireEvent.press(getByLabelText('Select A-101 • Skyline'));
    expect(getAllByText('Send (1)').length).toBeGreaterThanOrEqual(1);

    // Tabs parity: Tasks and Notes removed from header menu; Documents placed last on the right
    ['Activities', 'Details', 'Requirement', 'Match', 'Inventory', 'Intelligence', 'Documents'].forEach(
      (tabLabel) => expect(getAllByText(tabLabel).length).toBeGreaterThanOrEqual(1)
    );
    expect(queryByText('Docs')).toBeNull();
    expect(queryByText('Tasks')).toBeNull();
    expect(queryByText('Notes')).toBeNull();

    // Timeline parity (including mapped Notes & Tasks)
    expect(getAllByText(/Outbound Call : Status : Busy/).length).toBeGreaterThanOrEqual(1);
    expect(getAllByText(/Callback requested at 5 PM/).length).toBeGreaterThanOrEqual(1);
    expect(getByText(/Due on 21\/03\/2026/)).toBeTruthy();

    // Preserved Details, Requirements, Tasks & Notes data
    expect(getByText('MagicBricks')).toBeTruthy();
    expect(getByText('Alpha Team')).toBeTruthy();
    expect(getByText('Mehta Infra')).toBeTruthy();
    expect(getByText('End Use')).toBeTruthy();
    expect(getByText('Buyer prefers corner plot')).toBeTruthy();
    expect(getByText('Verify plot availability')).toBeTruthy();
    expect(getByText('10:00')).toBeTruthy();
    expect(getAllByText(/Send Floor Plan PDF/).length).toBeGreaterThanOrEqual(1);

    // Filter button works and includes Calls, Tasks, and Notes filters
    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Calls')).toBeTruthy();
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();

    // Journey arrow pipeline renders without extra top heading row, preserves stage details & highlights active stage
    expect(queryByText('Journey Intel')).toBeNull();
    expect(getByText('Incoming')).toBeTruthy();
    expect(getByText('Prospect')).toBeTruthy();
    expect(getByText('Opportunity')).toBeTruthy();
    expect(getAllByText(/0d · 0 acts/).length).toBeGreaterThanOrEqual(5);
    fireEvent.press(getByText('Opportunity'));
    expect(getByText('Opportunity Stage Journey')).toBeTruthy();

    // Sequence & Mark Lost moved from Hero Header into Quick Add Action Panel
    expect(queryByText('Sequence')).toBeNull();
    expect(queryByText('Mark Lost')).toBeNull();
    fireEvent.press(getByLabelText('Quick add action'));
    expect(getByText('Lead Quick Actions')).toBeTruthy();
    expect(getByText('Sequence')).toBeTruthy();
    expect(getByText('Mark Lost')).toBeTruthy();
  });
});
