import React from 'react';
import { Alert, Linking } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import ProjectDetailScreen from '../project-detail';
import { getProjectById } from '@/services/projects.service';
import { getActivities } from '@/services/activities.service';
import * as docService from '@/services/documents.service';

const MEDIA_CAT_ID = '64a000000000000000000001';
const KYC_CAT_ID = '64a000000000000000000009';
const IMAGE_TYPE_ID = '64b000000000000000000001';
const REGISTRY_TYPE_ID = '64b000000000000000000009';

const mockFocusCallbacks: Array<() => void> = [];

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'proj-100' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    mockFocusCallbacks.push(cb);
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      primary: '#0F766E',
    },
  }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [MEDIA_CAT_ID]: 'Media',
        [KYC_CAT_ID]: 'KYC',
        [IMAGE_TYPE_ID]: 'Image',
        [REGISTRY_TYPE_ID]: 'Registry Copy',
      };
      const key = typeof val === 'object' && val !== null ? val._id : String(val ?? '');
      if (map[key]) return map[key];
      if (/^[a-f0-9]{24}$/i.test(key)) return '—';
      return key || '—';
    },
  }),
}));

jest.mock('@/services/projects.service', () => ({
  getProjectById: jest.fn(),
  deleteProject: jest.fn(),
}));

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('ProjectDetailScreen Phase 11 Documents & Site Media Parity (WP3)', () => {
  const sampleProject = {
    _id: 'proj-100',
    name: 'Skyline Enclave',
    status: 'Active',
    projectDocuments: [
      { url: 'https://legacy/rera.pdf', documentType: 'RERA Certificate', documentNo: 'RERA-01' },
      { url: 'https://legacy/rera.pdf', documentType: 'RERA Certificate', documentNo: 'RERA-01' },
    ],
    projectImages: [
      { url: 'https://legacy/gate.jpg', title: 'Main Gate Photo' },
      { url: 'https://legacy/gate.jpg', title: 'Main Gate Photo' },
    ],
    projectVideos: [{ url: 'https://legacy/walkthrough.mp4', title: 'Site Walkthrough' }],
  };

  const samplePhase11Docs = [
    {
      documentId: 'p11-proj-media-1',
      entityType: 'Project',
      entityId: 'proj-100',
      state: 'ACTIVE',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: IMAGE_TYPE_ID,
        type: 'Image',
        name: 'Phase11 Clubhouse Elevation',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'image/jpeg',
      sizeBytes: 4096,
      createdAt: '2026-12-23T01:00:00.000Z',
      updatedAt: '2026-12-23T01:00:00.000Z',
    },
    {
      documentId: 'p11-proj-kyc-1',
      entityType: 'Project',
      entityId: 'proj-100',
      state: 'ACTIVE',
      metadata: {
        documentCategory: KYC_CAT_ID,
        documentName: 'KYC',
        documentType: REGISTRY_TYPE_ID,
        documentNo: 'REG-2026-99',
        name: 'Developer Registry Scan',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      // Even though mimeType is image/jpeg, KYC/Registry category MUST stay in Documents only!
      mimeType: 'image/jpeg',
      sizeBytes: 5120,
      createdAt: '2026-12-23T01:01:00.000Z',
      updatedAt: '2026-12-23T01:01:00.000Z',
    },
    {
      documentId: 'p11-proj-pending-media',
      entityType: 'Project',
      entityId: 'proj-100',
      state: 'PENDING',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: IMAGE_TYPE_ID,
        type: 'Image',
        name: 'Incomplete Tower Shot',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: null,
      sizeBytes: null,
      createdAt: '2026-12-23T01:02:00.000Z',
      updatedAt: '2026-12-23T01:02:00.000Z',
    },
    {
      documentId: 'p11-proj-scan-pending-media',
      entityType: 'Project',
      entityId: 'proj-100',
      state: 'MALWARE_POLICY',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: IMAGE_TYPE_ID,
        type: 'Image',
        name: 'Scanning Aerial Photo',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'image/jpeg',
      sizeBytes: 3072,
      createdAt: '2026-12-23T01:03:00.000Z',
      updatedAt: '2026-12-23T01:03:00.000Z',
    },
    {
      documentId: 'p11-proj-quarantined-doc',
      entityType: 'Project',
      entityId: 'proj-100',
      state: 'QUARANTINED',
      metadata: {
        documentCategory: KYC_CAT_ID,
        documentName: 'KYC',
        documentType: REGISTRY_TYPE_ID,
        documentNo: 'REG-QUAR-1',
        name: 'Quarantined KYC Scan',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'image/jpeg',
      sizeBytes: 4096,
      createdAt: '2026-12-23T01:04:00.000Z',
      updatedAt: '2026-12-23T01:04:00.000Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    mockFocusCallbacks.length = 0;
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (getProjectById as jest.Mock).mockResolvedValue({ data: sampleProject });
    (getActivities as jest.Mock).mockResolvedValue({ data: [] });
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: samplePhase11Docs, error: null });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example.com/project-media.jpg' },
      error: null,
    });
  });

  it('partitions Phase 11 Media into Site Media, keeps KYC/Registry in Documents, deduplicates legacy arrays, and previews safely', async () => {
    const { getAllByText, getByText } = render(<ProjectDetailScreen />);

    await waitFor(() => expect(getByText('Skyline Enclave')).toBeTruthy(), { timeout: 4000 });

    // Site Media items: Phase 11 active media, Phase 11 pending media, scan-pending media, deduplicated legacy image + video
    expect(getByText('Phase11 Clubhouse Elevation')).toBeTruthy();
    expect(getByText('Scanning Aerial Photo')).toBeTruthy();
    expect(getByText('Scan Pending')).toBeTruthy();
    expect(getAllByText('Main Gate Photo')).toHaveLength(1);
    expect(getByText('Site Walkthrough')).toBeTruthy();
    expect(getByText('Incomplete Tower Shot')).toBeTruthy();
    expect(getByText('Incomplete')).toBeTruthy();

    // KYC/Registry documents render in Documents section (NOT in Site Media) including quarantined item badge
    expect(getAllByText('Registry Copy')).toHaveLength(2);
    expect(getByText('No: REG-2026-99')).toBeTruthy();
    expect(getByText('Quarantined')).toBeTruthy();
    expect(getAllByText('RERA Certificate')).toHaveLength(1);

    // Phase 11 active media opens via signed download-url endpoint
    fireEvent.press(getByText('Phase11 Clubhouse Elevation'));
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('p11-proj-media-1', 'v1');
      expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example.com/project-media.jpg');
    });

    const downloadCallsAfterActive = (docService.getDownloadUrl as jest.Mock).mock.calls.length;

    // MALWARE_POLICY media blocks preview cleanly and never calls getDownloadUrl
    fireEvent.press(getByText('Scanning Aerial Photo'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Security Scan Pending',
      expect.stringContaining('malware')
    );

    // QUARANTINED document blocks preview cleanly and never calls getDownloadUrl
    fireEvent.press(getByText('Quarantined'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Document Unavailable',
      expect.stringContaining('quarantined')
    );

    // Incomplete Phase 11 upload shows truthful Incomplete Upload alert rather than calling getDownloadUrl
    fireEvent.press(getByText('Incomplete Tower Shot'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Incomplete Upload',
      expect.stringContaining('does not have an uploaded file yet')
    );
    expect(docService.getDownloadUrl).toHaveBeenCalledTimes(downloadCallsAfterActive);

    // Focus refresh fetches updated Phase 11 docs after returning from upload screen
    const callsBeforeRefocus = (docService.listDocuments as jest.Mock).mock.calls.length;
    await act(async () => {
      for (const cb of mockFocusCallbacks) cb();
    });
    await waitFor(() => {
      expect((docService.listDocuments as jest.Mock).mock.calls.length).toBeGreaterThan(callsBeforeRefocus);
    });
  });

  it('renders Lead-style hero header, Activities timeline, Overview snapshot, and Resources tab parity', async () => {
    const { getAllByText, getByText, getByLabelText } = render(<ProjectDetailScreen />);

    await waitFor(() => expect(getByText('Project Details')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('Skyline Enclave')).toBeTruthy();
    ['Activities', 'Overview', 'Resources'].forEach((tab) =>
      expect(getAllByText(tab).length).toBeGreaterThanOrEqual(1)
    );

    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();
  });
});
