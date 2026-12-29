import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import SettingsScreen from '../settings';

const mockRefreshSessionUser = jest.fn();
const mockLogout = jest.fn();
const mockSyncNow = jest.fn();
const mockRefreshQueueStats = jest.fn();
const mockClearConflicts = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: mockPush }),
  useNavigation: () => ({ canGoBack: () => true }),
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
    toggleTheme: jest.fn(),
    theme: {
      background: '#FFFFFF',
      card: '#F8FAFC',
      border: '#E2E8F0',
      borderStrong: '#CBD5E1',
      text: '#0F172A',
      textMuted: '#475569',
      textLight: '#64748B',
    },
  }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', fullName: 'Test Agent', role: { name: 'Caller' } },
    logout: mockLogout,
    refreshSessionUser: mockRefreshSessionUser,
  }),
  useAuthOptional: () => ({
    user: { _id: 'u1', fullName: 'Test Agent', role: { name: 'Caller' } },
    logout: mockLogout,
    refreshSessionUser: mockRefreshSessionUser,
  }),
}));

const mockSetPushEnabled = jest.fn().mockResolvedValue({ ok: true, enabled: false });
const mockUseNotificationsOptional = jest.fn(() => ({
  pushEnabled: true,
  updatingPush: false,
  setPushEnabled: mockSetPushEnabled,
}));

jest.mock('@/context/NotificationContext', () => ({
  useNotificationsOptional: () => mockUseNotificationsOptional(),
}));

jest.mock('@/context/CallTrackingContext', () => ({
  useCallTracking: () => ({
    simulateIncomingCall: jest.fn(),
  }),
}));

jest.mock('@/services/CallerOverlayService', () => ({
  __esModule: true,
  default: {
    getStatus: jest.fn().mockResolvedValue({
      nativeAvailable: false,
      supported: false,
      permissionGranted: false,
      enabled: false,
    }),
    setOverlayEnabled: jest.fn().mockResolvedValue({
      enabled: true,
      nativeAvailable: false,
      needsPermission: false,
    }),
  },
}));

const mockGetBiometricCap = jest.fn().mockResolvedValue({
  supported: true,
  hardwareAvailable: true,
  enrolled: true,
  label: 'Fingerprint',
});
const mockGetBiometricPref = jest.fn().mockResolvedValue(false);
const mockSetBiometricPref = jest.fn().mockResolvedValue(undefined);
const mockAuthWithBiometrics = jest.fn().mockResolvedValue({ success: true });

jest.mock('@/services/biometricAuth.service', () => ({
  getBiometricCapability: (...args: any[]) => mockGetBiometricCap(...args),
  getBiometricPreference: (...args: any[]) => mockGetBiometricPref(...args),
  setBiometricPreference: (...args: any[]) => mockSetBiometricPref(...args),
  authenticateWithBiometrics: (...args: any[]) => mockAuthWithBiometrics(...args),
}));

jest.mock('@/hooks/useOfflineSync', () => ({
  useOfflineSync: () => ({
    isConnected: true,
    pendingCount: 2,
    failedCount: 1,
    conflictCount: 3,
    isSyncing: false,
    migrationStatus: 'ok',
    migrationError: null,
    capacityExceeded: false,
    syncNow: mockSyncNow,
    refreshQueueStats: mockRefreshQueueStats,
    clearConflicts: mockClearConflicts,
  }),
}));

