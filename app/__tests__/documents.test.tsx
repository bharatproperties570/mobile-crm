import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import DocumentsScreen from '../documents';
import api from '@/services/api';
import * as docService from '@/services/documents.service';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ dealId: 'deal-500' }),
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

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock('@/services/documents.service', () => ({
  listDocuments: jest.fn(),
  getDownloadUrl: jest.fn(),
}));

describe('DocumentsScreen Phase 11 Lifecycle UX Closure (M16-R2.22)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    (api.get as jest.Mock).mockResolvedValue({
      data: { data: { _id: 'deal-500', dealId: 'DEAL-500', documents: [] } },
    });
    (docService.getDownloadUrl as jest.Mock).mockResolvedValue({
      data: { url: 'https://signed.example.com/deal-active.pdf' },
      error: null,
    });
    (docService.listDocuments as jest.Mock).mockResolvedValue({
      data: [
        {
          documentId: 'doc-active-1',
          entityType: 'Deal',
          entityId: 'deal-500',
          state: 'ACTIVE',
          metadata: { name: 'Signed Agreement' },
          currentVersion: 'v1',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          createdAt: '2026-03-01T00:00:00.000Z',
        },
        {
          documentId: 'doc-scan-1',
          entityType: 'Deal',
          entityId: 'deal-500',
          state: 'MALWARE_POLICY',
          metadata: { name: 'Pending Receipt' },
          currentVersion: 'v1',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          createdAt: '2026-03-01T00:01:00.000Z',
        },
        {
          documentId: 'doc-pending-1',
          entityType: 'Deal',
          entityId: 'deal-500',
          state: 'PENDING',
          metadata: { name: 'Draft Upload' },
          currentVersion: 'v1',
          mimeType: null,
          sizeBytes: null,
          createdAt: '2026-03-01T00:02:00.000Z',
        },
        {
          documentId: 'doc-quar-1',
          entityType: 'Deal',
          entityId: 'deal-500',
          state: 'QUARANTINED',
          metadata: { name: 'Infected Scan' },
          currentVersion: 'v1',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          createdAt: '2026-03-01T00:03:00.000Z',
        },
        {
          documentId: 'doc-del-1',
          entityType: 'Deal',
          entityId: 'deal-500',
          state: 'DELETED',
          metadata: { name: 'Archived File' },
          currentVersion: 'v1',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          createdAt: '2026-03-01T00:04:00.000Z',
        },
      ],
      error: null,
    });
  });

  it('shows distinct status labels and blocks getDownloadUrl for non-ACTIVE states while allowing ACTIVE preview', async () => {
    const { getByText } = render(<DocumentsScreen />);

    await waitFor(() => {
      expect(getByText('Signed Agreement')).toBeTruthy();
      expect(getByText('Scan Pending')).toBeTruthy();
      expect(getByText('Incomplete')).toBeTruthy();
      expect(getByText('Quarantined')).toBeTruthy();
      expect(getByText('Unavailable')).toBeTruthy();
    }, { timeout: 4000 });

    fireEvent.press(getByText('Pending Receipt'));
    fireEvent.press(getByText('Draft Upload'));
    fireEvent.press(getByText('Infected Scan'));
    fireEvent.press(getByText('Archived File'));
    expect(docService.getDownloadUrl).not.toHaveBeenCalled();

    fireEvent.press(getByText('Signed Agreement'));
    await waitFor(() => {
      expect(docService.getDownloadUrl).toHaveBeenCalledTimes(1);
      expect(docService.getDownloadUrl).toHaveBeenCalledWith('doc-active-1', 'v1');
      expect(Linking.openURL).toHaveBeenCalledWith('https://signed.example.com/deal-active.pdf');
    });
  });
});
