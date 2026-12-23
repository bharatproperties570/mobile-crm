import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api';
import { clearOfflineQueue, getOfflineQueue } from '../offlineQueue.service';
import {
  completeInspection,
  failInspection,
  recordMoveOutInspection,
  saveMoveInHandover,
  updateVisitStop,
  uploadRentalEvidencePhoto,
} from '../rentalField.service';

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
});
