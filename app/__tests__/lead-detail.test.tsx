import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
});
