import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import {
  clearOfflineQueue,
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueue,
  MAX_OFFLINE_QUEUE_SIZE,
  minimizeOfflinePayload,
  OFFLINE_QUEUE_RETENTION_MS,
  OFFLINE_QUEUE_STORAGE_KEY,
  SECURE_MUTATION_KEY_PREFIX,
  SECURE_QUEUE_INDEX_KEY,
} from '../offlineQueue.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    request: jest.fn(),
  },
}));

describe('Offline Mutation Queue (M5 / M16-R1 Hardened)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await clearOfflineQueue();
  });

  it('minimizes sensitive PII/signed URLs before persistence', () => {
    const minimized = minimizeOfflinePayload({
      type: 'Call',
      subject: 'Call with Rajesh',
      entityType: 'Lead',
      entityId: 'lead-1',
      status: 'Completed',
      participants: [{ name: 'Rajesh', mobile: '9876543210', email: 'r@example.com' }],
      relatedTo: [{ id: 'lead-1', model: 'Lead', mobile: '9876543210', name: 'Rajesh' }],
      details: {
        meetingOutcomeStatus: 'Answered',
        callDirection: 'Outgoing Call',
        clientFeedback: 'Interested in Sector 17 plot',
        audioUrl: 'https://s3.amazonaws.com/bucket/clip.m4a?X-Amz-Signature=secret',
      },
      extraSecretToken: 'should-not-persist',
    });

    expect(minimized.participants).toBeUndefined();
    expect((minimized as any).extraSecretToken).toBeUndefined();
    expect(minimized.relatedTo).toEqual([{ id: 'lead-1', model: 'Lead' }]);
    expect(minimized.details.audioUrl).toBeUndefined();
    expect(minimized.details.clientFeedback).toBe('Interested in Sector 17 plot');
  });

  it('enqueues into protected SecureStore, deduplicates keys, and rejects binary uploads', async () => {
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
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      `${SECURE_MUTATION_KEY_PREFIX}${first.id}`,
      expect.any(String)
    );
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      SECURE_QUEUE_INDEX_KEY,
      JSON.stringify([first.id])
    );
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('seamlessly migrates legacy AsyncStorage mutations into protected storage without data loss', async () => {
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'legacy_mut_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Legacy pending outcome', participants: [{ mobile: '9876543210' }] },
          idempotencyKey: 'legacy-idem-1',
          createdAt: new Date().toISOString(),
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(1);
    expect(migrated[0].idempotencyKey).toBe('legacy-idem-1');
    expect(migrated[0].payload.participants).toBeUndefined();
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
    expect(await SecureStore.getItemAsync(SECURE_QUEUE_INDEX_KEY)).toContain('legacy_mut_1');
  });

  it('prunes expired items beyond 7-day retention and enforces queue capacity limit', async () => {
    const expiredDate = new Date(Date.now() - OFFLINE_QUEUE_RETENTION_MS - 60000).toISOString();
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'stale_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Expired' },
          idempotencyKey: 'stale-k',
          createdAt: expiredDate,
          attempts: 1,
          status: 'pending',
        },
      ])
    );

    expect(await getOfflineQueue()).toHaveLength(0);

    for (let i = 0; i < MAX_OFFLINE_QUEUE_SIZE; i += 1) {
      await enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: `Item ${i}` },
        idempotencyKey: `cap-k-${i}`,
      });
    }

    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Overflow item' },
        idempotencyKey: 'cap-overflow',
      })
    ).rejects.toThrow(/Offline queue limit/);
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
