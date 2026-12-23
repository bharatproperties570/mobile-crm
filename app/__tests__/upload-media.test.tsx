import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import UploadMediaScreen, {
  isVideoMediaAsset,
  VIDEO_UPLOAD_UNAVAILABLE_MESSAGE,
} from '../upload-media';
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

describe('UploadMediaScreen Phase 11 Upload Reliability & Video UX Alignment (M16-R2.7 / M16-R2.21)', () => {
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

  it('configures DocumentPicker for images only and excludes video/* selection', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: [] });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          type: ['image/*'],
          multiple: true,
          copyToCacheDirectory: true,
        })
      );
    });
    const pickerCall = (DocumentPicker.getDocumentAsync as jest.Mock).mock.calls[0][0];
    expect(pickerCall.type).not.toContain('video/*');
  });

  it('classifies video MIME, disguised extensions, web file types, data URIs, and missing-MIME video extensions safely', () => {
    expect(isVideoMediaAsset({ uri: 'file:///photo.jpg', name: 'photo.jpg', mimeType: 'image/jpeg' })).toBe(false);
    expect(isVideoMediaAsset({ uri: 'file:///floorplan.png', name: 'floorplan.png', mimeType: 'image/png' })).toBe(false);

    expect(isVideoMediaAsset({ uri: 'file:///tour.mp4', name: 'tour.mp4', mimeType: 'video/mp4' })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'file:///disguised.jpg', name: 'disguised.jpg', mimeType: 'video/mp4' })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'file:///clip.mov', name: 'clip.mov', mimeType: 'application/octet-stream' })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'content://media/video/12.webm' })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'file:///unknown', name: 'unknown', type: 'video' })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'file:///blob', file: { name: 'clip', type: 'video/quicktime' } })).toBe(true);
    expect(isVideoMediaAsset({ uri: 'data:video/mp4;base64,AAAA', name: 'inline' })).toBe(true);
  });

  it('rejects video MIME selection cleanly without calling createDocument or uploadContent', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///disguised.jpg', name: 'disguised.jpg', mimeType: 'video/mp4' }],
    });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith('Video Not Supported', VIDEO_UPLOAD_UNAVAILABLE_MESSAGE);
    });
    expect(createDocument).not.toHaveBeenCalled();
    expect(uploadContent).not.toHaveBeenCalled();
    expect(deleteDocument).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('rejects video file extension when MIME metadata is missing or generic', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///site-tour.mov', name: 'site-tour.mov', mimeType: 'application/octet-stream' }],
    });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith('Video Not Supported', VIDEO_UPLOAD_UNAVAILABLE_MESSAGE);
    });
    expect(createDocument).not.toHaveBeenCalled();
    expect(uploadContent).not.toHaveBeenCalled();
  });

  it('in mixed image + video selection, uploads only valid images and never uploads or reports the video as uploaded', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///front.jpg', name: 'front.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///walkthrough.mp4', name: 'walkthrough.mp4', mimeType: 'video/mp4' },
      ],
    });
    (createDocument as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-img-only' } },
      error: null,
    });
    (uploadContent as jest.Mock).mockResolvedValueOnce({
      data: { document: { documentId: 'doc-img-only' } },
      error: null,
    });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

    fireEvent.press(getByText('Add Media'));

    await waitFor(() => {
      expect(createDocument).toHaveBeenCalledTimes(1);
      expect(uploadContent).toHaveBeenCalledTimes(1);
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('1 of 2 file(s) uploaded. 1 skipped.'),
        expect.any(Array)
      );
      expect(Alert.alert).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining(VIDEO_UPLOAD_UNAVAILABLE_MESSAGE),
        expect.any(Array)
      );
    });
    expect(Alert.alert).not.toHaveBeenCalledWith('Success', expect.anything(), expect.anything());
  });

  it('reports accurate success when all selected supported image files upload without mutating legacy arrays', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo1.jpg', name: 'photo1.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///photo2.png', name: 'photo2.png', mimeType: 'image/png' },
      ],
    });
    (createDocument as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img-1' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img-2' } }, error: null });
    (uploadContent as jest.Mock)
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img-1' } }, error: null })
      .mockResolvedValueOnce({ data: { document: { documentId: 'doc-img-2' } }, error: null });

    const { getByText } = render(<UploadMediaScreen />);
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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
        documentType: '64b000000000000000000001',
        type: 'Image',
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
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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

  it('tracks exact counts across 3 mixed image assets (1 success, 1 cleaned failure, 1 thrown cleanup) (M16-R2.8)', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///good.jpg', name: 'good.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///clean-fail.jpg', name: 'clean-fail.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///throw-fail.png', name: 'throw-fail.png', mimeType: 'image/png' },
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
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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

  it('reports accurate partial multi-image upload counts and surfaces failed orphan cleanup', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///good.jpg', name: 'good.jpg', mimeType: 'image/jpeg' },
        { uri: 'file:///fail.png', name: 'fail.png', mimeType: 'image/png' },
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
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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
    await waitFor(() => expect(getByText('Add Media')).toBeTruthy(), { timeout: 4000 });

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
