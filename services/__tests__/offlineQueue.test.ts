import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api';
import {
  clearOfflineQueue,
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueue,
} from '../offlineQueue.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    request: jest.fn(),
  },
}));

describe('Offline Mutation Queue (M5)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await clearOfflineQueue();
  });

  it('enqueues idempotent CRM mutations and rejects binary uploads', async () => {
    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/upload',
        payload: {},
      })
    ).rejects.toThrow(/Binary uploads cannot be queued/);

    const first = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Follow up call' },
      idempotencyKey: 'idem-1',
    });
    const dup = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Follow up call' },
      idempotencyKey: 'idem-1',
    });

    expect(dup.id).toBe(first.id);
    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(1);
  });

  it('replays with X-Idempotency-Key and preserves server truth on 409 conflicts and 403 failures', async () => {
    await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Synced item' },
      idempotencyKey: 'k-ok',
    });
    await enqueueOfflineMutation({
      method: 'PUT',
      url: '/activities/act-409',
      payload: { status: 'Completed' },
      idempotencyKey: 'k-409',
    });
    await enqueueOfflineMutation({
      method: 'PUT',
      url: '/activities/act-403',
      payload: { status: 'Completed' },
      idempotencyKey: 'k-403',
    });

    (api.request as jest.Mock).mockImplementation(async (cfg: any) => {
      if (cfg.url === '/activities') return { data: { success: true } };
      if (cfg.url === '/activities/act-409') {
        const err: any = new Error('Conflict');
        err.response = { status: 409, data: { message: 'Version mismatch' } };
        throw err;
      }
      const err: any = new Error('Forbidden');
      err.response = { status: 403, data: { message: 'Not authorized' } };
      throw err;
    });

    const summary = await flushOfflineQueue();
    expect(summary).toEqual({
      synced: 1,
      conflicts: 1,
      failed: 1,
      remaining: 2,
      abortedForAuth: false,
    });

    expect(api.request).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { 'X-Idempotency-Key': 'k-ok' },
      })
    );

    const remaining = await getOfflineQueue();
    expect(remaining.find((r) => r.idempotencyKey === 'k-409')?.status).toBe('conflict');
    expect(remaining.find((r) => r.idempotencyKey === 'k-403')?.status).toBe('failed');
  });

  it('halts flush cleanly on 401 without exhausting retry budget', async () => {
    await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Needs fresh token' },
      idempotencyKey: 'k-401',
    });

    (api.request as jest.Mock).mockRejectedValueOnce({
      response: { status: 401, data: { message: 'Unauthorized' } },
    });

    const summary = await flushOfflineQueue();
    expect(summary.abortedForAuth).toBe(true);
    const queue = await getOfflineQueue();
    expect(queue[0].status).toBe('pending');
    expect(queue[0].attempts).toBe(0);
  });
});
