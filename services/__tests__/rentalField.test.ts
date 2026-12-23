import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api';
import { clearOfflineQueue, getOfflineQueue } from '../offlineQueue.service';
import {
  completeInspection,
  failInspection,
  recordMoveOutInspection,
  saveMoveInHandover,
  updateVisitStop,
  uploadRentalEntityDocument,
  uploadRentalEvidencePhoto,
  uploadRentalInspectionDocument,
} from '../rentalField.service';
import * as documentsService from '../documents.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    request: jest.fn(),
  },
}));

describe('Rental Field Service & Unified Offline Queue Integration (M16-R2)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await clearOfflineQueue();
  });

  it('preserves explicit upfront idempotencyKey and routes offline failures to unified SecureStore queue', async () => {
    const netErr: any = new Error('Network Error');
    netErr.code = 'ERR_NETWORK';

    (api.post as jest.Mock).mockRejectedValue(netErr);
    (api.put as jest.Mock).mockRejectedValue(netErr);

    const insp = await completeInspection('insp-1', {
      idempotencyKey: 'fixed-insp-key',
      overallRating: 5,
    });
    expect(insp.queuedOffline).toBe(true);
    expect(insp.outboxItem?.idempotencyKey).toBe('fixed-insp-key');

    const fail = await failInspection('insp-2', {
      idempotencyKey: 'fixed-fail-key',
      failureReason: 'Owner unavailable',
    });
    expect(fail.queuedOffline).toBe(true);
    expect(fail.outboxItem?.idempotencyKey).toBe('fixed-fail-key');

    const visit = await updateVisitStop('batch-1', 'visit-1', {
      idempotencyKey: 'fixed-visit-key',
      status: 'Visited',
    });
    expect(visit.queuedOffline).toBe(true);
    expect(visit.outboxItem?.idempotencyKey).toBe('fixed-visit-key');

    const moveIn = await saveMoveInHandover({
      idempotencyKey: 'fixed-movein-key',
      tenancyId: 'ten-1',
    });
    expect(moveIn.queuedOffline).toBe(true);
    expect(moveIn.outboxItem?.idempotencyKey).toBe('fixed-movein-key');

    const moveOut = await recordMoveOutInspection('hand-1', {
      idempotencyKey: 'fixed-moveout-key',
      actualMoveOutDate: '2026-12-22T00:00:00.000Z',
    });
    expect(moveOut.queuedOffline).toBe(true);
    expect(moveOut.outboxItem?.idempotencyKey).toBe('fixed-moveout-key');

    expect(api.post).toHaveBeenCalledWith(
      '/rental/inspections/insp-1/complete',
      expect.objectContaining({ idempotencyKey: 'fixed-insp-key' }),
      { headers: { 'X-Idempotency-Key': 'fixed-insp-key' } }
    );

    const queue = await getOfflineQueue();
    expect(queue.map((q) => q.idempotencyKey)).toEqual([
      'fixed-insp-key',
      'fixed-fail-key',
      'fixed-visit-key',
      'fixed-movein-key',
      'fixed-moveout-key',
    ]);
  });

  it('rethrows server 409 conflicts without queueing offline duplicates', async () => {
    const conflictErr: any = new Error('Conflict');
    conflictErr.response = { status: 409, data: { message: 'Already completed' } };
    (api.post as jest.Mock).mockRejectedValueOnce(conflictErr);

    await expect(
      completeInspection('insp-9', { idempotencyKey: 'k-conflict', overallRating: 4 })
    ).rejects.toThrow('Conflict');
    expect(await getOfflineQueue()).toHaveLength(0);
  });

  it('rejects uploadRentalEvidencePhoto when backend omits a remote file URL', async () => {
    (api.post as jest.Mock).mockResolvedValueOnce({ data: {} });

    await expect(
      uploadRentalEvidencePhoto({ uri: 'file:///local/photo.jpg', fileName: 'photo.jpg' })
    ).rejects.toThrow(/without a remote URL/);
  });

  it('blocks unsupported MIME types, video, audio, and oversized files before calling /upload (M16-R2.31 WP4)', async () => {
    await expect(
      uploadRentalEvidencePhoto({
        uri: 'file:///local/clip.mp4',
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
      })
    ).rejects.toThrow(/Video uploads are currently unavailable/);

    await expect(
      uploadRentalEvidencePhoto({
        uri: 'file:///local/doc.pdf',
        fileName: 'doc.pdf',
        mimeType: 'application/pdf',
      })
    ).rejects.toThrow(/Only JPEG and PNG images/);

    await expect(
      uploadRentalEvidencePhoto({
        uri: 'file:///local/big.jpg',
        fileName: 'big.jpg',
        mimeType: 'image/jpeg',
        size: 30 * 1024 * 1024,
      })
    ).rejects.toThrow(/25 MB/);

    expect(api.post).not.toHaveBeenCalled();
  });

  it('migrates RentalInspection photos to Phase 11 API with scan-pending safety, retry dedupe, and orphan cleanup (M16-R2.34 WP1)', async () => {
    const validInspectionId = '64b000000000000000000123';
    const createSpy = jest.spyOn(documentsService, 'createDocument');
    const uploadSpy = jest.spyOn(documentsService, 'uploadContent');
    const deleteSpy = jest.spyOn(documentsService, 'deleteDocument');

    try {
      // 1. Invalid inspection ID fails closed before touching API
      await expect(
        uploadRentalInspectionDocument(
          { uri: 'file:///local/room.jpg', fileName: 'room.jpg', mimeType: 'image/jpeg' },
          'not-an-object-id'
        )
      ).rejects.toThrow(/Valid RentalInspection ID/);
      expect(createSpy).not.toHaveBeenCalled();

      // 2. Unsupported MIME / video fails closed before creating Document metadata
      await expect(
        uploadRentalInspectionDocument(
          { uri: 'file:///local/tour.mp4', fileName: 'tour.mp4', mimeType: 'video/mp4' },
          validInspectionId
        )
      ).rejects.toThrow(/Video uploads are currently unavailable/);
      expect(createSpy).not.toHaveBeenCalled();

      // 3. Successful upload returning MALWARE_POLICY is marked scan-pending, NOT clean
      createSpy.mockResolvedValueOnce({
        data: {
          document: { documentId: 'doc-ri-1', entityType: 'RentalInspection', entityId: validInspectionId, state: 'PENDING' } as any,
        },
        error: null,
      });
      uploadSpy.mockResolvedValueOnce({
        data: {
          document: { documentId: 'doc-ri-1', entityType: 'RentalInspection', entityId: validInspectionId, state: 'MALWARE_POLICY' } as any,
          version: { versionId: 'ver-1' } as any,
        },
        error: null,
      });

      const pendingRes = await uploadRentalInspectionDocument(
        { uri: 'file:///local/room.jpg', fileName: 'room.jpg', mimeType: 'image/jpeg', size: 1024 },
        validInspectionId,
        { entityName: 'Skyline Unit 101' }
      );
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ entityType: 'RentalInspection', entityId: validInspectionId })
      );
      expect(pendingRes).toMatchObject({
        documentId: 'doc-ri-1',
        state: 'MALWARE_POLICY',
        versionId: 'ver-1',
        isClean: false,
        isScanPending: true,
        reference: 'document:doc-ri-1',
      });

      // 4. Retry with existingDocumentId skips createDocument (no duplicate metadata) and reports ACTIVE as clean
      createSpy.mockClear();
      uploadSpy.mockResolvedValueOnce({
        data: {
          document: { documentId: 'doc-ri-1', entityType: 'RentalInspection', entityId: validInspectionId, state: 'ACTIVE' } as any,
          version: { versionId: 'ver-1' } as any,
        },
        error: null,
      });
      const retryRes = await uploadRentalInspectionDocument(
        { uri: 'file:///local/room.jpg', fileName: 'room.jpg', mimeType: 'image/jpeg' },
        validInspectionId,
        { existingDocumentId: 'doc-ri-1' }
      );
      expect(createSpy).not.toHaveBeenCalled();
      expect(retryRes).toMatchObject({
        documentId: 'doc-ri-1',
        state: 'ACTIVE',
        isClean: true,
        isScanPending: false,
      });

      // 5. Byte upload failure triggers creator-only orphan PENDING cleanup and preserves documentId on error
      createSpy.mockResolvedValueOnce({
        data: {
          document: { documentId: 'doc-ri-orphan', entityType: 'RentalInspection', entityId: validInspectionId, state: 'PENDING' } as any,
        },
        error: null,
      });
      uploadSpy.mockResolvedValueOnce({
        data: null,
        error: 'Network timeout',
      });
      deleteSpy.mockResolvedValueOnce({
        data: { deleted: true },
        error: null,
      });

      await expect(
        uploadRentalInspectionDocument(
          { uri: 'file:///local/fail.png', fileName: 'fail.png', mimeType: 'image/png' },
          validInspectionId
        )
      ).rejects.toMatchObject({
        documentId: 'doc-ri-orphan',
      });
      expect(deleteSpy).toHaveBeenCalledWith('doc-ri-orphan');
    } finally {
      createSpy.mockRestore();
      uploadSpy.mockRestore();
      deleteSpy.mockRestore();
    }
  });

  it('supports Phase 11 uploads for RentalHandover and RentalMandate via uploadRentalEntityDocument (M16-R2.35 WP1/WP2)', async () => {
    const validId = '64b000000000000000000456';
    const createSpy = jest.spyOn(documentsService, 'createDocument');
    const uploadSpy = jest.spyOn(documentsService, 'uploadContent');

    try {
      for (const entityType of ['RentalHandover', 'RentalMandate'] as const) {
        createSpy.mockResolvedValueOnce({
          data: { document: { documentId: `doc-${entityType}`, entityType, entityId: validId, state: 'PENDING' } as any },
          error: null,
        });
        uploadSpy.mockResolvedValueOnce({
          data: {
            document: { documentId: `doc-${entityType}`, entityType, entityId: validId, state: 'MALWARE_POLICY' } as any,
            version: { versionId: `ver-${entityType}` } as any,
          },
          error: null,
        });

        const res = await uploadRentalEntityDocument(
          entityType,
          { uri: 'file:///local/proof.jpg', fileName: 'proof.jpg', mimeType: 'image/jpeg', size: 2048 },
          validId
        );
        expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ entityType, entityId: validId }));
        expect(res).toMatchObject({
          documentId: `doc-${entityType}`,
          isClean: false,
          isScanPending: true,
          reference: `document:doc-${entityType}`,
        });
      }
    } finally {
      createSpy.mockRestore();
      uploadSpy.mockRestore();
    }
  });
});
