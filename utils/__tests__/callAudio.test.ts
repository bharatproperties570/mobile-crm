import api from '@/services/api';
import { storage } from '@/services/storage';
import {
  buildRecordingAudioSource,
  extractActivityRecordingUrl,
  inferAudioUploadMeta,
  resolveRecordingMediaUri,
} from '../callAudio';

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    defaults: { baseURL: 'https://api.bharatproperties.co/api' },
  },
}));

jest.mock('@/services/storage', () => ({
  __esModule: true,
  storage: {
    getItem: jest.fn(),
  },
}));

describe('callAudio helpers (Phase 1 Recording Upload & Authenticated Playback)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api as any).defaults.baseURL = 'https://api.bharatproperties.co/api';
  });

  it('infers proper extension and MIME type across Android/iOS OEM call recording URIs', () => {
    expect(inferAudioUploadMeta('file:///data/user/0/app/voice_memo.m4a')).toEqual({
      filename: 'voice_memo.m4a',
      mimeType: 'audio/mp4',
    });
    expect(inferAudioUploadMeta('content://com.sec/Recordings/Call%20Rahul_261230.amr')).toEqual({
      filename: 'Call Rahul_261230.amr',
      mimeType: 'audio/amr',
    });
    expect(inferAudioUploadMeta('file:///tmp/raw_audio')).toEqual({
      filename: 'raw_audio.m4a',
      mimeType: 'audio/mp4',
    });
  });

  it('resolves relative /api/upload/file and /uploads paths without duplicating /api', () => {
    expect(resolveRecordingMediaUri('/api/upload/file/1abcDRIVE')).toBe(
      'https://api.bharatproperties.co/api/upload/file/1abcDRIVE'
    );
    expect(resolveRecordingMediaUri('/uploads/file-123.m4a')).toBe(
      'https://api.bharatproperties.co/uploads/file-123.m4a'
    );
    expect(resolveRecordingMediaUri('https://cdn.example.com/call.mp3')).toBe(
      'https://cdn.example.com/call.mp3'
    );
  });

  it('attaches Bearer token headers for CRM API recording playback and skips headers for local file URIs', async () => {
    (storage.getItem as jest.Mock).mockResolvedValue('jwt-token-xyz');

    const remote = await buildRecordingAudioSource('/api/upload/file/drive-99');
    expect(remote).toEqual({
      uri: 'https://api.bharatproperties.co/api/upload/file/drive-99',
      headers: { Authorization: 'Bearer jwt-token-xyz' },
    });

    const local = await buildRecordingAudioSource('file:///cache/memo.m4a');
    expect(local).toEqual({ uri: 'file:///cache/memo.m4a' });
  });

  it('extracts canonical audioUrl or recordingUrl across Activity shapes', () => {
    expect(extractActivityRecordingUrl({ details: { audioUrl: '/api/upload/file/a1' } })).toBe(
      '/api/upload/file/a1'
    );
    expect(extractActivityRecordingUrl({ details: { recordingUrl: '/api/upload/file/r2' } })).toBe(
      '/api/upload/file/r2'
    );
    expect(
      extractActivityRecordingUrl({ metadata: { details: { recordingUrl: '/uploads/x.mp3' } } })
    ).toBe('/uploads/x.mp3');
    expect(extractActivityRecordingUrl({})).toBe('');
  });
});
