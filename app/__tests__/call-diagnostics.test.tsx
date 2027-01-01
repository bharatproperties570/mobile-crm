import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CallDiagnosticsScreen from '../call-diagnostics';
import api from '@/services/api';
import CallSyncService from '@/services/CallSyncService';
import * as storageService from '@/services/storage.service';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#FFFFFF',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textSecondary: '#475569',
      textLight: '#64748B',
      textMuted: '#64748B',
      primary: '#2563EB',
    },
  }),
}));

jest.mock('@/components/form/FormHeroHeader', () => {
  const { Text, View } = require('react-native');
  return ({ title, subtitle }: any) => (
    <View>
      <Text>{title}</Text>
      <Text>{subtitle}</Text>
    </View>
  );
});

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('@/services/CallerOverlayService', () => ({
  __esModule: true,
  default: {
    getStatus: jest.fn(async () => ({
      nativeAvailable: true,
      enabled: true,
      permissionGranted: true,
    })),
    setOverlayEnabled: jest.fn(async () => ({ enabled: true, nativeAvailable: true, needsPermission: false })),
  },
}));

describe('CallDiagnosticsScreen', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('renders Drive status, sync counts, recent calls and triggers manual sync', async () => {
    jest.spyOn(CallSyncService, 'resolveAuthenticatedUserId').mockResolvedValue('user-77');
    const syncSpy = jest.spyOn(CallSyncService, 'syncLogs').mockResolvedValue({
      success: true,
      count: 3,
      pendingResolutions: [],
    });
    jest.spyOn(storageService, 'getAuthorizedFolder').mockResolvedValue('content://com.android.externalstorage.documents/tree/primary%3ARecordings%2FCall');
    jest.spyOn(storageService, 'inspectRecordingFolder').mockResolvedValue({
      totalAudioCount: 4,
      recent24hCount: 2,
      recent3hCount: 1,
      sampleFileNames: ['Call_9876543210.m4a'],
      safReadable: true,
    });

    (api.get as jest.Mock).mockResolvedValue({
      data: {
        success: true,
        drive: { configured: true, serviceAccountReady: true, oauthFallbackReady: false },
        stats: { syncedCallsTotal: 25, callsWithRecording: 9, callsWithAiSummary: 6, callIntelligenceTotal: 6 },
        recentCalls: [
          {
            _id: 'act-901',
            participantName: 'Amit Sharma',
            phone: '9876543210',
            duration: 58,
            direction: 'Incoming Call',
            hasRecording: true,
            hasAiSummary: true,
          },
        ],
      },
    });

    const { getByText, getByTestId } = render(<CallDiagnosticsScreen />);

    await waitFor(() => {
      expect(getByText('Ready')).toBeTruthy();
      expect(getByText('25')).toBeTruthy();
      expect(getByText('Amit Sharma · 58s')).toBeTruthy();
      expect(getByText('Audio files in folder: 4 (2 in last 24h)')).toBeTruthy();
    });

    fireEvent.press(getByTestId('sync-calls-now-btn'));

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
      expect(getByText('Synced 3 call(s) & queued audio matching.')).toBeTruthy();
    });
  });

  it('allows selecting OEM call recording folder when not configured', async () => {
    jest.spyOn(CallSyncService, 'resolveAuthenticatedUserId').mockResolvedValue('user-77');
    jest.spyOn(storageService, 'getAuthorizedFolder').mockResolvedValue(null);
    const folderSpy = jest.spyOn(storageService, 'requestFolderPermission').mockResolvedValue('content://folder/call');

    (api.get as jest.Mock).mockResolvedValue({
      data: {
        success: true,
        drive: { configured: false, serviceAccountReady: false, oauthFallbackReady: false },
        stats: { syncedCallsTotal: 0, callsWithRecording: 0, callsWithAiSummary: 0, callIntelligenceTotal: 0 },
        recentCalls: [],
      },
    });

    const { getByText, getByTestId } = render(<CallDiagnosticsScreen />);

    await waitFor(() => {
      expect(getByText('Offline')).toBeTruthy();
      expect(getByText('Select Recording Folder')).toBeTruthy();
    });

    fireEvent.press(getByTestId('select-recording-folder-btn'));

    await waitFor(() => {
      expect(folderSpy).toHaveBeenCalledTimes(1);
    });
  });
});
