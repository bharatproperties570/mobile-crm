import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { render, act } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { DetailSkeleton } from '@/components/common/ListSkeleton';
import { OfflineSyncProvider, useOfflineSync } from '@/hooks/useOfflineSync';
import * as observability from '@/services/observability.service';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  })),
  useSegments: jest.fn(() => []),
  useRootNavigationState: jest.fn(() => ({ key: 'root-nav' })),
  SplashScreen: {
    preventAutoHideAsync: jest.fn(async () => {}),
    hideAsync: jest.fn(async () => {}),
  },
}));

jest.mock('@/services/offlineQueue.service', () => ({
  clearConflictOfflineMutations: jest.fn(async () => {}),
  flushOfflineQueue: jest.fn(async () => ({ processed: 0, succeeded: 0, failed: 0 })),
  getLastOfflineMigrationStatus: jest.fn(async () => ({ status: 'idle', error: null })),
  getOfflineQueue: jest.fn(async () => []),
  MAX_OFFLINE_QUEUE_SIZE: 50,
}));

jest.mock('@/services/encryptedCache.service', () => ({
  __esModule: true,
  default: {
    clearAll: jest.fn(async () => {}),
    activateSession: jest.fn(async () => {}),
    deactivateSession: jest.fn(async () => {}),
  },
}));

describe('Mobile CRM Phase 3 Architecture & Performance Guardrails', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('DetailSkeleton renders accessible shimmering placeholders', async () => {
    const view = render(
      <ThemeProvider>
        <DetailSkeleton />
      </ThemeProvider>
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(view.getByLabelText('Loading details')).toBeTruthy();
  });

  it('AuthContext exposes referentially stable handler functions across re-renders', async () => {
    const observedCallbacks: Array<{ login: any; logout: any; checkAuth: any }> = [];

    function Probe({ tick }: { tick: number }) {
      const auth = useAuth();
      observedCallbacks.push({
        login: auth.login,
        logout: auth.logout,
        checkAuth: auth.checkAuth,
      });
      return <>{tick}</>;
    }

    const { rerender } = render(
      <AuthProvider>
        <Probe tick={1} />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      rerender(
        <AuthProvider>
          <Probe tick={2} />
        </AuthProvider>
      );
      await Promise.resolve();
    });

    expect(observedCallbacks.length).toBeGreaterThanOrEqual(2);
    const first = observedCallbacks[0];
    const last = observedCallbacks[observedCallbacks.length - 1];
    expect(first.login).toBe(last.login);
    expect(first.logout).toBe(last.logout);
    expect(first.checkAuth).toBe(last.checkAuth);
  });

  it('OfflineSyncProvider triggers background RUM telemetry flush when AppState transitions to background', async () => {
    const flushSpy = jest
      .spyOn(observability, 'flushMobileTelemetry')
      .mockResolvedValue(true);

    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_evt, cb) => {
      appStateListener = cb as any;
      return { remove: jest.fn() } as any;
    });

    function SyncProbe() {
      const sync = useOfflineSync();
      return <>{sync.pendingCount}</>;
    }

    render(
      <AuthProvider>
        <OfflineSyncProvider>
          <SyncProbe />
        </OfflineSyncProvider>
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      appStateListener?.('background');
      await Promise.resolve();
    });

    expect(flushSpy).toHaveBeenCalledTimes(1);
  });
});