describe('SettingsScreen — Permission Refresh & Conflict Clearing (M16-R2.6)', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('shows Permissions Refreshed only after confirmed success and resets loading state', async () => {
    let resolveRefresh!: (val: any) => void;
    mockRefreshSessionUser.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    const { getByText, queryByText } = render(<SettingsScreen />);
    fireEvent.press(getByText('Refresh Role Permissions'));

    await waitFor(() => {
      expect(getByText('Syncing role capabilities...')).toBeTruthy();
    });

    await act(async () => {
      resolveRefresh({ success: true, status: 200 });
    });

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Permissions Refreshed',
        'Role capabilities synced from server.'
      );
      expect(queryByText('Syncing role capabilities...')).toBeNull();
      expect(getByText('Reload access rights from server')).toBeTruthy();
    });
  });

  it('shows Refresh Failed on unsuccessful or thrown permission refresh and resets loading state', async () => {
    mockRefreshSessionUser.mockResolvedValueOnce({
      success: false,
      status: 503,
      error: 'Unable to refresh role permissions. Please check your connection and try again.',
    });

    const { getByText, queryByText } = render(<SettingsScreen />);
    fireEvent.press(getByText('Refresh Role Permissions'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Refresh Failed',
        'Unable to refresh role permissions. Please check your connection and try again.'
      );
      expect(queryByText('Syncing role capabilities...')).toBeNull();
    });
    expect(alertSpy).not.toHaveBeenCalledWith('Permissions Refreshed', expect.anything());

    alertSpy.mockClear();
    mockRefreshSessionUser.mockRejectedValueOnce(new Error('Unexpected crash'));
    fireEvent.press(getByText('Refresh Role Permissions'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Refresh Failed',
        'Unable to refresh role permissions. Please try again.'
      );
      expect(queryByText('Syncing role capabilities...')).toBeNull();
    });
  });

  it('shows honest local-only conflict confirmation copy, respects cancel, and surfaces persistence failure', async () => {
    const { getByText } = render(<SettingsScreen />);
    expect(getByText('Remove 3 locally stored conflict record(s)')).toBeTruthy();

    fireEvent.press(getByText('Clear Conflict Records'));

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alertSpy.mock.calls[0];
    expect(title).toBe('Clear Conflict Records?');
    expect(message).toBe(
      'This permanently removes locally stored conflict records from this device. Server-side resolution is not verified by this action.'
    );
    expect(message).not.toMatch(/resolved on server/i);

    // User cancellation must not invoke clearConflicts
    const cancelBtn = buttons.find((b: any) => b.text === 'Cancel');
    expect(cancelBtn).toBeTruthy();
    cancelBtn.onPress?.();
    expect(mockClearConflicts).not.toHaveBeenCalled();

    // Persistence failure surfaces Error alert without claiming success
    alertSpy.mockClear();
    mockClearConflicts.mockRejectedValueOnce(new Error('SecureStore write failed'));
    const confirmBtn = buttons.find((b: any) => b.text === 'Clear Conflicts');
    await act(async () => {
      confirmBtn.onPress();
    });

    await waitFor(() => {
      expect(mockClearConflicts).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith('Error', 'SecureStore write failed');
    });
  });

  it('consolidates Dark Mode, Day-Wise Auto Theme, and App Theme Color into a single Theme menu row', () => {
    const { getByText, queryByText } = render(<SettingsScreen />);
    expect(getByText('Theme')).toBeTruthy();
    expect(queryByText('Dark Mode')).toBeNull();
    expect(queryByText('Day-Wise Auto Theme')).toBeNull();
    expect(queryByText('App Theme Color')).toBeNull();
    expect(queryByText(/Mon:/)).toBeNull();

    fireEvent.press(getByText('Theme'));
    expect(mockPush).toHaveBeenCalledWith('/theme-settings');
    expect(getByText('Floating Caller-ID Overlay')).toBeTruthy();

    fireEvent.press(getByText('Change Password'));
    expect(mockPush).toHaveBeenCalledWith('/change-password');
  });

  it('requires live biometric verification before enabling Biometric Lock', async () => {
    const { getByText } = render(<SettingsScreen />);
    await waitFor(() => expect(getByText('Unlock app with Fingerprint')).toBeTruthy());

    await act(async () => {
      fireEvent.press(getByText('Biometric Lock'));
    });

    expect(mockAuthWithBiometrics).toHaveBeenCalledWith('Verify Fingerprint to enable Biometric Lock');
    expect(mockSetBiometricPref).toHaveBeenCalledWith(true);
  });

  it('wires Push Notifications switch to NotificationContext.setPushEnabled and surfaces OS permission alert if denied', async () => {
    const { getByLabelText, getByText } = render(<SettingsScreen />);
    expect(getByText('Device push, reminders & sound active')).toBeTruthy();

    const pushSwitch = getByLabelText('Push Notifications');
    await act(async () => {
      fireEvent(pushSwitch, 'valueChange', false);
    });
    expect(mockSetPushEnabled).toHaveBeenCalledWith(false);

    mockSetPushEnabled.mockResolvedValueOnce({
      ok: false,
      enabled: false,
      reason: 'permission_denied',
    });
    await act(async () => {
      fireEvent(pushSwitch, 'valueChange', true);
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Notifications Permission Required',
      'Allow notifications in your device Settings to receive lead and activity alerts.',
      expect.any(Array)
    );
  });
});
