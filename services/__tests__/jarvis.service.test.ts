import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import api from '../api';
import jarvisService, {
  JARVIS_QUEUE_RETENTION_MS,
  JARVIS_SECURE_INDEX_KEY,
  LEGACY_JARVIS_QUEUE_KEY,
  MAX_JARVIS_OFFLINE_QUEUE,
  MAX_JARVIS_TRANSCRIPT_LEN,
} from '../jarvis.service';
import {
  clearObservabilityBuffers,
  getObservabilitySnapshot,
} from '../observability.service';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('Jarvis Service Security, Logging & Offline Transcript Queue (M9 / M16-R1)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    clearObservabilityBuffers();
    await AsyncStorage.clear();
    await jarvisService.clearOfflineQueue();
  });

  it('does not leak Axios headers, tokens, or PII into console/observability on errors', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(jest.fn());
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(jest.fn());

    (api.post as jest.Mock).mockRejectedValueOnce({
      message: 'Failed calling client 9876543210 with Bearer eyJhbGci.secret.sig',
      response: { status: 500, data: { error: 'Internal failure' } },
      config: { headers: { Authorization: 'Bearer topsecretjwt' } },
    });

    const res = await jarvisService.processCallIntelligence({
      clientPhone: '9876543210',
      transcript: 'Sensitive client conversation',
    });

    expect(res.success).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    const obsJson = JSON.stringify(getObservabilitySnapshot());
    expect(obsJson).not.toContain('9876543210');
    expect(obsJson).not.toContain('eyJhbGci');
    expect(obsJson).not.toContain('topsecretjwt');

    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  it('returns unsupportedOnServer honestly when 404 is returned on /team-performance or /meeting-notes', async () => {
    (api.get as jest.Mock).mockRejectedValueOnce({ response: { status: 404 } });
    const teamRes = await jarvisService.getTeamPerformance();
    expect(teamRes.success).toBe(false);
    expect(teamRes.unsupportedOnServer).toBe(true);

    (api.post as jest.Mock).mockRejectedValueOnce({ response: { status: 404 } });
    const notesRes = await jarvisService.processMeetingNotes({ notes: 'Client met today' });
    expect(notesRes.success).toBe(false);
    expect(notesRes.unsupportedOnServer).toBe(true);
  });

  it('migrates legacy transcript queue to protected storage, enforces bounds & retention, and cleans up on clear', async () => {
    const expiredTs = Date.now() - JARVIS_QUEUE_RETENTION_MS - 10000;
    await AsyncStorage.setItem(
      LEGACY_JARVIS_QUEUE_KEY,
      JSON.stringify([
        { id: 'old_1', transcript: 'Expired command', inputType: 'voice', queuedAt: expiredTs },
        { id: 'fresh_1', transcript: 'A'.repeat(MAX_JARVIS_TRANSCRIPT_LEN + 100), inputType: 'text', queuedAt: Date.now() },
      ])
    );

    const countAfterMigration = await jarvisService.getOfflineQueueCount();
    expect(countAfterMigration).toBe(1);
    expect(await AsyncStorage.getItem(LEGACY_JARVIS_QUEUE_KEY)).toBeNull();
    expect(await SecureStore.getItemAsync(JARVIS_SECURE_INDEX_KEY)).toContain('fresh_1');

    // Fill to MAX_JARVIS_OFFLINE_QUEUE + 3 and verify bounded size
    for (let i = 0; i < MAX_JARVIS_OFFLINE_QUEUE + 2; i += 1) {
      await jarvisService.queueOfflineCommand(`cmd-${i}`, 'voice');
    }
    expect(await jarvisService.getOfflineQueueCount()).toBe(MAX_JARVIS_OFFLINE_QUEUE);

    // Partial failure retains failed items cleanly
    (api.post as jest.Mock)
      .mockResolvedValueOnce({ data: { success: true, speechResponse: 'Done', safetyTier: 1 } })
      .mockResolvedValue({ data: { success: false, speechResponse: 'Retry', safetyTier: 1 } });

    const syncRes = await jarvisService.syncOfflineQueue();
    expect(syncRes.syncedCount).toBe(1);
    expect(syncRes.failedCount).toBe(MAX_JARVIS_OFFLINE_QUEUE - 1);

    await jarvisService.clearOfflineQueue();
    expect(await jarvisService.getOfflineQueueCount()).toBe(0);
    expect(await SecureStore.getItemAsync(JARVIS_SECURE_INDEX_KEY)).toBeNull();
  });
});
