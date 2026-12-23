import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import AddDocumentScreen from '../add-document';
import { getHierarchicalDocs } from '@/services/lookups.service';
import { getProjects } from '@/services/projects.service';
import { getInventoryById } from '@/services/inventory.service';
import { createDocument, uploadContent, deleteDocument } from '@/services/documents.service';

const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({
    id: 'inv-300',
    type: 'Inventory',
    mode: 'upload',
  }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      text: '#0F172A',
      textLight: '#64748B',
      primary: '#0F766E',
    },
  }),
}));

jest.mock('@/services/lookups.service', () => ({
  getHierarchicalDocs: jest.fn(),
}));

jest.mock('@/services/projects.service', () => ({
  getProjects: jest.fn(),
  getProjectById: jest.fn(),
  updateProject: jest.fn(),
}));

jest.mock('@/services/contacts.service', () => ({
  getContactById: jest.fn(),
  updateContact: jest.fn(),
}));

jest.mock('@/services/leads.service', () => ({
  getLeadById: jest.fn(),
  updateLead: jest.fn(),
}));

jest.mock('@/services/deals.service', () => ({
  getDealById: jest.fn(),
}));

jest.mock('@/services/inventory.service', () => ({
  getInventory: jest.fn(),
  getInventoryById: jest.fn(),
  updateInventory: jest.fn(),
}));

jest.mock('@/services/documents.service', () => ({
  createDocument: jest.fn(),
  uploadContent: jest.fn(),
  deleteDocument: jest.fn(),
}));

describe('AddDocumentScreen Phase 11 Orphan Handling (M16-R2.8)', () => {
  const mediaHierarchy = {
    status: 'success',
    data: [
      {
        _id: '64a000000000000000000001',
        lookup_type: 'Document-Category',
        lookup_value: 'Media',
        subCategories: [
          { _id: '64b000000000000000000001', lookup_type: 'Document-Type', lookup_value: 'Image' },
        ],
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (createDocument as jest.Mock).mockReset();
    (uploadContent as jest.Mock).mockReset();
    (deleteDocument as jest.Mock).mockReset();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (getHierarchicalDocs as jest.Mock).mockResolvedValue(mediaHierarchy);
    (getProjects as jest.Mock).mockResolvedValue({ data: [] });
    (getInventoryById as jest.Mock).mockResolvedValue({
      data: {
        _id: 'inv-300',
        unitNumber: 'C-303',
        projectName: 'Crest',
        block: 'C',
        inventoryDocuments: [],
      },
    });
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///front.jpg', name: 'front.jpg', mimeType: 'image/jpeg' }],
    });
  });

  async function fillAndPressSave() {
    const utils = render(<AddDocumentScreen />);
    await waitFor(() => expect(utils.getByText('Add Document')).toBeTruthy(), { timeout: 4000 });

    fireEvent.changeText(utils.getByPlaceholderText('Enter Number'), 'DOC-101');
    fireEvent.press(utils.getByText('Choose File...'));
    await waitFor(() => expect(utils.getByText('front.jpg')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(utils.getByText('Save'));
    return utils;
  }

  it('completes metadata creation and byte upload without calling deleteDocument', async () => {
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-ok-1' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-ok-1' } },
      error: null,
    });

    await fillAndPressSave();

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Success',
        'Document uploaded successfully',
        expect.any(Array)
      );
    });
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  it('cleans up orphaned metadata when byte upload fails and shows accurate failure status', async () => {
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-orphan-clean' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: null,
      error: 'Storage unavailable',
      backendMessage: 'Storage unavailable',
    });
    (deleteDocument as jest.Mock).mockResolvedValueOnce({
      data: { documentId: 'doc-orphan-clean', state: 'DELETED' },
      error: null,
    });

    const { getByText, queryByText } = await fillAndPressSave();

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledTimes(1);
      expect(deleteDocument).toHaveBeenCalledWith('doc-orphan-clean');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('Temporary document metadata was cleaned up.')
      );
      expect(getByText(/Temporary document metadata was cleaned up\./)).toBeTruthy();
    });
    expect(queryByText(/Incomplete record ID\(s\)/)).toBeNull();
    expect(Alert.alert).not.toHaveBeenCalledWith('Success', expect.anything(), expect.anything());
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('exposes recoverable document ID in alert and UI banner when cleanup returns an error', async () => {
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-orphan-err' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: null,
      error: 'Upload failed',
      backendMessage: 'Upload failed',
    });
    (deleteDocument as jest.Mock).mockResolvedValueOnce({
      data: null,
      error: 'Delete permission denied',
      backendMessage: 'Delete permission denied',
    });

    const { getByText } = await fillAndPressSave();

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledWith('doc-orphan-err');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('doc-orphan-err')
      );
      expect(getByText('Incomplete record ID(s): doc-orphan-err')).toBeTruthy();
    });
    expect(Alert.alert).not.toHaveBeenCalledWith('Success', expect.anything(), expect.anything());
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('handles thrown cleanup exception without masking failure or losing recoverable document ID', async () => {
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-orphan-throw' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockRejectedValueOnce(new Error('Connection reset'));
    (deleteDocument as jest.Mock).mockRejectedValueOnce(new Error('DELETE network error'));

    const { getByText } = await fillAndPressSave();

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledTimes(1);
      expect(deleteDocument).toHaveBeenCalledWith('doc-orphan-throw');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('doc-orphan-throw')
      );
      expect(getByText('Incomplete record ID(s): doc-orphan-throw')).toBeTruthy();
      expect(getByText('Save')).toBeTruthy();
    });
    expect(Alert.alert).not.toHaveBeenCalledWith('Success', expect.anything(), expect.anything());
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('rejects video selection defensively when mode=upload receives a video asset', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///walkthrough.mp4', name: 'walkthrough.mp4', mimeType: 'video/mp4' }],
    });

    const { getByText, queryByText } = render(<AddDocumentScreen />);
    await waitFor(() => expect(getByText('Add Document')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByText('Choose File...'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Video Not Supported',
        'Video upload is currently unavailable. Please select an image.'
      );
    });
    expect(queryByText('walkthrough.mp4')).toBeNull();
    expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith(
      expect.objectContaining({ type: ['image/*'] })
    );
    expect(createDocument).not.toHaveBeenCalled();
    expect(uploadContent).not.toHaveBeenCalled();
  });
});
