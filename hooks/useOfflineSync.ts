import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useAuth } from '../context/AuthContext';
import { flushOfflineQueue, getOfflineQueue } from '../services/offlineQueue.service';

export interface OfflineSyncState {
  isConnected: boolean | null;
  pendingCount: number;
  conflictCount: number;
  failedCount: number;
  isSyncing: boolean;
  syncNow: () => Promise<void>;
  refreshQueueStats: () => Promise<void>;
}

export function useOfflineSync(): OfflineSyncState {
  const { isAuthenticated } = useAuth();
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const wasConnectedRef = useRef<boolean | null>(null);
  const isMountedRef = useRef(true);

  const refreshQueueStats = useCallback(async () => {
    const queue = await getOfflineQueue();
    if (!isMountedRef.current) return;
    setPendingCount(queue.filter((q) => q.status === 'pending').length);
    setConflictCount(queue.filter((q) => q.status === 'conflict').length);
    setFailedCount(queue.filter((q) => q.status === 'failed').length);
  }, []);

  const syncNow = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsSyncing(true);
    try {
      await flushOfflineQueue();
      await refreshQueueStats();
    } finally {
      if (isMountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, [isAuthenticated, refreshQueueStats]);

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
      }
    };

    const unsubscribe = NetInfo.addEventListener(handleState);
    NetInfo.fetch().then(handleState).catch(() => {});

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && isAuthenticated) {
        NetInfo.fetch().then(handleState).catch(() => {});
      }
    });

    return () => {
      isMountedRef.current = false;
      unsubscribe();
      appSub.remove();
    };
  }, [isAuthenticated, refreshQueueStats, syncNow]);

  return {
    isConnected,
    pendingCount,
    conflictCount,
    failedCount,
    isSyncing,
    syncNow,
    refreshQueueStats,
  };
}
