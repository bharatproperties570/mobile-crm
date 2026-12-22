import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import {
  clearConflictOfflineMutations,
  clearOfflineQueue,
  enqueueOfflineMutation,
  flushOfflineQueue,
  getLastOfflineMigrationStatus,
  getOfflineQueue,
  LEGACY_RENTAL_OUTBOX_STORAGE_KEY,
  MAX_OFFLINE_QUEUE_SIZE,
  minimizeOfflinePayload,
  normalizeTimestampSafe,
  OFFLINE_QUEUE_RETENTION_MS,
  OFFLINE_QUEUE_STORAGE_KEY,
  removeQueuedMutation,
  SECURE_ITEM_SOFT_LIMIT_BYTES,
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

  it('preserves records older than 7 days across legacy migration, SecureStore reads, and enforces queue capacity without silent pruning', async () => {
    const tenDaysAgoIso = new Date(Date.now() - OFFLINE_QUEUE_RETENTION_MS - 3 * 24 * 60 * 60 * 1000).toISOString();
    const twelveDaysAgoIso = new Date(Date.now() - OFFLINE_QUEUE_RETENTION_MS - 5 * 24 * 60 * 60 * 1000).toISOString();

    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'old_pending_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Old pending' },
          idempotencyKey: 'old-pending-key',
          createdAt: twelveDaysAgoIso,
          attempts: 1,
          status: 'pending',
        },
        {
          id: 'old_failed_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Old failed' },
          idempotencyKey: 'old-failed-key',
          createdAt: tenDaysAgoIso,
          attempts: 5,
          status: 'failed',
        },
        {
          id: 'old_conflict_1',
          method: 'PUT',
          url: '/activities/1',
          payload: { status: 'Completed' },
          idempotencyKey: 'old-conflict-key',
          createdAt: tenDaysAgoIso,
          attempts: 1,
          status: 'conflict',
        },
        {
          id: 'old_syncing_1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Old syncing' },
          idempotencyKey: 'old-syncing-key',
          createdAt: twelveDaysAgoIso,
          attempts: 0,
          status: 'syncing',
        },
      ])
    );

    await AsyncStorage.setItem(
      LEGACY_RENTAL_OUTBOX_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'old_rental_1',
          actionType: 'COMPLETE_INSPECTION',
          endpoint: '/rental/inspections/old-1/complete',
          method: 'POST',
          payload: { idempotencyKey: 'old-rental-key', overallRating: 4 },
          idempotencyKey: 'old-rental-key',
          createdAt: twelveDaysAgoIso,
          attempts: 0,
          status: 'pending',
        },
        // Duplicate idempotencyKey across sources must not create duplicate entries
        {
          id: 'old_dup_pending',
          actionType: 'COMPLETE_INSPECTION',
          endpoint: '/rental/inspections/dup/complete',
          method: 'POST',
          payload: { idempotencyKey: 'old-pending-key' },
          idempotencyKey: 'old-pending-key',
          createdAt: tenDaysAgoIso,
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(5);
    expect(migrated.map((q) => q.idempotencyKey)).toEqual([
      'old-pending-key',
      'old-syncing-key',
      'old-rental-key',
      'old-failed-key',
      'old-conflict-key',
    ]);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBeNull();

    // Simulated restart/read keeps old SecureStore records visible
    const afterRestart = await getOfflineQueue();
    expect(afterRestart).toHaveLength(5);

    // Enqueue 20 more items to reach MAX_OFFLINE_QUEUE_SIZE (25); existing old items preserved and 26th rejected
    for (let i = 0; i < MAX_OFFLINE_QUEUE_SIZE - 5; i += 1) {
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

    const fullQueue = await getOfflineQueue();
    expect(fullQueue).toHaveLength(MAX_OFFLINE_QUEUE_SIZE);
    expect(fullQueue.some((q) => q.idempotencyKey === 'old-pending-key')).toBe(true);
    expect(fullQueue.some((q) => q.idempotencyKey === 'old-failed-key')).toBe(true);
    expect(fullQueue.some((q) => q.idempotencyKey === 'old-conflict-key')).toBe(true);
    expect(fullQueue.some((q) => q.idempotencyKey === 'old-syncing-key')).toBe(true);
  });

  it('normalizes invalid or missing timestamps safely without deleting queued mutations and avoids cross-source duplicates', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Existing SecureStore record' },
      idempotencyKey: 'shared-idem-key',
    });

    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'bad_ts_invalid',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Invalid string ts' },
          idempotencyKey: 'bad-ts-key-1',
          createdAt: 'not-a-valid-date',
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'bad_ts_missing',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Missing ts' },
          idempotencyKey: 'bad-ts-key-2',
          attempts: 0,
          status: 'failed',
        },
        {
          id: 'dup_across_sources',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Duplicate should be deduped' },
          idempotencyKey: existing.idempotencyKey,
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(3);
    const inv = queue.find((q) => q.idempotencyKey === 'bad-ts-key-1')!;
    const mis = queue.find((q) => q.idempotencyKey === 'bad-ts-key-2')!;
    expect(Number.isFinite(Date.parse(inv.createdAt))).toBe(true);
    expect(Number.isFinite(Date.parse(mis.createdAt))).toBe(true);
    expect(queue.filter((q) => q.idempotencyKey === existing.idempotencyKey)).toHaveLength(1);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('preserves old legacy records when migration fails on SecureStore persistence error', async () => {
    const expiredDate = new Date(Date.now() - OFFLINE_QUEUE_RETENTION_MS - 86400000).toISOString();
    const oldLegacy = JSON.stringify([
      {
        id: 'old_mig_fail_1',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Old pending outcome' },
        idempotencyKey: 'old-mig-fail-key',
        createdAt: expiredDate,
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, oldLegacy);

    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error('SecureStore unavailable'));
    await expect(getOfflineQueue()).rejects.toThrow(/Offline queue migration failed/);
    expect(getLastOfflineMigrationStatus().status).toBe('blocked');
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(oldLegacy);

    // Recovers without losing old record
    const recovered = await getOfflineQueue();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].idempotencyKey).toBe('old-mig-fail-key');
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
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

  it('migrates legacy @rental_field_offline_outbox_v1 items into SecureStore without data loss and clears conflicts', async () => {
    await AsyncStorage.setItem(
      LEGACY_RENTAL_OUTBOX_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'rf_old_1',
          actionType: 'COMPLETE_INSPECTION',
          endpoint: '/rental/inspections/insp-1/complete',
          method: 'POST',
          idempotencyKey: 'rf-idem-1',
          entityLabel: 'Unit 402 Inspection',
          capturedAt: new Date().toISOString(),
          status: 'pending',
          retryCount: 0,
          payload: {
            idempotencyKey: 'rf-idem-1',
            overallRating: 5,
            structural: { walls: 'OK' },
            participants: [{ mobile: '9999999999' }],
          },
        },
        {
          id: 'rf_conflict_1',
          actionType: 'MOVE_IN_HANDOVER',
          endpoint: '/rental/handovers/move-in',
          method: 'POST',
          idempotencyKey: 'rf-idem-conflict',
          entityLabel: 'Move-In Conflict',
          capturedAt: new Date().toISOString(),
          status: 'conflict',
          retryCount: 1,
          payload: {
            tenancyId: 'ten-1',
            idempotencyKey: 'rf-idem-conflict',
            meterReadings: { electricityReadingKwh: 120 },
          },
        },
      ])
    );

    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(2);
    expect(queue[0].url).toBe('/rental/inspections/insp-1/complete');
    expect(queue[0].payload.structural).toEqual({ walls: 'OK' });
    expect((queue[0].payload as any).participants).toBeUndefined();
    expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBeNull();

    await clearConflictOfflineMutations();
    const afterClear = await getOfflineQueue();
    expect(afterClear).toHaveLength(1);
    expect(afterClear[0].idempotencyKey).toBe('rf-idem-1');
  });

  it('preserves rental handover/inspection fields while stripping signed URLs and secrets', () => {
    const cleaned = minimizeOfflinePayload(
      {
        idempotencyKey: 'movein-1',
        tenancyId: 'ten-100',
        meterReadings: { electricityReadingKwh: 240, ownerPhone: '9876500000' },
        photos: [
          { category: 'Kitchen', url: 'https://cdn.example.com/ok.jpg' },
          { category: 'Secret', url: 'https://s3.amazonaws.com/a.jpg?X-Amz-Signature=secret' },
        ],
      },
      '/rental/handovers/move-in'
    );

    expect(cleaned.idempotencyKey).toBe('movein-1');
    expect(cleaned.tenancyId).toBe('ten-100');
    expect(cleaned.meterReadings).toEqual({ electricityReadingKwh: 240 });
    expect(cleaned.photos).toEqual([{ category: 'Kitchen', url: 'https://cdn.example.com/ok.jpg' }]);
  });

  it('splits oversized mutations into bounded SecureStore chunks and NEVER writes plaintext AsyncStorage fallback', async () => {
    const rooms = Array.from({ length: 12 }, (_, idx) => ({
      roomName: `Bedroom-${idx + 1}`,
      wallsCondition: 'Minor repaint needed near window frame along south elevation',
      flooringNotes: 'Verified marble polish intact across corner skirting',
      fixturesStatus: 'All switches and sockets tested under load',
    }));

    const item = await enqueueOfflineMutation({
      method: 'POST',
      url: '/rental/handovers/move-in',
      idempotencyKey: 'oversized-handover-1',
      entityLabel: 'Big Move-In Handover',
      payload: {
        tenancyId: 'ten-big-1',
        roomChecklist: rooms,
      },
    });

    // Serialized payload exceeds single-item SecureStore limit, so it must be chunked cleanly
    expect(JSON.stringify(item).length).toBeGreaterThan(SECURE_ITEM_SOFT_LIMIT_BYTES);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
    expect(await SecureStore.getItemAsync(`${SECURE_MUTATION_KEY_PREFIX}${item.id}_c0`)).not.toBeNull();

    const loaded = await getOfflineQueue();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].idempotencyKey).toBe('oversized-handover-1');
    expect(loaded[0].payload.roomChecklist).toHaveLength(12);

    // Logout must delete manifest, chunks, index, and any legacy AsyncStorage keys
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, '[{"stale":1}]');
    await AsyncStorage.setItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY, '[{"stale":2}]');
    await clearOfflineQueue();
    expect(await SecureStore.getItemAsync(SECURE_QUEUE_INDEX_KEY)).toBeNull();
    expect(await SecureStore.getItemAsync(`${SECURE_MUTATION_KEY_PREFIX}${item.id}`)).toBeNull();
    expect(await SecureStore.getItemAsync(`${SECURE_MUTATION_KEY_PREFIX}${item.id}_c0`)).toBeNull();
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBeNull();
  });

  it('rejects mutations exceeding max chunked SecureStore capacity without falling back to AsyncStorage', async () => {
    const hugeRooms = Array.from({ length: 15 }, (_, idx) => ({
      f1: `R${idx}_` + 'A'.repeat(110),
      f2: `R${idx}_` + 'B'.repeat(110),
      f3: `R${idx}_` + 'C'.repeat(110),
      f4: `R${idx}_` + 'D'.repeat(110),
      f5: `R${idx}_` + 'E'.repeat(110),
      f6: `R${idx}_` + 'F'.repeat(110),
    }));
    const hugeFurniture = Array.from({ length: 20 }, (_, idx) => ({
      a1: `F${idx}_` + 'G'.repeat(90),
      a2: `F${idx}_` + 'H'.repeat(90),
      a3: `F${idx}_` + 'I'.repeat(90),
      a4: `F${idx}_` + 'J'.repeat(90),
      a5: `F${idx}_` + 'K'.repeat(90),
      a6: `F${idx}_` + 'L'.repeat(90),
    }));

    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/rental/handovers/move-in',
        idempotencyKey: 'too-big-to-store',
        payload: {
          tenancyId: 'ten-giant',
          roomChecklist: hugeRooms,
          furnitureApplianceInventory: hugeFurniture,
        },
      })
    ).rejects.toThrow(/Plaintext AsyncStorage fallback is disabled/);

    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('preserves legacy AsyncStorage source data and surfaces migration error when SecureStore persistence fails', async () => {
    const legacyPayload = JSON.stringify([
      {
        id: 'mig_fail_1',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Important call outcome' },
        idempotencyKey: 'mig-fail-key-1',
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, legacyPayload);

    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error('Keystore locked'));

    await expect(getOfflineQueue()).rejects.toThrow(/Offline queue migration failed/);
    expect(getLastOfflineMigrationStatus().status).toBe('blocked');
    // Source remains untouched in AsyncStorage for zero-loss recovery
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(legacyPayload);

    // Recovery read completes migration and deletes legacy source only after SecureStore commit
    const recovered = await getOfflineQueue();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].idempotencyKey).toBe('mig-fail-key-1');
    expect(getLastOfflineMigrationStatus().status).toBe('ok');
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('never silently discards pending records when migrating legacy queues exceeding 25 items', async () => {
    const nowIso = new Date().toISOString();
    const pending30 = Array.from({ length: 30 }, (_, idx) => ({
      id: `pending_leg_${idx}`,
      method: 'POST',
      url: '/activities',
      payload: { subject: `Pending outcome ${idx}` },
      idempotencyKey: `pending-leg-key-${idx}`,
      createdAt: nowIso,
      attempts: 0,
      status: 'pending',
    }));
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(pending30));

    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(30);
    expect(migrated[0].idempotencyKey).toBe('pending-leg-key-0');
    expect(migrated[29].idempotencyKey).toBe('pending-leg-key-29');
    expect(getLastOfflineMigrationStatus().capacityExceeded).toBe(true);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();

    // New enqueues remain blocked until migrated pending backlog drains below MAX_OFFLINE_QUEUE_SIZE
    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: 'New enqueue blocked' },
        idempotencyKey: 'blocked-new-key',
      })
    ).rejects.toThrow(/Offline queue limit/);

    (api.request as jest.Mock).mockResolvedValue({ data: { success: true } });
    const flushSummary = await flushOfflineQueue();
    expect(flushSummary).toEqual({
      synced: 30,
      conflicts: 0,
      failed: 0,
      remaining: 0,
      abortedForAuth: false,
    });
  });

  it('preserves all 20 pending and 10 failed records during migration without silent pruning', async () => {
    const nowIso = new Date().toISOString();
    const pending20 = Array.from({ length: 20 }, (_, idx) => ({
      id: `mix_p_${idx}`,
      method: 'POST',
      url: '/activities',
      payload: { subject: `Pending ${idx}` },
      idempotencyKey: `mix-p-${idx}`,
      createdAt: nowIso,
      attempts: 0,
      status: 'pending',
    }));
    const failed10 = Array.from({ length: 10 }, (_, idx) => ({
      id: `mix_f_${idx}`,
      method: 'POST',
      url: '/activities',
      payload: { subject: `Failed ${idx}` },
      idempotencyKey: `mix-f-${idx}`,
      createdAt: nowIso,
      attempts: 5,
      status: 'failed',
    }));

    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([...failed10, ...pending20])
    );

    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(30);
    expect(migrated.filter((m) => m.status === 'pending')).toHaveLength(20);
    expect(migrated.filter((m) => m.status === 'failed')).toHaveLength(10);
    expect(migrated.slice(0, 10).map((f) => f.idempotencyKey)).toEqual(
      failed10.map((f) => f.idempotencyKey)
    );
    expect(getLastOfflineMigrationStatus().capacityExceeded).toBe(true);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('preserves all 20 pending and 10 conflict records during migration without silent pruning', async () => {
    const nowIso = new Date().toISOString();
    const pending20 = Array.from({ length: 20 }, (_, idx) => ({
      id: `conf_p_${idx}`,
      method: 'POST',
      url: '/activities',
      payload: { subject: `Pending ${idx}` },
      idempotencyKey: `conf-p-${idx}`,
      createdAt: nowIso,
      attempts: 0,
      status: 'pending',
    }));
    const conflict10 = Array.from({ length: 10 }, (_, idx) => ({
      id: `conf_c_${idx}`,
      method: 'PUT',
      url: '/activities/act-1',
      payload: { status: 'Completed' },
      idempotencyKey: `conf-c-${idx}`,
      createdAt: nowIso,
      attempts: 1,
      status: 'conflict',
      lastError: 'Server conflict 409',
    }));

    await AsyncStorage.setItem(
      LEGACY_RENTAL_OUTBOX_STORAGE_KEY,
      JSON.stringify([...pending20, ...conflict10])
    );

    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(30);
    expect(migrated.filter((m) => m.status === 'pending')).toHaveLength(20);
    expect(migrated.filter((m) => m.status === 'conflict')).toHaveLength(10);
    expect(getLastOfflineMigrationStatus().capacityExceeded).toBe(true);
    expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBeNull();
  });

  it('blocks new enqueue on 25 mixed-status records without silently deleting failed or conflict records', async () => {
    const nowIso = new Date().toISOString();
    const mixed25 = [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `m25_p_${i}`,
        method: 'POST',
        url: '/activities',
        payload: { subject: `P ${i}` },
        idempotencyKey: `m25-p-${i}`,
        createdAt: nowIso,
        attempts: 0,
        status: 'pending',
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `m25_f_${i}`,
        method: 'POST',
        url: '/activities',
        payload: { subject: `F ${i}` },
        idempotencyKey: `m25-f-${i}`,
        createdAt: nowIso,
        attempts: 5,
        status: 'failed',
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `m25_c_${i}`,
        method: 'PUT',
        url: '/activities/1',
        payload: { status: 'Completed' },
        idempotencyKey: `m25-c-${i}`,
        createdAt: nowIso,
        attempts: 1,
        status: 'conflict',
      })),
    ];

    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(mixed25));
    expect(await getOfflineQueue()).toHaveLength(25);

    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/activities',
        payload: { subject: '26th item should reject' },
        idempotencyKey: 'm25-overflow',
      })
    ).rejects.toThrow(/Offline queue limit/);

    const after = await getOfflineQueue();
    expect(after).toHaveLength(25);
    expect(after.filter((q) => q.status === 'failed')).toHaveLength(8);
    expect(after.filter((q) => q.status === 'conflict')).toHaveLength(7);
    expect(after.filter((q) => q.status === 'pending')).toHaveLength(10);
  });

  it('preserves more than 25 pending and failed records in chronological order with idempotency keys intact', async () => {
    const nowIso = new Date().toISOString();
    const mixed32 = [
      ...Array.from({ length: 26 }, (_, i) => ({
        id: `pf_p_${i}`,
        method: 'POST',
        url: '/activities',
        payload: { subject: `Pending ${i}` },
        idempotencyKey: `pf-p-${i}`,
        createdAt: nowIso,
        attempts: 0,
        status: 'pending',
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `pf_f_${i}`,
        method: 'POST',
        url: '/activities',
        payload: { subject: `Failed ${i}` },
        idempotencyKey: `pf-f-${i}`,
        createdAt: nowIso,
        attempts: 5,
        status: 'failed',
      })),
    ];

    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(mixed32));
    const migrated = await getOfflineQueue();
    expect(migrated).toHaveLength(32);
    expect(migrated.map((q) => q.idempotencyKey)).toEqual(mixed32.map((q) => q.idempotencyKey));
  });

  it('retains failed/conflict records across flush and simulated restart, allowing only explicit user removal', async () => {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'surv_p',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Pending' },
          idempotencyKey: 'surv-p-key',
          createdAt: nowIso,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'surv_f',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Failed' },
          idempotencyKey: 'surv-f-key',
          createdAt: nowIso,
          attempts: 5,
          status: 'failed',
        },
        {
          id: 'surv_c',
          method: 'PUT',
          url: '/activities/1',
          payload: { status: 'Completed' },
          idempotencyKey: 'surv-c-key',
          createdAt: nowIso,
          attempts: 1,
          status: 'conflict',
        },
      ])
    );

    expect(await getOfflineQueue()).toHaveLength(3);

    // Flush syncs pending item only; failed & conflict remain intact
    (api.request as jest.Mock).mockResolvedValueOnce({ data: { success: true } });
    await flushOfflineQueue();

    // Simulated restart: verify records persist in SecureStore and survive subsequent reads
    const afterRestart = await getOfflineQueue();
    expect(afterRestart.map((q) => q.idempotencyKey)).toEqual(['surv-f-key', 'surv-c-key']);

    // Explicit user action removes conflicts without discarding failed
    await clearConflictOfflineMutations();
    const afterConflictClear = await getOfflineQueue();
    expect(afterConflictClear.map((q) => q.idempotencyKey)).toEqual(['surv-f-key']);

    // Explicit item removal works cleanly
    await removeQueuedMutation('surv_f');
    expect(await getOfflineQueue()).toEqual([]);
  });

  it('rejects cleanly when SecureStore write hangs and triggers strict timeout without losing legacy source', async () => {
    const legacyPayload = JSON.stringify([
      {
        id: 'timeout_w_1',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Hung write' },
        idempotencyKey: 'timeout-w-key-1',
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, legacyPayload);

    jest.useFakeTimers();
    (SecureStore.setItemAsync as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));

    try {
      const rejection = expect(getOfflineQueue()).rejects.toThrow(/timed out/i);
      await jest.advanceTimersByTimeAsync(5500);
      await rejection;

      expect(getLastOfflineMigrationStatus().status).toBe('blocked');
      expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(legacyPayload);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects cleanly when SecureStore read hangs and triggers timeout instead of returning an empty queue', async () => {
    jest.useFakeTimers();
    (SecureStore.getItemAsync as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));

    try {
      const rejection = expect(getOfflineQueue()).rejects.toThrow(/timed out/i);
      await jest.advanceTimersByTimeAsync(3500);
      await rejection;
    } finally {
      jest.useRealTimers();
    }
  });

  it('protects existing records and cleans partial chunks on partial chunk write failure', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Already stored item' },
      idempotencyKey: 'existing-safe-key',
    });

    const rooms = Array.from({ length: 12 }, (_, idx) => ({
      roomName: `Bedroom-${idx + 1}`,
      wallsCondition: 'Minor repaint needed near window frame along south elevation',
      flooringNotes: 'Verified marble polish intact across corner skirting',
      fixturesStatus: 'All switches and sockets tested under load',
    }));

    // Existing item stays skipped/unchanged, so next setItemAsync calls are: chunk0 (ok), chunk1 (fail)
    (SecureStore.setItemAsync as jest.Mock)
      .mockImplementationOnce(async () => {})
      .mockRejectedValueOnce(new Error('Chunk 1 write failure'));

    await expect(
      enqueueOfflineMutation({
        method: 'POST',
        url: '/rental/handovers/move-in',
        idempotencyKey: 'partial-chunk-fail-key',
        payload: { tenancyId: 'ten-partial', roomChecklist: rooms },
      })
    ).rejects.toThrow(/Chunk 1 write failure/);

    // Pre-existing record remains completely intact
    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].idempotencyKey).toBe(existing.idempotencyKey);
  });

  it('throws on missing chunk during readback instead of returning empty queue', async () => {
    const rooms = Array.from({ length: 12 }, (_, idx) => ({
      roomName: `Bedroom-${idx + 1}`,
      wallsCondition: 'Minor repaint needed near window frame along south elevation',
      flooringNotes: 'Verified marble polish intact across corner skirting',
      fixturesStatus: 'All switches and sockets tested under load',
    }));

    const item = await enqueueOfflineMutation({
      method: 'POST',
      url: '/rental/handovers/move-in',
      idempotencyKey: 'missing-chunk-key',
      payload: { tenancyId: 'ten-miss', roomChecklist: rooms },
    });

    await SecureStore.deleteItemAsync(`${SECURE_MUTATION_KEY_PREFIX}${item.id}_c1`);
    await expect(getOfflineQueue()).rejects.toThrow(/missing chunk 1/i);
  });

  it('throws on corrupted chunk manifest or checksum mismatch instead of returning empty queue', async () => {
    const item = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Manifest test' },
      idempotencyKey: 'manifest-corrupt-key',
    });

    await SecureStore.setItemAsync(
      `${SECURE_MUTATION_KEY_PREFIX}${item.id}`,
      JSON.stringify({ __chunked: true, chunks: -1, totalLength: 100, checksum: 'bad' })
    );
    await expect(getOfflineQueue()).rejects.toThrow(/invalid chunk manifest/i);

    // Mismatched checksum on reconstructed chunks
    await SecureStore.setItemAsync(`${SECURE_MUTATION_KEY_PREFIX}${item.id}_c0`, '{"corrupt":true}');
    await SecureStore.setItemAsync(
      `${SECURE_MUTATION_KEY_PREFIX}${item.id}`,
      JSON.stringify({ __chunked: true, chunks: 1, totalLength: 16, checksum: '00000000deadbeef' })
    );
    await expect(getOfflineQueue()).rejects.toThrow(/checksum\/length verification/i);
  });

  it('throws on SecureStore index read failure instead of converting failure to empty queue', async () => {
    await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Index fail test' },
      idempotencyKey: 'index-fail-key',
    });

    (SecureStore.getItemAsync as jest.Mock).mockRejectedValueOnce(new Error('Keychain locked on read'));
    await expect(getOfflineQueue()).rejects.toThrow(/Keychain locked on read/);
  });

  it('rejects migration and retains legacy source on per-item readback verification mismatch', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Pre-existing secure item' },
      idempotencyKey: 'pre-existing-key',
    });

    const legacyPayload = JSON.stringify([
      {
        id: 'readback_mismatch_1',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Legitimate payload' },
        idempotencyKey: 'mismatch-key-1',
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, legacyPayload);

    const origImpl = (SecureStore.getItemAsync as jest.Mock).getMockImplementation()!;
    let tamperOnce = false;
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => {
      const val = await origImpl(k);
      // Corrupt only post-write Phase 3 verification readback of the migrated item
      if (!tamperOnce && k === `${SECURE_MUTATION_KEY_PREFIX}readback_mismatch_1` && val !== null) {
        tamperOnce = true;
        return val.replace('Legitimate payload', 'Tampered payload!');
      }
      return val;
    });

    try {
      await expect(getOfflineQueue()).rejects.toThrow(/readback verification mismatch/i);
      expect(getLastOfflineMigrationStatus().status).toBe('blocked');
      expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(legacyPayload);
    } finally {
      (SecureStore.getItemAsync as jest.Mock).mockImplementation(origImpl);
    }

    // Recovery after temporary error migrates cleanly while keeping pre-existing record intact
    const recovered = await getOfflineQueue();
    expect(recovered.map((q) => q.idempotencyKey)).toEqual([
      existing.idempotencyKey,
      'mismatch-key-1',
    ]);
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it('aborts overwrite cleanly before modifying data if pre-write existing item snapshot read fails', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Snapshot guard item' },
      idempotencyKey: 'snap-fail-key',
    });

    (api.request as jest.Mock).mockRejectedValueOnce({ response: { status: 503, data: {} } });

    const origGet = (SecureStore.getItemAsync as jest.Mock).getMockImplementation()!;
    let getCalls = 0;
    (SecureStore.setItemAsync as jest.Mock).mockClear();

    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => {
      if (k === `${SECURE_MUTATION_KEY_PREFIX}${existing.id}`) {
        getCalls += 1;
        // Call 1 = readQueueWithSerializedUnsafe, Call 2 = captureKeySnapshotStrict in Phase 1.5
        if (getCalls === 2) {
          throw new Error('Snapshot read failure');
        }
      }
      return origGet(k);
    });

    try {
      await expect(flushOfflineQueue()).rejects.toThrow(/Snapshot read failure/);
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    } finally {
      (SecureStore.getItemAsync as jest.Mock).mockImplementation(origGet);
    }

    const intact = await getOfflineQueue();
    expect(intact).toHaveLength(1);
    expect(intact[0].attempts).toBe(0);
    expect(intact[0].idempotencyKey).toBe('snap-fail-key');
  });

  it('aborts overwrite before modifying data when existing chunk snapshot read fails', async () => {
    const rooms = Array.from({ length: 12 }, (_, idx) => ({
      roomName: `Room-${idx + 1}`,
      wallsCondition: 'Minor repaint needed near window frame along south elevation',
      flooringNotes: 'Verified marble polish intact across corner skirting',
      fixturesStatus: 'All switches and sockets tested under load',
    }));

    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/rental/handovers/move-in',
      idempotencyKey: 'chunk-snap-fail-key',
      payload: { tenancyId: 'ten-chunk-snap', roomChecklist: rooms },
    });

    (api.request as jest.Mock).mockRejectedValueOnce({ response: { status: 503, data: {} } });

    const origGet = (SecureStore.getItemAsync as jest.Mock).getMockImplementation()!;
    let chunk1Calls = 0;
    (SecureStore.setItemAsync as jest.Mock).mockClear();

    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => {
      if (k === `${SECURE_MUTATION_KEY_PREFIX}${existing.id}_c1`) {
        chunk1Calls += 1;
        // Call 1 = readQueueWithSerializedUnsafe, Call 2 = captureKeySnapshotStrict in Phase 1.5
        if (chunk1Calls === 2) {
          throw new Error('Chunk snapshot read failure');
        }
      }
      return origGet(k);
    });

    try {
      await expect(flushOfflineQueue()).rejects.toThrow(/Chunk snapshot read failure/);
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    } finally {
      (SecureStore.getItemAsync as jest.Mock).mockImplementation(origGet);
    }

    const intact = await getOfflineQueue();
    expect(intact).toHaveLength(1);
    expect(intact[0].attempts).toBe(0);
    expect(intact[0].idempotencyKey).toBe('chunk-snap-fail-key');
  });

  it('aborts migration and preserves existing and legacy data when corrupt prior manifest prevents snapshot', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Valid pre-existing record' },
      idempotencyKey: 'valid-pre-existing',
    });

    // Inject corrupt manifest at a target key matching incoming legacy record ID
    await SecureStore.setItemAsync(
      `${SECURE_MUTATION_KEY_PREFIX}corrupt_target_id`,
      JSON.stringify({ __chunked: true, chunks: -3, totalLength: 50, checksum: 'bad' })
    );

    const legacyPayload = JSON.stringify([
      {
        id: 'corrupt_target_id',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Incoming legacy item' },
        idempotencyKey: 'incoming-legacy-key',
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, legacyPayload);
    (SecureStore.setItemAsync as jest.Mock).mockClear();

    await expect(getOfflineQueue()).rejects.toThrow(/invalid chunk manifest/i);
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(getLastOfflineMigrationStatus().status).toBe('blocked');
    expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(legacyPayload);

    // Clear corrupt key so existing & legacy records recover cleanly
    await SecureStore.deleteItemAsync(`${SECURE_MUTATION_KEY_PREFIX}corrupt_target_id`);
    const recovered = await getOfflineQueue();
    expect(recovered.map((q) => q.idempotencyKey)).toEqual([
      existing.idempotencyKey,
      'incoming-legacy-key',
    ]);
  });

  it('exposes corrupted recovery status and keeps legacy source intact when rollback write fails', async () => {
    const legacyPayload = JSON.stringify([
      {
        id: 'rb_write_leg_1',
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Legacy migrated' },
        idempotencyKey: 'rb-write-key-1',
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, legacyPayload);

    // 1. Item write succeeds (call 1), 2. Index write fails (call 2), 3. Rollback delete/set fails (call 3)
    const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
    const origDel = (SecureStore.deleteItemAsync as jest.Mock).getMockImplementation()!;
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
      if (k === SECURE_QUEUE_INDEX_KEY) {
        throw new Error('Index write failed');
      }
      return origSet(k, v);
    });
    (SecureStore.deleteItemAsync as jest.Mock).mockRejectedValueOnce(new Error('Rollback delete failed'));

    try {
      await expect(getOfflineQueue()).rejects.toThrow(/rollback verification failed/i);
      const status = getLastOfflineMigrationStatus();
      expect(status.status).toBe('corrupted');
      expect(status.rollbackFailed).toBe(true);
      expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe(legacyPayload);
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
      (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(origDel);
    }

    // Recovery still works from preserved legacy AsyncStorage source
    const recovered = await getOfflineQueue();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].idempotencyKey).toBe('rb-write-key-1');
    expect(getLastOfflineMigrationStatus().status).toBe('ok');
    expect(getLastOfflineMigrationStatus().rollbackFailed).toBe(false);
  });

  it('exposes corrupted recovery status and keeps pre-existing/legacy data alert on rollback readback mismatch', async () => {
    const existing = await enqueueOfflineMutation({
      method: 'POST',
      url: '/activities',
      payload: { subject: 'Original item before flush' },
      idempotencyKey: 'rb-mismatch-existing',
    });

    (api.request as jest.Mock).mockRejectedValueOnce({ response: { status: 503, data: {} } });

    const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
    const origGet = (SecureStore.getItemAsync as jest.Mock).getMockImplementation()!;

    // Trigger failure during index write after modifying existing item attempts 0 -> 1
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
      if (k === SECURE_QUEUE_INDEX_KEY) {
        throw new Error('Index write failed');
      }
      return origSet(k, v);
    });

    let sawItemWriteDuringFlush = 0;
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => {
      const val = await origGet(k);
      if (k === `${SECURE_MUTATION_KEY_PREFIX}${existing.id}`) {
        sawItemWriteDuringFlush += 1;
        // Return tampered content on rollback verification readback (after restore setItem)
        if (sawItemWriteDuringFlush >= 4 && typeof val === 'string') {
          return val.replace('Original item before flush', 'Corrupted rollback value');
        }
      }
      return val;
    });

    try {
      await expect(flushOfflineQueue()).rejects.toThrow(/Rollback verification failed/i);
      expect(getLastOfflineMigrationStatus().status).toBe('corrupted');
      expect(getLastOfflineMigrationStatus().rollbackFailed).toBe(true);
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
      (SecureStore.getItemAsync as jest.Mock).mockImplementation(origGet);
    }
  });

  it('supports full 16-chunk index rollback cleanly and flags corrupted status if 16-chunk index rollback fails', async () => {
    const nowIso = new Date().toISOString();
    // 340 items with 80-char IDs yields >27,000 byte index -> 16 SecureStore chunks (_c0.._c15)
    const records340 = Array.from({ length: 340 }, (_, i) => ({
      id: `${String(i).padStart(4, '0')}_${'x'.repeat(75)}`,
      method: 'POST',
      url: '/activities',
      payload: { subject: `Large queue item ${i}` },
      idempotencyKey: `chunk16-key-${i}`,
      createdAt: nowIso,
      attempts: 0,
      status: 'pending',
    }));

    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(records340));
    const initialMigrated = await getOfflineQueue();
    expect(initialMigrated).toHaveLength(340);
    // Verify index spans 16 chunks (_c0.._c15)
    const manifestRaw = await SecureStore.getItemAsync(SECURE_QUEUE_INDEX_KEY);
    const manifest = JSON.parse(manifestRaw!);
    expect(manifest.chunks).toBe(16);
    expect(await SecureStore.getItemAsync(`${SECURE_QUEUE_INDEX_KEY}_c15`)).not.toBeNull();

    // Case A: Adding 1 more legacy item fails on _c15 index chunk write -> rollback cleanly restores all 16 chunks
    const extraLegacy = JSON.stringify([
      {
        id: `9999_${'y'.repeat(75)}`,
        method: 'POST',
        url: '/activities',
        payload: { subject: 'Extra item causing index update failure' },
        idempotencyKey: 'chunk16-extra-key',
        createdAt: nowIso,
        attempts: 0,
        status: 'pending',
      },
    ]);
    await AsyncStorage.setItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY, extraLegacy);

    const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
    let failC15Once = true;
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
      if (failC15Once && k === `${SECURE_QUEUE_INDEX_KEY}_c15`) {
        failC15Once = false;
        throw new Error('Transient _c15 write failure');
      }
      return origSet(k, v);
    });

    try {
      await expect(getOfflineQueue()).rejects.toThrow(/Transient _c15 write failure/);
      expect(getLastOfflineMigrationStatus().status).toBe('blocked');
      expect(getLastOfflineMigrationStatus().rollbackFailed).toBe(false);
      expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBe(extraLegacy);
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
    }

    // All 340 items + 16-chunk index remained intact; now simulate rollback write failure on _c14 too
    let failCount = 0;
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
      if (k === `${SECURE_QUEUE_INDEX_KEY}_c15` && failCount === 0) {
        failCount += 1;
        throw new Error('Index write failure on _c15');
      }
      if (k === `${SECURE_QUEUE_INDEX_KEY}_c14` && failCount === 1) {
        failCount += 1;
        throw new Error('Rollback write failure on _c14');
      }
      return origSet(k, v);
    });

    try {
      await expect(getOfflineQueue()).rejects.toThrow(/Rollback write failure on _c14/);
      expect(getLastOfflineMigrationStatus().status).toBe('corrupted');
      expect(getLastOfflineMigrationStatus().rollbackFailed).toBe(true);
      expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBe(extraLegacy);
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
    }

    // Recovery read completes migration of all 341 items cleanly
    const finalQueue = await getOfflineQueue();
    expect(finalQueue).toHaveLength(341);
    expect(getLastOfflineMigrationStatus().status).toBe('ok');
    expect(await AsyncStorage.getItem(LEGACY_RENTAL_OUTBOX_STORAGE_KEY)).toBeNull();
  });

  it('merges SecureStore and both legacy sources in deterministic chronological order with stable equal-timestamp ties', async () => {
    // Seed SecureStore with T2 and T4 (SecureStore) first
    const origNow = Date.now;
    const t2 = '2026-12-22T09:02:00.000Z';
    const t4 = '2026-12-22T09:04:00.000Z';

    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'ss_t2',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'SS T2' },
          idempotencyKey: 'key-t2-ss',
          createdAt: t2,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'ss_t4',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'SS T4' },
          idempotencyKey: 'key-t4-ss',
          createdAt: t4,
          attempts: 0,
          status: 'pending',
        },
      ])
    );
    expect(await getOfflineQueue()).toHaveLength(2);

    // Seed both legacy queues with interleaved timestamps T1, T3, T4 (tie), and T5
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'leg1_t4_tie',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Leg1 T4 tie' },
          idempotencyKey: 'key-t4-leg1',
          createdAt: t4,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'leg1_t1',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Leg1 T1' },
          idempotencyKey: 'key-t1-leg1',
          createdAt: '2026-12-22T09:01:00.000Z',
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    await AsyncStorage.setItem(
      LEGACY_RENTAL_OUTBOX_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'leg2_t5',
          actionType: 'COMPLETE_INSPECTION',
          endpoint: '/rental/inspections/5/complete',
          method: 'POST',
          payload: { idempotencyKey: 'key-t5-leg2', overallRating: 5 },
          idempotencyKey: 'key-t5-leg2',
          createdAt: '2026-12-22T09:05:00.000Z',
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'leg2_t3',
          actionType: 'MOVE_IN_HANDOVER',
          endpoint: '/rental/handovers/move-in',
          method: 'POST',
          payload: { idempotencyKey: 'key-t3-leg2', tenancyId: 'ten-3' },
          idempotencyKey: 'key-t3-leg2',
          createdAt: '2026-12-22T09:03:00.000Z',
          attempts: 0,
          status: 'pending',
        },
      ])
    );

    const merged = await getOfflineQueue();
    expect(merged.map((m) => m.idempotencyKey)).toEqual([
      'key-t1-leg1',
      'key-t2-ss',
      'key-t3-leg2',
      'key-t4-ss', // Equal timestamp T4 preserves earlier SecureStore arrival before leg1
      'key-t4-leg1',
      'key-t5-leg2',
    ]);

    const sentKeys: string[] = [];
    (api.request as jest.Mock).mockImplementation(async (cfg: any) => {
      sentKeys.push(cfg.headers['X-Idempotency-Key']);
      return { data: { success: true } };
    });

    await flushOfflineQueue();
    expect(sentKeys).toEqual([
      'key-t1-leg1',
      'key-t2-ss',
      'key-t3-leg2',
      'key-t4-ss',
      'key-t4-leg1',
      'key-t5-leg2',
    ]);
    void origNow;
  });

  it('normalizes valid ISO/numeric timestamps and never throws on out-of-range, NaN, Infinity, invalid, or missing inputs', () => {
    const fallback = '2026-12-22T00:00:00.000Z';

    // Valid ISO strings preserved exactly; valid numeric epoch converted safely
    expect(normalizeTimestampSafe('2024-03-15T08:30:00.000Z', fallback)).toBe('2024-03-15T08:30:00.000Z');
    expect(normalizeTimestampSafe(' 2024-03-15T08:30:00.000Z ', fallback)).toBe('2024-03-15T08:30:00.000Z');
    expect(normalizeTimestampSafe(1700000000000, fallback)).toBe('2023-11-14T22:13:20.000Z');

    const malformedInputs: unknown[] = [
      1e20, // Extremely large positive finite number (> 8.64e15)
      Number.MAX_VALUE,
      -1e20, // Extremely large negative finite number (< -8.64e15)
      -Number.MAX_VALUE,
      NaN,
      Infinity,
      -Infinity,
      'not-a-valid-date',
      '+999999-01-01T00:00:00.000Z',
      '   ',
      '',
      undefined,
      null,
      {},
    ];

    for (const bad of malformedInputs) {
      const normalized = normalizeTimestampSafe(bad, fallback);
      expect(normalized).toBe(fallback);
      expect(() => new Date(normalized).toISOString()).not.toThrow();
    }
  });

  it('migrates legacy queue records with malformed numeric/string/missing timestamps deterministically without losing any record', async () => {
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'mal_ts_large_pos',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Huge positive ts' },
          idempotencyKey: 'mal-ts-pos',
          createdAt: 1e20,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'mal_ts_valid_old',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Valid historical ts' },
          idempotencyKey: 'mal-ts-valid',
          createdAt: '2026-01-01T10:00:00.000Z',
          attempts: 0,
          status: 'failed',
        },
        {
          id: 'mal_ts_large_neg',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Huge negative ts' },
          idempotencyKey: 'mal-ts-neg',
          createdAt: -1e20,
          attempts: 0,
          status: 'conflict',
        },
        {
          id: 'mal_ts_invalid_str',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Invalid string ts' },
          idempotencyKey: 'mal-ts-str',
          createdAt: 'invalid-date-value',
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'mal_ts_missing',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Missing ts' },
          idempotencyKey: 'mal-ts-missing',
          attempts: 0,
          status: 'syncing',
        },
      ])
    );

    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(5);
    // Valid historical timestamp precedes fallback-normalized records; malformed items share deterministic batch fallback & keep relative order
    expect(queue.map((q) => q.idempotencyKey)).toEqual([
      'mal-ts-valid',
      'mal-ts-pos',
      'mal-ts-neg',
      'mal-ts-str',
      'mal-ts-missing',
    ]);
    for (const item of queue) {
      expect(() => new Date(item.createdAt).toISOString()).not.toThrow();
    }
    expect(queue[1].createdAt).toBe(queue[2].createdAt);
    expect(queue[2].createdAt).toBe(queue[3].createdAt);
    expect(queue[3].createdAt).toBe(queue[4].createdAt);
  });

  it('clearConflictOfflineMutations removes only conflict records and preserves pending, syncing, and failed', async () => {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'cc_pending',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Pending' },
          idempotencyKey: 'cc-p',
          createdAt: nowIso,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'cc_syncing',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Syncing' },
          idempotencyKey: 'cc-s',
          createdAt: nowIso,
          attempts: 0,
          status: 'syncing',
        },
        {
          id: 'cc_failed',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Failed' },
          idempotencyKey: 'cc-f',
          createdAt: nowIso,
          attempts: 5,
          status: 'failed',
        },
        {
          id: 'cc_conflict_1',
          method: 'PUT',
          url: '/activities/1',
          payload: { status: 'Completed' },
          idempotencyKey: 'cc-c1',
          createdAt: nowIso,
          attempts: 1,
          status: 'conflict',
        },
        {
          id: 'cc_conflict_2',
          method: 'PUT',
          url: '/activities/2',
          payload: { status: 'Completed' },
          idempotencyKey: 'cc-c2',
          createdAt: nowIso,
          attempts: 1,
          status: 'conflict',
        },
      ])
    );

    expect(await getOfflineQueue()).toHaveLength(5);

    await clearConflictOfflineMutations();
    const after = await getOfflineQueue();
    expect(after.map((q) => q.idempotencyKey)).toEqual(['cc-p', 'cc-s', 'cc-f']);
  });

  it('clearConflictOfflineMutations surfaces SecureStore persistence failure and leaves records intact', async () => {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(
      OFFLINE_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'ccf_pending',
          method: 'POST',
          url: '/activities',
          payload: { subject: 'Pending' },
          idempotencyKey: 'ccf-p',
          createdAt: nowIso,
          attempts: 0,
          status: 'pending',
        },
        {
          id: 'ccf_conflict',
          method: 'PUT',
          url: '/activities/1',
          payload: { status: 'Completed' },
          idempotencyKey: 'ccf-c',
          createdAt: nowIso,
          attempts: 1,
          status: 'conflict',
        },
      ])
    );

    expect(await getOfflineQueue()).toHaveLength(2);

    const origSet = (SecureStore.setItemAsync as jest.Mock).getMockImplementation()!;
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => {
      if (k === SECURE_QUEUE_INDEX_KEY) {
        throw new Error('SecureStore write failed');
      }
      return origSet(k, v);
    });

    try {
      await expect(clearConflictOfflineMutations()).rejects.toThrow(/SecureStore write failed/);
    } finally {
      (SecureStore.setItemAsync as jest.Mock).mockImplementation(origSet);
    }

    const intact = await getOfflineQueue();
    expect(intact.map((q) => q.idempotencyKey)).toEqual(['ccf-p', 'ccf-c']);
  });
});
