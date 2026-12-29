import api from './api';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from './storage';
import { recordEvent, reportError } from './observability.service';

export const LEGACY_JARVIS_QUEUE_KEY = '@jarvis_offline_queue';
export const JARVIS_SECURE_INDEX_KEY = 'jarvis_offline_index';
export const JARVIS_SECURE_ITEM_PREFIX = 'jarvis_mut_';
export const MAX_JARVIS_OFFLINE_QUEUE = 15;
export const MAX_JARVIS_TRANSCRIPT_LEN = 500;
export const JARVIS_QUEUE_RETENTION_MS = 24 * 60 * 60 * 1000;

export interface OfflineCommand {
  id: string;
  transcript: string;
  inputType: 'voice' | 'text';
  queuedAt: number;
}

export interface JarvisCommandResponse {
  success: boolean;
  commandId?: string;
  intent?: string;
  action?: 'navigate' | 'search' | 'metrics' | 'count' | 'inventory_check' | 'pipeline_summary' | 'chat' | 'error';
  targetUrl?: string;
  speechResponse: string;
  displayData?: any;
  safetyTier: number;
  latencyMs?: number;
  requiresConfirmation?: boolean;
  pendingAction?: any;
  actionId?: string;
}

function sanitizeId(id: string): string {
  return String(id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
}

function trimTranscript(text: string): string {
  return String(text || '').trim().slice(0, MAX_JARVIS_TRANSCRIPT_LEN);
}

function isFreshCommand(cmd: OfflineCommand, nowMs = Date.now()): boolean {
  return Boolean(cmd && cmd.transcript && nowMs - Number(cmd.queuedAt || 0) <= JARVIS_QUEUE_RETENTION_MS);
}

async function readJarvisIndex(): Promise<string[]> {
  try {
    const raw = await storage.getItem(JARVIS_SECURE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function readProtectedJarvisQueue(): Promise<OfflineCommand[]> {
  const byId = new Map<string, OfflineCommand>();
  const priorIds = await readJarvisIndex();
  let migrated = false;

  for (const rawId of priorIds) {
    const safeId = sanitizeId(rawId);
    if (!safeId) continue;
    try {
      const raw = await storage.getItem(`${JARVIS_SECURE_ITEM_PREFIX}${safeId}`);
      if (!raw) continue;
      const item = JSON.parse(raw) as OfflineCommand;
      if (isFreshCommand(item)) {
        byId.set(item.id, item);
      }
    } catch {
      // Skip corrupted entry
    }
  }

  try {
    const legacyRaw = await AsyncStorage.getItem(LEGACY_JARVIS_QUEUE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        for (const item of parsed) {
          if (!item || !item.transcript) continue;
          const safeItem: OfflineCommand = {
            id: sanitizeId(item.id || `off_${Date.now()}`),
            transcript: trimTranscript(item.transcript),
            inputType: item.inputType === 'text' ? 'text' : 'voice',
            queuedAt: Number(item.queuedAt) || Date.now(),
          };
          if (isFreshCommand(safeItem) && !byId.has(safeItem.id)) {
            byId.set(safeItem.id, safeItem);
          }
        }
        migrated = true;
      } else {
        await AsyncStorage.removeItem(LEGACY_JARVIS_QUEUE_KEY);
      }
    }
  } catch (err) {
    reportError('ai', err, { action: 'migrate_jarvis_queue' });
  }

  const bounded = Array.from(byId.values()).slice(-MAX_JARVIS_OFFLINE_QUEUE);
  if (migrated) {
    const saved = await writeProtectedJarvisQueue(bounded, priorIds);
    if (saved) {
      await AsyncStorage.removeItem(LEGACY_JARVIS_QUEUE_KEY).catch(() => {});
    }
  }
  return bounded;
}

async function writeProtectedJarvisQueue(
  queue: OfflineCommand[],
  previousIds?: string[]
): Promise<boolean> {
  try {
    const prior = previousIds || (await readJarvisIndex());
    const bounded = queue.slice(-MAX_JARVIS_OFFLINE_QUEUE);
    const nextIds: string[] = [];

    for (const item of bounded) {
      const safeId = sanitizeId(item.id);
      const compact: OfflineCommand = {
        id: safeId,
        transcript: trimTranscript(item.transcript),
        inputType: item.inputType === 'text' ? 'text' : 'voice',
        queuedAt: Number(item.queuedAt) || Date.now(),
      };
      await storage.setItem(`${JARVIS_SECURE_ITEM_PREFIX}${safeId}`, JSON.stringify(compact));
      nextIds.push(safeId);
    }

    if (nextIds.length === 0) {
      await storage.deleteItem(JARVIS_SECURE_INDEX_KEY);
    } else {
      await storage.setItem(JARVIS_SECURE_INDEX_KEY, JSON.stringify(nextIds));
    }

    const nextSet = new Set(nextIds);
    for (const oldId of prior) {
      const safeOld = sanitizeId(oldId);
      if (safeOld && !nextSet.has(safeOld)) {
        await storage.deleteItem(`${JARVIS_SECURE_ITEM_PREFIX}${safeOld}`);
      }
    }
    return true;
  } catch (err) {
    reportError('ai', err, { action: 'write_jarvis_queue' });
    return false;
  }
}

class JarvisMobileService {
  /**
   * Execute voice/text command on backend Jarvis engine
   */
  async sendCommand(transcript: string, inputType: 'voice' | 'text' = 'voice'): Promise<JarvisCommandResponse> {
    try {
      const response = await api.post('/jarvis/command', {
        transcript,
        inputType,
        source: 'mobile'
      });
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'sendCommand', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, network error ki wajah se request process nahi ho saki.",
        safetyTier: 1
      };
    }
  }

  /**
   * Execute voice/text command with token-by-token SSE streaming over progressive XHR
   * (compatible with React Native Hermes iOS/Android & Web), falling back cleanly to sendCommand.
   */
  async sendCommandStream(
    transcript: string,
    inputType: 'voice' | 'text' = 'voice',
    callbacks: {
      onDelta?: (delta: { text: string; accumulated: string }) => void;
      onStatus?: (info: { status?: string; intent?: string }) => void;
    } = {}
  ): Promise<JarvisCommandResponse> {
    if (typeof XMLHttpRequest === 'undefined') {
      return this.sendCommand(transcript, inputType);
    }

    const baseUrl = String(api.defaults.baseURL || '').replace(/\/$/, '');
    const token = await storage.getItem('authToken').catch(() => null);
    if (!baseUrl) {
      return this.sendCommand(transcript, inputType);
    }

    return new Promise((resolve) => {
      let processedLen = 0;
      let sseBuffer = '';
      let finalPayload: JarvisCommandResponse | null = null;
      let settled = false;

      const finish = (res: JarvisCommandResponse) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const dispatchBlock = (block: string) => {
        if (!block.trim()) return;
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const rawLine of block.split('\n')) {
          const line = rawLine.replace(/\r$/, '');
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return;
        try {
          const parsed = JSON.parse(dataLines.join('\n'));
          if (eventName === 'delta') {
            callbacks.onDelta?.(parsed);
          } else if (eventName === 'status') {
            callbacks.onStatus?.(parsed);
          } else if (eventName === 'done') {
            finalPayload = parsed as JarvisCommandResponse;
          }
        } catch {
          // Ignore partial SSE JSON chunks
        }
      };

      const consumeChunkText = (fullText: string) => {
        const deltaText = fullText.slice(processedLen);
        if (!deltaText) return;
        processedLen = fullText.length;
        sseBuffer += deltaText;
        const blocks = sseBuffer.split('\n\n');
        sseBuffer = blocks.pop() || '';
        for (const block of blocks) {
          dispatchBlock(block);
        }
      };

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${baseUrl}/jarvis/command/stream`, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('Accept', 'text/event-stream');
      xhr.setRequestHeader('Bypass-Tunnel-Reminder', 'true');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.timeout = 45000;

      xhr.onprogress = () => {
        if (xhr.responseText) {
          consumeChunkText(xhr.responseText);
        }
      };

      xhr.onload = async () => {
        if (xhr.responseText) {
          consumeChunkText(xhr.responseText);
        }
        if (sseBuffer.trim()) dispatchBlock(sseBuffer);

        if (xhr.status >= 200 && xhr.status < 300 && finalPayload) {
          finish(finalPayload);
          return;
        }
        finish(await this.sendCommand(transcript, inputType));
      };

      xhr.onerror = async () => {
        finish(await this.sendCommand(transcript, inputType));
      };

      xhr.ontimeout = async () => {
        finish(await this.sendCommand(transcript, inputType));
      };

      try {
        xhr.send(JSON.stringify({ transcript, inputType, source: 'mobile' }));
      } catch {
        this.sendCommand(transcript, inputType).then(finish);
      }
    });
  }

  /**
   * Confirm and execute a pending Tier 2 action
   */
  async confirmAction(actionId: string): Promise<JarvisCommandResponse> {
    try {
      const response = await api.post(`/jarvis/confirm/${encodeURIComponent(actionId)}`);
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'confirmAction', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, action confirm karne me error aayi.",
        safetyTier: 2
      };
    }
  }

  /**
   * Cancel a pending Tier 2 action
   */
  async cancelAction(actionId: string): Promise<JarvisCommandResponse> {
    try {
      const response = await api.delete(`/jarvis/confirm/${encodeURIComponent(actionId)}`);
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'cancelAction', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, action cancel karne me error aayi.",
        safetyTier: 2
      };
    }
  }

  /**
   * Phase 3: Process Call Intelligence
   */
  async processCallIntelligence(payload: {
    clientPhone: string;
    clientName?: string;
    callType?: 'INCOMING' | 'OUTGOING' | 'MISSED' | 'UNKNOWN';
    duration?: number;
    callStartTime?: Date | number;
    callEndTime?: Date | number;
    recordingUrl?: string;
    recordingSource?: string;
    transcript?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }): Promise<any> {
    try {
      const response = await api.post('/jarvis/call-intel', {
        ...payload,
        source: 'mobile'
      });
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'processCallIntelligence', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, Call Intelligence process karne me dikkat aayi.",
        error: error?.response?.data?.message || error?.message
      };
    }
  }

  /**
   * Fetch recent Call Intelligence records
   */
  async getCallIntelligenceHistory(params?: any): Promise<any> {
    try {
      const response = await api.get('/jarvis/call-intel', { params });
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'getCallIntelligenceHistory', status: error?.response?.status });
      return { success: false, items: [], total: 0 };
    }
  }

  /**
   * Phase 4: Daily Executive Briefing
   */
  async getDailyBriefing(): Promise<any> {
    try {
      const response = await api.get('/jarvis/briefing');
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'getDailyBriefing', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, daily briefing fetch nahi ho paayi."
      };
    }
  }

  /**
   * Phase 4: Proactive AI Suggestions & Alerts
   */
  async getProactiveSuggestions(): Promise<any> {
    try {
      const response = await api.get('/jarvis/suggestions');
      return response.data;
    } catch (error: any) {
      reportError('ai', error, { action: 'getProactiveSuggestions', status: error?.response?.status });
      return {
        success: false,
        speechResponse: "Sir, proactive recommendations fetch nahi ho sake."
      };
    }
  }

  /**
   * Phase 5: Team Performance Intelligence (Manager Mode)
   */
  async getTeamPerformance(params?: any): Promise<any> {
    try {
      const response = await api.get('/jarvis/team-performance', { params });
      return response.data;
    } catch (error: any) {
      const status = error?.response?.status;
      const isNotMounted = status === 404;
      reportError('ai', error, { action: 'getTeamPerformance', status });
      return {
        success: false,
        unsupportedOnServer: isNotMounted,
        speechResponse: isNotMounted
          ? "Sir, team performance endpoint deployed server par abhi available nahi hai."
          : "Sir, team performance data fetch nahi ho paayi."
      };
    }
  }

  /**
   * Phase 5: Smart Meeting Notes Dictation & Auto-Actionizer
   */
  async processMeetingNotes(payload: {
    notes: string;
    clientName?: string;
    clientPhone?: string;
    projectName?: string;
  }): Promise<any> {
    try {
      const response = await api.post('/jarvis/meeting-notes', {
        ...payload,
        source: 'mobile'
      });
      return response.data;
    } catch (error: any) {
      const status = error?.response?.status;
      const isNotMounted = status === 404;
      reportError('ai', error, { action: 'processMeetingNotes', status });
      return {
        success: false,
        unsupportedOnServer: isNotMounted,
        speechResponse: isNotMounted
          ? "Sir, meeting notes endpoint deployed server par abhi available nahi hai."
          : "Sir, meeting notes process karne me error aayi."
      };
    }
  }

  /**
   * Phase 5: Offline Command Queue - Queue minimized command securely with bounded retention
   */
  async queueOfflineCommand(transcript: string, inputType: 'voice' | 'text' = 'voice'): Promise<void> {
    try {
      const clean = trimTranscript(transcript);
      if (!clean) return;

      const queue = await readProtectedJarvisQueue();
      queue.push({
        id: `off_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        transcript: clean,
        inputType,
        queuedAt: Date.now()
      });

      await writeProtectedJarvisQueue(queue);
      recordEvent('info', 'ai', 'Queued offline Jarvis command', {
        inputType,
        queueLength: Math.min(queue.length, MAX_JARVIS_OFFLINE_QUEUE),
      });
    } catch (e) {
      reportError('ai', e, { action: 'queueOfflineCommand' });
    }
  }

  /**
   * Phase 5: Sync & flush protected offline command queue when online
   */
  async syncOfflineQueue(): Promise<{ syncedCount: number; failedCount: number; results: any[] }> {
    try {
      const queue = await readProtectedJarvisQueue();
      if (queue.length === 0) return { syncedCount: 0, failedCount: 0, results: [] };

      const results: any[] = [];
      const remaining: OfflineCommand[] = [];
      let syncedCount = 0;

      for (const item of queue) {
        try {
          const res = await this.sendCommand(item.transcript, item.inputType);
          results.push(res);
          if (res?.success === false) {
            remaining.push(item);
          } else {
            syncedCount += 1;
          }
        } catch {
          remaining.push(item);
        }
      }

      await writeProtectedJarvisQueue(remaining);
      return { syncedCount, failedCount: remaining.length, results };
    } catch (e) {
      reportError('ai', e, { action: 'syncOfflineQueue' });
      return { syncedCount: 0, failedCount: 0, results: [] };
    }
  }

  async clearOfflineQueue(): Promise<void> {
    const prior = await readJarvisIndex();
    for (const rawId of prior) {
      const safeId = sanitizeId(rawId);
      if (safeId) {
        await storage.deleteItem(`${JARVIS_SECURE_ITEM_PREFIX}${safeId}`);
      }
    }
    await storage.deleteItem(JARVIS_SECURE_INDEX_KEY);
    await AsyncStorage.removeItem(LEGACY_JARVIS_QUEUE_KEY).catch(() => {});
  }

  async getOfflineQueueCount(): Promise<number> {
    const queue = await readProtectedJarvisQueue();
    return queue.length;
  }

  /**
   * Speak response aloud via Expo Speech (Native Voice)
   */
  speak(text: string, onDone?: () => void) {
    if (!text) return;
    try {
      Speech.stop();
      Speech.speak(text, {
        language: 'hi-IN',
        rate: 1.05,
        pitch: 1.0,
        onDone: onDone,
        onError: () => onDone?.()
      });
    } catch (e) {
      reportError('ai', e, { action: 'speak' });
      onDone?.();
    }
  }

  /**
   * Stop speech
   */
  stopSpeaking() {
    try {
      Speech.stop();
    } catch {}
  }
}

export default new JarvisMobileService();
