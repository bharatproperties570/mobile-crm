import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import api from '../api';
import {
  isSupportedAudioFile,
  matchRecordingForCall,
  parseTimestampFromRecordingName,
  ScannedRecordingFile,
  uploadMatchedRecording,
} from '../storage.service';

jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {
    requestDirectoryPermissionsAsync: jest.fn(),
    readDirectoryAsync: jest.fn(),
  },
  getInfoAsync: jest.fn(),
  cacheDirectory: 'file:///cache/',
  copyAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
}));

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

describe('storage.service OEM Call Recording Matcher & Dedupe Registry (Phase 2)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (Platform as any).OS = 'android';
    await AsyncStorage.clear();
  });

  it('recognizes multi-OEM audio extensions including Samsung, MIUI, Oppo, Vivo, Pixel', () => {
    expect(isSupportedAudioFile('Call recording_261230.m4a')).toBe(true);
    expect(isSupportedAudioFile('Call@9876543210.amr')).toBe(true);
    expect(isSupportedAudioFile('Rahul_Sharma.aac')).toBe(true);
    expect(isSupportedAudioFile('voice.3gp')).toBe(true);
    expect(isSupportedAudioFile('note.opus')).toBe(true);
    expect(isSupportedAudioFile('backup.pdf')).toBe(false);
  });

  it('parses YYMMDD_HHMMSS, YYYYMMDD-HHMMSS, and Samsung 10-digit phone filenames without phone-as-year false match', () => {
    const ts1 = parseTimestampFromRecordingName('Call recording Rahul_261230_142210.m4a');
    expect(ts1).toBe(new Date(2026, 11, 30, 14, 22, 10).getTime());

    const ts2 = parseTimestampFromRecordingName('REC-20261230-091505.aac');
    expect(ts2).toBe(new Date(2026, 11, 30, 9, 15, 5).getTime());

    // Real Samsung Dialer unsaved number format from user device
    const ts3 = parseTimestampFromRecordingName('Call 9729074718_261231_190228.m4a');
    expect(ts3).toBe(new Date(2026, 11, 31, 19, 2, 28).getTime());

    // Real Samsung Dialer saved contact format from user device
    const ts4 = parseTimestampFromRecordingName('Call Deepak Kainwal_261231_191110.m4a');
    expect(ts4).toBe(new Date(2026, 11, 31, 19, 11, 10).getTime());

    // Continuous 14-digit MIUI/Oppo timestamp
    const ts5 = parseTimestampFromRecordingName('Call@9876543210_20261231190228.mp3');
    expect(ts5).toBe(new Date(2026, 11, 31, 19, 2, 28).getTime());
  });

  it('matches recordings deterministically by phone, contact name, or tight window without false-attaching stale files', () => {
    const callTs = new Date(2026, 11, 30, 14, 0, 0).getTime();
    const files: ScannedRecordingFile[] = [
      {
        uri: 'content://rec/wrong_stale.m4a',
        name: 'Call recording OtherClient_261230_134000.m4a',
        mTime: callTs - 20 * 60 * 1000,
        age: 60_000,
      },
      {
        uri: 'content://rec/exact_phone.m4a',
        name: 'Call recording 9876543210_261230_140045.m4a',
        mTime: callTs + 45_000,
        age: 30_000,
      },
      {
        uri: 'content://rec/contact_name.aac',
        name: 'Call recording Aarav Sharma_261230_140110.aac',
        mTime: callTs + 70_000,
        age: 20_000,
      },
    ];

    const mPhone = matchRecordingForCall(
      { number: '+91 98765-43210', name: 'Unknown', timestamp: callTs, duration: 40 },
      files
    );
    expect(mPhone?.uri).toBe('content://rec/exact_phone.m4a');
    expect(mPhone?.matchStrategy).toBe('phone');
    expect(mPhone?.exact).toBe(true);

    const mName = matchRecordingForCall(
      { number: '9111122222', name: 'Aarav Sharma', timestamp: callTs, duration: 60 },
      [files[0], files[2]]
    );
    expect(mName?.uri).toBe('content://rec/contact_name.aac');
    expect(mName?.matchStrategy).toBe('contact_name');

    // Stale 20-min-old recording from another caller must NOT false-match a new call
    const mUnmatched = matchRecordingForCall(
      { number: '9999988888', name: 'Someone Else', timestamp: callTs, duration: 30 },
      [files[0]]
    );
    expect(mUnmatched).toBeNull();
  });

  it('uploads matched recording once to Google Drive Call Recordings category and dedupes retries', async () => {
    (api.post as jest.Mock).mockResolvedValueOnce({
      data: { success: true, url: '/api/upload/file/driveFile123' },
    });

    const file = {
      uri: 'content://rec/call_101.m4a',
      name: 'Call recording 9876543210_261230.m4a',
      mTime: 1798600000000,
    };

    const firstUrl = await uploadMatchedRecording(file, {
      entityType: 'Lead',
      entityName: 'Aarav Sharma',
    });
    expect(firstUrl).toBe('/api/upload/file/driveFile123');
    expect(api.post).toHaveBeenCalledTimes(1);

    // Retry for same file URI + mTime returns cached remote URL without re-uploading
    const secondUrl = await uploadMatchedRecording(file, {
      entityType: 'Lead',
      entityName: 'Aarav Sharma',
    });
    expect(secondUrl).toBe('/api/upload/file/driveFile123');
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
