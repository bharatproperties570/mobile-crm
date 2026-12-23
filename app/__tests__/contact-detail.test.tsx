import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ContactDetailScreen from '../contact-detail';
import { getContactById } from '@/services/contacts.service';
import { getUnifiedTimeline } from '@/services/activities.service';
import { getInventoryByContact, getInventoryHistoryByContact } from '@/services/inventory.service';
import { getDeals } from '@/services/deals.service';
import * as docService from '@/services/documents.service';

const KYC_CAT_ID = '64a000000000000000000009';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'contact-100' }),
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

jest.mock('@/services/contacts.service', () => ({
  getContactById: jest.fn(),
  contactFullName: (c: any) => c?.fullName || [c?.name, c?.surname].filter(Boolean).join(' ') || 'Contact',
  contactPhone: (c: any) => c?.phones?.[0]?.number || c?.mobile || '',
  contactEmail: (c: any) => c?.emails?.[0]?.address || c?.email || '',
  lookupVal: (v: any) => (typeof v === 'string' ? v : v?.lookup_value || ''),
}));

jest.mock('@/services/activities.service', () => ({
  getUnifiedTimeline: jest.fn(),
}));

jest.mock('@/services/inventory.service', () => ({
  getInventoryByContact: jest.fn(),
  getInventoryHistoryByContact: jest.fn(),
}));

jest.mock('@/services/deals.service', () => ({
  getDeals: jest.fn(),
}));

jest.mock('@/utils/format.utils', () => ({
  formatSize: () => '1500 Sq Ft',
  getSizeLabel: () => '1500 Sq Ft',
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('ContactDetailScreen Document Lifecycle UX (M16-R2.24 WP2)', () => {
  const sampleContact = {
    _id: 'contact-100',
    name: 'Rohan',
    surname: 'Kapoor',
    fullName: 'Rohan Kapoor',
    phones: [{ number: '9811112222' }],
    emails: [{ address: 'rohan.kapoor@example.com' }],
    documents: [
      {
        url: 'https://legacy.example/contact-pan.pdf',
        documentType: 'Legacy Contact PAN',
        documentNo: 'PAN-LEGACY-1',
      },
    ],
  };

  const samplePhase11Docs = [
    {
      documentId: 'c-doc-pending',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'PENDING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Pending Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'c-doc-uploading',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'UPLOADING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Uploading Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
    },
    {
      documentId: 'c-doc-processing',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'PROCESSING',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Processing Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'c-doc-validation',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'CONTENT_VALIDATION',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Validating Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'c-doc-malware',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'MALWARE_POLICY',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Scanning Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 2048,
    },
    {
      documentId: 'c-doc-active',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'ACTIVE',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Verified Contact Aadhaar' },
      currentVersion: 'ver-contact-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 4096,
    },
    {
      documentId: 'c-doc-rejected',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'REJECTED',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Rejected Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'c-doc-quarantined',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'QUARANTINED',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Quarantined Contact ID' },
      currentVersion: 'ver-1',
      versionNumber: 1,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    },
    {
      documentId: 'c-doc-unknown',
      entityType: 'Contact',
      entityId: 'contact-100',
      state: 'CUSTOM_TERMINAL_STATE',
      metadata: { documentCategory: KYC_CAT_ID, documentType: 'Unknown State Contact ID' },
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
    (getContactById as jest.Mock).mockResolvedValue({ data: sampleContact });
    (getUnifiedTimeline as jest.Mock).mockResolvedValue({ data: [] });
    (getInventoryByContact as jest.Mock).mockResolvedValue({
      records: [
        {
          _id: 'inv-owned-1',
          projectName: 'Skyline',
          unitNumber: 'B-12',
          inventoryDocuments: [
            { url: 'https://legacy.example/inv-allotment.pdf', documentType: 'Legacy Inventory Allotment', documentNo: 'ALLOT-1' },
          ],
        },
      ],
    });
    (getInventoryHistoryByContact as jest.Mock).mockResolvedValue({ records: [] });
    (getDeals as jest.Mock).mockResolvedValue({ records: [] });
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: samplePhase11Docs, error: null });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example/contact-active.pdf' },
      error: null,
    });
  });

  it('enforces Phase 11 lifecycle visibility and fail-closed preview rules while preserving contact and owned-inventory legacy documents', async () => {
    const { getAllByText, getByText } = render(<ContactDetailScreen />);

    await waitFor(() => expect(getByText('Rohan Kapoor')).toBeTruthy(), { timeout: 4000 });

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
    expect(getByText('Legacy Contact PAN')).toBeTruthy();
    expect(getByText('Legacy Inventory Allotment')).toBeTruthy();
    expect(getByText('Verified Contact Aadhaar')).toBeTruthy();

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

    pressPreviewIconFor('Verified Contact Aadhaar');
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('c-doc-active', 'ver-contact-1');
      expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example/contact-active.pdf');
    });

    pressPreviewIconFor('Legacy Contact PAN');
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledWith('https://legacy.example/contact-pan.pdf');
    });

    pressPreviewIconFor('Legacy Inventory Allotment');
    await waitFor(() => {
      expect(Linking.openURL).toHaveBeenCalledWith('https://legacy.example/inv-allotment.pdf');
    });
    expect(docService.getDownloadUrl).toHaveBeenCalledTimes(1);
  });
});
