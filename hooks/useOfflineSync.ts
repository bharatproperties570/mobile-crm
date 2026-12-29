import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useAuth } from '../context/AuthContext';
import { flushMobileTelemetry } from '../services/observability.service';
import {
  clearConflictOfflineMutations,
  flushOfflineQueue,
  getLastOfflineMigrationStatus,
  getOfflineQueue,
  MAX_OFFLINE_QUEUE_SIZE,
  OfflineFlushSummary,
  OfflineMigrationStatus,
} from '../services/offlineQueue.service';

export interface OfflineSyncState {
  isConnected: boolean | null;
  pendingCount: number;
  conflictCount: number;
  failedCount: number;
  isSyncing: boolean;
  migrationStatus: OfflineMigrationStatus['status'];
  migrationError: string | null;
  capacityExceeded: boolean;
  syncNow: () => Promise<OfflineFlushSummary | null>;
  refreshQueueStats: () => Promise<void>;
  clearConflicts: () => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncState | null>(null);

function useOfflineSyncEngine(): OfflineSyncState {
  const { isAuthenticated } = useAuth();
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState<OfflineMigrationStatus['status']>('idle');
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [capacityExceeded, setCapacityExceeded] = useState(false);

  const wasConnectedRef = useRef<boolean | null>(null);
  const isMountedRef = useRef(true);

  const refreshQueueStats = useCallback(async () => {
    try {
      const queue = await getOfflineQueue();
      if (!isMountedRef.current) return;
      const mig = getLastOfflineMigrationStatus();
      setMigrationStatus(mig.status);
      setMigrationError(mig.error || null);
      setCapacityExceeded(mig.capacityExceeded || queue.length > MAX_OFFLINE_QUEUE_SIZE);
      setPendingCount(queue.filter((q) => q.status === 'pending' || q.status === 'syncing').length);
      setConflictCount(queue.filter((q) => q.status === 'conflict').length);
      setFailedCount(queue.filter((q) => q.status === 'failed').length);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      const mig = getLastOfflineMigrationStatus();
      setMigrationStatus(mig.status === 'idle' ? 'blocked' : mig.status);
      setCapacityExceeded(mig.capacityExceeded);
      setMigrationError(err?.message || mig.error || 'Offline queue migration failed');
    }
  }, []);

  const syncNow = useCallback(async (): Promise<OfflineFlushSummary | null> => {
    if (!isAuthenticated) return null;
    setIsSyncing(true);
    try {
      const summary = await flushOfflineQueue();
      await refreshQueueStats();
      return summary;
    } catch (err: any) {
      if (isMountedRef.current) {
        const mig = getLastOfflineMigrationStatus();
        setMigrationStatus(mig.status === 'idle' ? 'blocked' : mig.status);
        setCapacityExceeded(mig.capacityExceeded);
        setMigrationError(err?.message || mig.error || 'Offline queue sync failed');
      }
      return null;
    } finally {
      if (isMountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, [isAuthenticated, refreshQueueStats]);

  const clearConflicts = useCallback(async () => {
    await clearConflictOfflineMutations();
    await refreshQueueStats();
  }, [refreshQueueStats]);

  useEffect(() => {
    isMountedRef.current = true;
    refreshQueueStats();

    const handleState = async (state: NetInfoState) => {
      if (!isMountedRef.current) return;
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      const prev = wasConnectedRef.current;
      wasConnectedRef.current = connected;
      setIsConnected(connected);

      if (connected && isAuthenticated && prev !== true) {
        await syncNow();
        void flushMobileTelemetry(undefined, { platform: Platform.OS });
      }
    };

    const unsubscribe = NetInfo.addEventListener(handleState);
    NetInfo.fetch().then(handleState).catch(() => {});

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isAuthenticated) {
        NetInfo.fetch().then(handleState).catch(() => {});
      } else if (nextState === 'background') {
        void flushMobileTelemetry(undefined, { platform: Platform.OS });
      }
    });

    return () => {
      isMountedRef.current = false;
      unsubscribe();
      appSub.remove();
    };
  }, [isAuthenticated, refreshQueueStats, syncNow]);

  return useMemo(() => ({
    isConnected,
    pendingCount,
    conflictCount,
    failedCount,
    isSyncing,
    migrationStatus,
    migrationError,
    capacityExceeded,
    syncNow,
    refreshQueueStats,
    clearConflicts,
  }), [
    isConnected,
    pendingCount,
    conflictCount,
    failedCount,
    isSyncing,
    migrationStatus,
    migrationError,
    capacityExceeded,
    syncNow,
    refreshQueueStats,
    clearConflicts,
  ]);
}

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const value = useOfflineSyncEngine();
  return React.createElement(OfflineSyncContext.Provider, { value }, children);
}

export function useOfflineSync(): OfflineSyncState {
  const shared = useContext(OfflineSyncContext);
  if (shared) return shared;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useOfflineSyncEngine();
}
