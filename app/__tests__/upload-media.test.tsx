import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import UploadMediaScreen from '../upload-media';
import { getInventoryById, updateInventory } from '@/services/inventory.service';
import { getHierarchicalDocs } from '@/services/lookups.service';
import { createDocument, uploadContent, deleteDocument } from '@/services/documents.service';

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack }),
  useLocalSearchParams: () => ({ id: 'inv-200' }),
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
      text: '#0F172A',
      primary: '#0F766E',
    },
  }),
}));

jest.mock('@/services/inventory.service', () => ({
  getInventoryById: jest.fn(),
  updateInventory: jest.fn(),
}));

jest.mock('@/services/lookups.service', () => ({
  getHierarchicalDocs: jest.fn(),
}));

jest.mock('@/services/documents.service', () => ({
  createDocument: jest.fn(),
  uploadContent: jest.fn(),
  deleteDocument: jest.fn(),
}));

describe('UploadMediaScreen Phase 11 Upload Reliability (M16-R2.7)', () => {
  const mediaHierarchy = {
    status: 'success',
    data: [
      {
        _id: '64a000000000000000000001',
        lookup_type: 'Document-Category',
        lookup_value: 'Media',
        subCategories: [
          { _id: '64b000000000000000000001', lookup_type: 'Document-Type', lookup_value: 'Image' },
          { _id: '64b000000000000000000002', lookup_type: 'Document-Type', lookup_value: 'Video' },
        ],
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (getInventoryById as jest.Mock).mockResolvedValue({
      data: { unitNumber: 'B-202', projectName: 'Heights', media: [] },
    });
    (getHierarchicalDocs as jest.Mock).mockResolvedValue(mediaHierarchy);
    (deleteDocument as jest.Mock).mockResolvedValue({ data: { deleted: true }, error: null });
  });

  it('reports accurate success when all selected image and video files upload without mutating legacy arrays', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.jpg', name: 'photo.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///tour.mp4', name: 'tour.mp4', mimeType: 'video/mp4' },
      ],
    });
    (createDocument as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-vid' } }, error: null });
    (uploadContent as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-vid' } }, error: null });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Success',
        '2 file(s) uploaded successfully',
        expect.any(Array)
      );
    });
    expect(createDocument).toHaveBeenNthCalledWith(1, expect.objectContaining({
      entityType: 'Inventory',
      entityId: 'inv-200',
      metadata: expect.objectContaining({
        documentCategory: '64a000000000000000000001',
        documentType: '64b000000000000000000001',
        type: 'Image',
      }),
    }));
    expect(createDocument).toHaveBeenNthCalledWith(2, expect.objectContaining({
      entityType: 'Inventory',
      entityId: 'inv-200',
      metadata: expect.objectContaining({
        documentCategory: '64a000000000000000000001',
        documentType: '64b000000000000000000002',
        type: 'Video',
      }),
    }));
    expect(updateInventory).not.toHaveBeenCalled();
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  it('does NOT report failed upload as successful and cleans up orphaned metadata', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///bad.jpg', name: 'bad.jpg', mimeType: 'image/jpeg' }],
    });
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-orphan-1' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: null,
      error: 'S3 write failed',
      backendMessage: 'S3 write failed',
    });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledTimes(1);
      expect(deleteDocument).toHaveBeenCalledWith('doc-orphan-1');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('1 of 1 file(s) failed to upload.')
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.not.stringContaining('require recovery')
      );
    });
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('does NOT double-count failedCount when deleteDocument throws after upload failure (M16-R2.8)', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///bad.jpg', name: 'bad.jpg', mimeType: 'image/jpeg' }],
    });
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-throw-cleanup-1' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: null,
      error: 'S3 write failed',
      backendMessage: 'S3 write failed',
    });
    (deleteDocument as jest.Mock).mockRejectedValueOnce(new Error('Network timeout during delete'));

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledTimes(1);
      expect(deleteDocument).toHaveBeenCalledWith('doc-throw-cleanup-1');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('1 of 1 file(s) failed to upload.')
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('doc-throw-cleanup-1')
      );
      expect(Alert.alert).not.toHaveBeenCalledWith(
        'Upload Failed',
        expect.stringContaining('2 of 1')
      );
    });
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('tracks exact counts across 3 mixed assets (1 success, 1 cleaned failure, 1 thrown cleanup) (M16-R2.8)', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///good.jpg', name: 'good.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///clean-fail.jpg', name: 'clean-fail.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///throw-fail.mp4', name: 'throw-fail.mp4', mimeType: 'video/mp4' },
      ],
    });
    (createDocument as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-good' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-clean-fail' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-throw-fail' } }, error: null });
    (uploadContent as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-good' } }, error: null })
      .mockResolvedValueOnce({ data: null, error: 'Write failed', backendMessage: 'Write failed' })
      .mockResolvedValueOnce({ data: null, error: 'Timeout', backendMessage: 'Timeout' });
    (deleteDocument as jest.Mock)
      .mockResolvedValueOnce({ data: { deleted: true }, error: null })
      .mockRejectedValueOnce(new Error('DELETE 500'));

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledTimes(2);
      expect(deleteDocument).toHaveBeenNthCalledWith(1, 'doc-clean-fail');
      expect(deleteDocument).toHaveBeenNthCalledWith(2, 'doc-throw-fail');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('1 of 3 file(s) uploaded. 2 failed.'),
        expect.any(Array)
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('1 incomplete record(s)'),
        expect.any(Array)
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('doc-throw-fail'),
        expect.any(Array)
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.not.stringContaining('doc-clean-fail'),
        expect.any(Array)
      );
    });
  });

  it('reports accurate partial multi-file upload counts and surfaces failed orphan cleanup', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///good.jpg', name: 'good.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///fail.mp4', name: 'fail.mp4', mimeType: 'video/mp4' },
      ],
    });
    (createDocument as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-ok' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-fail' } }, error: null });
    (uploadContent as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-ok' } }, error: null })
      .mockResolvedValueOnce({ data: null, error: 'Upload timed out', backendMessage: 'Upload timed out' });
    (deleteDocument as jest.Mock).mockResolvedValueOnce({ data: null, error: 'Delete failed' });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(deleteDocument).toHaveBeenCalledWith('doc-fail');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('1 of 2 file(s) uploaded. 1 failed.'),
        expect.any(Array)
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('doc-fail'),
        expect.any(Array)
      );
    });
  });

  it('blocks upload when Media category lookup is missing', async () => {
    (getHierarchicalDocs as jest.Mock).mockResolvedValue({ status: 'success', data: [] });
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///photo.jpg', name: 'photo.jpg', mimeType: 'image/jpeg' }],
    });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy());

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Error',
        'Media category configuration is missing from backend. Upload cannot proceed.'
      );
    });
    expect(createDocument).not.toHaveBeenCalled();
  });
});
