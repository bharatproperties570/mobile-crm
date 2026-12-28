import React from 'react';
import { Alert, Linking } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import InventoryDetailScreen from '../inventory-detail';
import api from '@/services/api';
import * as docService from '@/services/documents.service';
import { getActivities } from '@/services/activities.service';

const MEDIA_CAT_ID = '64a000000000000000000001';
const LEGAL_CAT_ID = '64a000000000000000000002';
const IMAGE_TYPE_ID = '64b000000000000000000001';
const VIDEO_TYPE_ID = '64b000000000000000000002';
const REGISTRY_TYPE_ID = '64b000000000000000000003';

const mockFocusCallbacks: Array<() => void> = [];

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'inv-100', _unitNo: 'A-101', _projectName: 'Skyline' }),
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

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(),
}));

jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: jest.fn() },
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

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({ trackCall: jest.fn() }),
}));

jest.mock('@/context/LookupContext', () => ({
  useLookup: () => ({
    lookups: [],
    getLookupValue: (_type: string, val: any) => {
      const map: Record<string, string> = {
        [MEDIA_CAT_ID]: 'Media',
        [LEGAL_CAT_ID]: 'Legal',
        [IMAGE_TYPE_ID]: 'Image',
        [VIDEO_TYPE_ID]: 'Video',
        [REGISTRY_TYPE_ID]: 'Registry',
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

jest.mock('@/services/activities.service', () => ({
  getActivities: jest.fn(),
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('InventoryDetailScreen Phase 11 Media Gallery (M16-R2.7)', () => {
  const sampleInventory = {
    _id: 'inv-100',
    unitNumber: 'A-101',
    projectName: 'Skyline',
    inventoryDocuments: [{ url: 'https://legacy/deed.pdf', documentType: 'Legacy Deed' }],
    inventoryImages: [{ url: 'https://legacy/photo.jpg', title: 'Legacy Photo' }],
    inventoryVideos: [{ url: 'https://legacy/tour.mp4', title: 'Legacy Tour' }],
  };

  const samplePhase11Docs = [
    {
      documentId: 'p11-img-1',
      entityType: 'Inventory',
      entityId: 'inv-100',
      state: 'ACTIVE',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: IMAGE_TYPE_ID,
        type: 'Image',
        name: 'Phase11 Balcony Photo',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      createdAt: '2026-02-01T10:00:00.000Z',
      updatedAt: '2026-02-01T10:00:00.000Z',
    },
    {
      documentId: 'p11-vid-1',
      entityType: 'Inventory',
      entityId: 'inv-100',
      state: 'ACTIVE',
      metadata: {
        documentCategory: MEDIA_CAT_ID,
        documentName: 'Media',
        documentType: VIDEO_TYPE_ID,
        type: 'Video',
        name: 'Phase11 Walkthrough Video',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'video/mp4',
      sizeBytes: 10240,
      createdAt: '2026-02-01T10:05:00.000Z',
      updatedAt: '2026-02-01T10:05:00.000Z',
    },
    {
      documentId: 'p11-doc-1',
      entityType: 'Inventory',
      entityId: 'inv-100',
      state: 'ACTIVE',
      metadata: {
        documentCategory: LEGAL_CAT_ID,
        documentName: 'Legal',
        documentType: REGISTRY_TYPE_ID,
        type: 'Registry',
        documentNo: 'REG-991',
        name: 'Registry Scan',
      },
      currentVersion: 'v1',
      versionNumber: 1,
      mimeType: 'image/jpeg',
      sizeBytes: 4096,
      createdAt: '2026-02-01T10:10:00.000Z',
      updatedAt: '2026-02-01T10:10:00.000Z',
    },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    mockFocusCallbacks.length = 0;
    await AsyncStorage.clear();
    (api.get as jest.Mock).mockResolvedValue({ data: { data: sampleInventory } });
    (getActivities as jest.Mock).mockResolvedValue({ data: [] });
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: samplePhase11Docs, error: null });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example/file' },
      error: null,
    });
  });

  it('renders Phase 11 image/video alongside legacy media while keeping ordinary Phase 11 docs in Documents', async () => {
    const { getByText, UNSAFE_getAllByType } = render(<InventoryDetailScreen />);

    await waitFor(() => {
      expect(getByText('Phase11 Balcony Photo')).toBeTruthy();
      expect(getByText('Phase11 Walkthrough Video')).toBeTruthy();
      expect(getByText('Legacy Photo')).toBeTruthy();
      expect(getByText('Legacy Tour')).toBeTruthy();
      expect(getByText('Legacy Deed')).toBeTruthy();
      expect(getByText('Registry')).toBeTruthy();
      expect(getByText('REG-991')).toBeTruthy();
    });

    // Tapping Phase 11 media triggers the signed download URL flow via useDocumentManager
    fireEvent.press(getByText('Phase11 Balcony Photo'));
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('p11-img-1', 'v1');
    });

    // Verify icon breakdown in Media Gallery: Registry Scan is NOT rendered inside Media Gallery
    const icons = UNSAFE_getAllByType('Ionicons' as any);
    const playIcons = icons.filter((i: any) => i.props.name === 'play-circle');
    const imageIcons = icons.filter((i: any) => i.props.name === 'image');
    expect(playIcons).toHaveLength(2); // Phase 11 video + legacy video
    expect(imageIcons).toHaveLength(2); // Phase 11 image + legacy image (NOT the KYC/Legal image scan!)
  });

  it('preserves Phase 11 media after reload and refreshes documents when screen refocuses', async () => {
    const firstRender = render(<InventoryDetailScreen />);
    await waitFor(() => {
      expect(firstRender.getByText('Phase11 Balcony Photo')).toBeTruthy();
    });
    expect(docService.listDocuments).toHaveBeenCalledTimes(1);

    // Simulate returning from upload-media screen with a newly uploaded media item
    const updatedDocs = [
      ...samplePhase11Docs,
      {
        ...samplePhase11Docs[0],
        documentId: 'p11-img-2',
        metadata: { ...samplePhase11Docs[0].metadata, name: 'Freshly Uploaded Photo' },
      },
    ];
    (docService.listDocuments as jest.Mock).mockResolvedValue({ data: updatedDocs, error: null });

    const latestFocus = mockFocusCallbacks[mockFocusCallbacks.length - 1];
    await act(async () => {
      latestFocus();
    });

    await waitFor(() => {
      expect(firstRender.getByText('Freshly Uploaded Photo')).toBeTruthy();
    });
    expect(docService.listDocuments).toHaveBeenCalledTimes(2);

    // Simulate full screen reload (unmount + remount)
    firstRender.unmount();
    const reloadedRender = render(<InventoryDetailScreen />);
    await waitFor(() => {
      expect(reloadedRender.getByText('Freshly Uploaded Photo')).toBeTruthy();
      expect(reloadedRender.getByText('Phase11 Walkthrough Video')).toBeTruthy();
    });
  });

  it('surfaces backend PENDING media record with populated versionId as Incomplete (M16-R2.8)', async () => {
    (docService.listDocuments as jest.Mock).mockResolvedValue({
      data: [
        {
          documentId: 'p11-pending-1',
          entityType: 'Inventory',
          entityId: 'inv-100',
          state: 'PENDING',
          metadata: {
            documentCategory: MEDIA_CAT_ID,
            documentName: 'Media',
            documentType: IMAGE_TYPE_ID,
            type: 'Image',
            name: 'Unuploaded Draft Photo',
          },
          currentVersion: 'ver-draft-1',
          versionNumber: 1,
          mimeType: null,
          sizeBytes: null,
          createdAt: '2026-02-01T10:00:00.000Z',
          updatedAt: '2026-02-01T10:00:00.000Z',
        },
      ],
      error: null,
    });

    const { getByText } = render(<InventoryDetailScreen />);
    await waitFor(() => {
      expect(getByText('Unuploaded Draft Photo')).toBeTruthy();
      expect(getByText('Incomplete')).toBeTruthy();
    });

    fireEvent.press(getByText('Unuploaded Draft Photo'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Incomplete Upload',
      expect.stringContaining('does not have an uploaded file yet')
    );
    expect(docService.getDownloadUrl).not.toHaveBeenCalled();
  });

  it('blocks MALWARE_POLICY and REJECTED previews cleanly without calling getDownloadUrl (M16-R2.22)', async () => {
    (docService.listDocuments as jest.Mock).mockResolvedValue({
      data: [
        {
          documentId: 'p11-malware-policy-1',
          entityType: 'Inventory',
          entityId: 'inv-100',
          state: 'MALWARE_POLICY',
          metadata: {
            documentCategory: MEDIA_CAT_ID,
            documentName: 'Media',
            documentType: IMAGE_TYPE_ID,
            type: 'Image',
            name: 'Scanning Kitchen Photo',
          },
          currentVersion: 'v1',
          versionNumber: 1,
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
          createdAt: '2026-02-01T10:00:00.000Z',
          updatedAt: '2026-02-01T10:00:00.000Z',
        },
        {
          documentId: 'p11-rejected-doc-1',
          entityType: 'Inventory',
          entityId: 'inv-100',
          state: 'REJECTED',
          metadata: {
            documentCategory: LEGAL_CAT_ID,
            documentName: 'Legal',
            documentType: REGISTRY_TYPE_ID,
            name: 'Rejected Deed',
          },
          currentVersion: 'v1',
          versionNumber: 1,
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          createdAt: '2026-02-01T10:01:00.000Z',
          updatedAt: '2026-02-01T10:01:00.000Z',
        },
      ],
      error: null,
    });
    (api.get as jest.Mock).mockResolvedValue({
      data: { _id: 'inv-100', unitNumber: 'A-101', projectName: 'Skyline', inventoryDocuments: [], inventoryImages: [], inventoryVideos: [] },
    });

    const { getByText } = render(<InventoryDetailScreen />);
    await waitFor(() => {
      expect(getByText('Scanning Kitchen Photo')).toBeTruthy();
      expect(getByText('Scan Pending')).toBeTruthy();
      expect(getByText('Rejected')).toBeTruthy();
    });

    fireEvent.press(getByText('Scanning Kitchen Photo'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Security Scan Pending',
      expect.stringContaining('malware')
    );

    fireEvent.press(getByText('Rejected'));
    expect(Alert.alert).toHaveBeenCalledWith(
      'Document Unavailable',
      expect.stringContaining('rejected')
    );

    expect(docService.getDownloadUrl).not.toHaveBeenCalled();
  });

  it('renders Lead-style hero header, Activities timeline, Details banner, and Documents tab parity', async () => {
    const { getAllByText, getByText, getByLabelText } = render(<InventoryDetailScreen />);

    await waitFor(() => expect(getByText('Inventory Details')).toBeTruthy(), { timeout: 4000 });

    expect(getByText('A-101')).toBeTruthy();
    expect(getByText('Skyline')).toBeTruthy();
    ['Activities', 'Details', 'Location', 'Authority', 'Owner', 'History', 'Documents'].forEach((tab) =>
      expect(getAllByText(tab).length).toBeGreaterThanOrEqual(1)
    );

    fireEvent.press(getByLabelText('Filter activities'));
    expect(getByText('Tasks')).toBeTruthy();
    expect(getByText('Notes')).toBeTruthy();
  });

  it('renders complete owner profile (father name, all phones, emails, full address) and history source/date', async () => {
    (api.get as jest.Mock).mockResolvedValue({
      data: {
        _id: 'inv-100',
        unitNumber: 'A-101',
        projectName: 'Skyline',
        inventoryDocuments: [],
        inventoryImages: [],
        inventoryVideos: [],
        owners: [
          {
            _id: 'owner-inv-1',
            name: 'Anita',
            surname: 'Bansal',
            fatherName: 'Harish Bansal',
            phones: [
              { number: '9876500001', type: 'Personal' },
              { number: '9876500002', type: 'Office' },
            ],
            emails: [{ address: 'anita@example.com', type: 'Personal' }],
            personalAddress: {
              hNo: 'Plot 18',
              location: { lookup_value: 'MDC Sector 5' },
              city: { lookup_value: 'Panchkula' },
              state: { lookup_value: 'Haryana' },
            },
          },
        ],
        associates: [
          {
            relationship: 'Partner',
            contact: {
              _id: 'assoc-inv-1',
              name: 'Deepak',
              surname: 'Malhotra',
              fatherName: 'Suresh Malhotra',
              phones: [{ number: '9888001122', type: 'Personal' }],
              emails: [{ address: 'deepak@example.com', type: 'Personal' }],
            },
          },
        ],
        ownerHistory: [
          {
            contactId: 'prev-inv-1',
            contactName: 'Vikram Mehta',
            contactMobile: '9911223344',
            type: 'Removed',
            date: '2026-12-01T09:15:00.000Z',
            source: 'Family transfer',
            role: 'Property Owner',
          },
          {
            contactId: 'owner-inv-1',
            contactName: 'Anita Bansal',
            contactMobile: '9876500001',
            type: 'Added',
            date: '2026-12-01T09:15:00.000Z',
            source: 'Family transfer',
            role: 'Property Owner',
          },
        ],
      },
    });

    const { getAllByText, getByText } = render(<InventoryDetailScreen />);
    await waitFor(() => expect(getByText('Inventory Details')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getAllByText('Owner')[0]);
    await waitFor(() => {
      expect(getByText('Anita Bansal')).toBeTruthy();
      expect(getByText("Father's Name: Harish Bansal")).toBeTruthy();
      expect(getByText('9876500001')).toBeTruthy();
      expect(getByText('9876500002')).toBeTruthy();
      expect(getAllByText('anita@example.com').length).toBeGreaterThanOrEqual(1);
      expect(getByText('Plot 18, MDC Sector 5, Panchkula, Haryana')).toBeTruthy();
      expect(getByText('Associates (1)')).toBeTruthy();
      expect(getByText('Deepak Malhotra')).toBeTruthy();
      expect(getByText('Partner')).toBeTruthy();
      expect(getByText('ASSOCIATE · PARTNER')).toBeTruthy();
      expect(getByText('9888001122')).toBeTruthy();
    });

    fireEvent.press(getAllByText('History')[0]);
    await waitFor(() => {
      expect(getByText('Vikram Mehta')).toBeTruthy();
      expect(getByText('Source: Family transfer')).toBeTruthy();
      expect(getByText('PREVIOUS OWNER')).toBeTruthy();
      // Anita Bansal (present owner) appears once in Owner tab (and Hero), NOT in History tab
      expect(getAllByText('Anita Bansal')).toHaveLength(1);
    });
  });

  it('renders Web CRM Unit Specifications, Dimensions & Scale, Built-up Details, and all Location Intelligence fields', async () => {
    (api.get as jest.Mock).mockResolvedValue({
      data: {
        _id: 'inv-specs-1',
        unitNumber: '198',
        projectName: 'Sector 32 (Flower City)',
        block: 'A Block',
        status: 'Active',
        category: { lookup_value: 'Residential' },
        subCategory: { lookup_value: 'Plot' },
        unitType: { lookup_value: 'Corner' },
        direction: { lookup_value: 'North East' },
        facing: { lookup_value: 'Park Facing' },
        roadWidth: { lookup_value: '40 Ft' },
        ownership: 'Freehold',
        sizeLabel: '10 Marla (250 Sq Yd)',
        width: 30,
        length: 75,
        widthMetric: 'Feet',
        lengthMetric: 'Feet',
        builtupType: { lookup_value: 'Double Storey' },
        possessionStatus: { lookup_value: 'Ready to Move' },
        ageOfConstruction: '2 Years',
        furnishType: { lookup_value: 'Semi Furnished' },
        furnishedItems: 'AC, Wardrobes',
        builtupDetails: [
          { floor: 'Ground Floor', cluster: 'Drawing Room', width: 20, length: 30, totalArea: 600 },
        ],
        address: {
          country: { lookup_value: 'India' },
          state: { lookup_value: 'Haryana' },
          city: { lookup_value: 'Kurukshetra' },
          location: { lookup_value: 'Sector 32' },
          tehsil: { lookup_value: 'Thanesar' },
          postOffice: { lookup_value: 'Pipli' },
          pincode: { lookup_value: '136118' },
          hNo: 'Plot 198',
          street: 'Sector 32 Road',
          area: { lookup_value: 'Flower City Ext' },
          lat: 29.9695,
          lng: 76.8783,
        },
      },
    });

    const { getAllByText, getByLabelText, getByText, queryByText } = render(<InventoryDetailScreen />);
    await waitFor(() => expect(getByText('Inventory Details')).toBeTruthy(), { timeout: 4000 });
    expect(queryByText('Copy')).toBeNull();
    expect(getByText('Share')).toBeTruthy();

    fireEvent.press(getAllByText('Details')[0]);
    await waitFor(() => {
      expect(queryByText('DEMAND')).toBeNull();
      expect(queryByText('Pricing & Commercials')).toBeNull();
      expect(queryByText('SIZE')).toBeNull();
      expect(queryByText('Intent')).toBeNull();
      expect(getByText('Unit Specifications')).toBeTruthy();
      expect(getByText('Dimensions & Scale')).toBeTruthy();
      expect(getByText('30 Ft.')).toBeTruthy();
      expect(getByText('75 Ft.')).toBeTruthy();
      expect(getAllByText('Freehold').length).toBeGreaterThanOrEqual(1);
      expect(getByText('Built-up Details')).toBeTruthy();
      expect(getByText('Double Storey')).toBeTruthy();
      expect(getByText('Ground Floor')).toBeTruthy();
      expect(getByText('AC')).toBeTruthy();
    });

    fireEvent.press(getByLabelText('Quick add action'));
    expect(getByText('Inventory Quick Actions')).toBeTruthy();
    expect(getByText('Feedback')).toBeTruthy();
    fireEvent.press(getByLabelText('Close Inventory Quick Actions'));

    fireEvent.press(getAllByText('Authority')[0]);
    await waitFor(() => {
      expect(getByText('Authority Verification')).toBeTruthy();
      expect(getByText('HSVP')).toBeTruthy();
      expect(getByText('GMADA')).toBeTruthy();
      expect(getByText('CHD')).toBeTruthy();
    });

    fireEvent.press(getAllByText('Location')[0]);
    await waitFor(() => {
      expect(getByText('Location Intelligence')).toBeTruthy();
      expect(getByText('Haryana')).toBeTruthy();
      expect(getByText('Thanesar')).toBeTruthy();
      expect(getByText('Pipli')).toBeTruthy();
      expect(getByText('136118')).toBeTruthy();
      expect(getByText('Plot 198')).toBeTruthy();
      expect(getByText('Sector 32 Road')).toBeTruthy();
      expect(getByText('Flower City Ext')).toBeTruthy();
      expect(getByText('GEOSPATIAL VERIFIED')).toBeTruthy();
    });
  });
});
