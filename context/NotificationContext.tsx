import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AppState } from 'react-native';
import { Audio } from 'expo-av';
import { useRouter } from 'expo-router';
import api from '../services/api';
import { useAuth } from './AuthContext';
import {
  addNotificationResponseListener,
  getStoredPushPreferenceRaw,
  isNativePushSupported,
  registerDeviceForPushNotifications,
  requestNotificationPermissions,
  setPushNotificationPreference,
  syncPushPreferenceToServer,
  unregisterDeviceForPushNotifications,
} from '../services/notifications.service';

interface Notification {
  _id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  link?: string;
  metadata?: any;
}

export interface SetPushEnabledResult {
  ok: boolean;
  enabled: boolean;
  reason?: 'permission_denied' | 'error';
  error?: string;
}

interface NotificationContextType {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  pushEnabled: boolean;
  updatingPush: boolean;
  setPushEnabled: (enabled: boolean) => Promise<SetPushEnabledResult>;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

// Professional Ping Sound
const NOTIF_SOUND_URL = 'https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3';

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [pushEnabled, setPushEnabledState] = useState(true);
  const [updatingPush, setUpdatingPush] = useState(false);
  const { isAuthenticated, user } = useAuth();
  const router = useRouter();
  const soundRef = useRef<Audio.Sound | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const isInitialLoad = useRef(true);
  const appState = useRef(AppState.currentState);
  const pushRegisteredRef = useRef(false);
  const pushEnabledRef = useRef(true);
  pushEnabledRef.current = pushEnabled;
  const lastSignatureRef = useRef<string>('');

  const loadSound = async () => {
    try {
      if (soundRef.current) return;
      await Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });
      const { sound } = await Audio.Sound.createAsync({ uri: NOTIF_SOUND_URL });
      soundRef.current = sound;
    } catch {
      // Optional audio cue; fail silently when offline or restricted
    }
  };

  const playNotificationSound = async () => {
    try {
      if (soundRef.current) {
        await soundRef.current.replayAsync();
      } else {
        await loadSound();
        await (soundRef.current as any)?.playAsync();
      }
    } catch {
      // Ignore playback errors cleanly
    }
  };

  const fetchNotifications = useCallback(async (isSilent = false) => {
    if (!isAuthenticated) return;
    
    // Skip polling if app is in background
    if (isSilent && appState.current !== 'active') return;

    if (!isSilent) setLoading(true);
    try {
      const res = await api.get('/notifications');
      const responseData = res.data?.success ? res.data.data : res.data;
      
      if (responseData && responseData.notifications) {
        const newNotifs: Notification[] = responseData.notifications;
        const newCount: number = responseData.unreadCount || 0;
        
        // 🔔 Intelligent ID Detection
        const currentIds = newNotifs.map(n => n._id);
        const hasNewArrival = currentIds.some(id => !knownIdsRef.current.has(id));

        if (!isInitialLoad.current && hasNewArrival && newCount > 0 && pushEnabledRef.current) {
          playNotificationSound();
        }
        
        // Explicitly sort newest first
        const sortedNotifs = [...newNotifs].sort((a, b) => 
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        const signature = `${sortedNotifs.length}|${newCount}|${sortedNotifs.slice(0, 10).map((n) => `${n._id}:${n.isRead ? 1 : 0}`).join(',')}`;
        if (signature !== lastSignatureRef.current) {
          lastSignatureRef.current = signature;
          setNotifications(sortedNotifs);
          setUnreadCount(newCount);
        }
        knownIdsRef.current = new Set(currentIds);
        isInitialLoad.current = false;
      }
    } catch (error: any) {
      console.warn('[Notifications] Polling failed:', error.message);
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [isAuthenticated]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await api.put(`/notifications/${id}/read`);
      setNotifications(prev => 
        prev.map(n => n._id === id ? { ...n, isRead: true } : n)
      );
      setUnreadCount(prev => Math.max(0, prev - 1));
      lastSignatureRef.current = '';
    } catch (error) {
      console.warn('Failed to mark notification as read', error);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    try {
      await api.put('/notifications/read-all');
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
      lastSignatureRef.current = '';
    } catch (error) {
      console.warn('Failed to mark all as read', error);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getStoredPushPreferenceRaw().then((raw) => {
      if (!active) return;
      if (raw !== null) {
        setPushEnabledState(raw === 'true');
      } else if (typeof user?.notifications?.push === 'boolean') {
        setPushEnabledState(user.notifications.push);
      } else {
        setPushEnabledState(true);
      }
    });
    return () => {
      active = false;
    };
  }, [user?._id, user?.notifications?.push]);

  const setPushEnabled = useCallback(async (enabled: boolean): Promise<SetPushEnabledResult> => {
    setUpdatingPush(true);
    try {
      if (enabled) {
        if (isNativePushSupported()) {
          const granted = await requestNotificationPermissions();
          if (!granted) {
            setPushEnabledState(false);
            await setPushNotificationPreference(false);
            return { ok: false, enabled: false, reason: 'permission_denied' };
          }
        }
        setPushEnabledState(true);
        await setPushNotificationPreference(true);
        await Promise.allSettled([
          isAuthenticated ? syncPushPreferenceToServer(true) : Promise.resolve(true),
          isAuthenticated ? registerDeviceForPushNotifications() : Promise.resolve(null),
        ]);
        if (isAuthenticated && isNativePushSupported()) {
          pushRegisteredRef.current = true;
        }
        return { ok: true, enabled: true };
      }

      setPushEnabledState(false);
      pushRegisteredRef.current = false;
      await setPushNotificationPreference(false);
      await Promise.allSettled([
        unregisterDeviceForPushNotifications(),
        isAuthenticated ? syncPushPreferenceToServer(false) : Promise.resolve(true),
      ]);
      return { ok: true, enabled: false };
    } catch (err: any) {
      return { ok: false, enabled: pushEnabledRef.current, reason: 'error', error: err?.message || 'Failed to update push notification preference' };
    } finally {
      setUpdatingPush(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
        if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
            fetchNotifications(true);
        }
        appState.current = nextAppState;
    });

    if (isAuthenticated) {
      if (pushEnabled) {
        if (!pushRegisteredRef.current) {
          pushRegisteredRef.current = true;
          registerDeviceForPushNotifications().catch(() => {});
        }
      } else {
        pushRegisteredRef.current = false;
      }

      const responseSub = addNotificationResponseListener((data) => {
        try {
          if (typeof data?.link === 'string' && data.link.startsWith('/')) {
            router.push(data.link as any);
          } else if (data?.entityType && data?.entityId) {
            const type = String(data.entityType).toLowerCase();
            const map: Record<string, string> = {
              lead: '/lead-detail',
              deal: '/deal-detail',
              contact: '/contact-detail',
              project: '/project-detail',
              inventory: '/inventory-detail',
              company: '/company-detail',
              activity: '/outcome',
            };
            const pathname = map[type];
            if (type === 'activity') {
              router.push(`/activity/${String(data.entityId)}` as any);
            } else if (pathname) {
              router.push({ pathname: pathname as any, params: { id: String(data.entityId) } });
            }
          }
        } catch {
          // Ignore invalid navigation payload
        }
      });

      fetchNotifications();
      // Active-only 60s refresh interval (plus immediate sync on foreground resume)
      const interval = setInterval(() => {
        if (appState.current === 'active') {
          fetchNotifications(true);
        }
      }, 60000);

      return () => {
        subscription.remove();
        responseSub.remove();
        clearInterval(interval);
        if (soundRef.current) {
            soundRef.current.unloadAsync().catch(() => {});
            soundRef.current = null;
        }
      };
    } else {
        pushRegisteredRef.current = false;
        lastSignatureRef.current = '';
        setNotifications([]);
        setUnreadCount(0);
        knownIdsRef.current = new Set();
        isInitialLoad.current = true;
        return () => subscription.remove();
    }
  }, [isAuthenticated, pushEnabled, fetchNotifications, router]);

  const contextValue = useMemo(() => ({
    notifications,
    unreadCount,
    loading,
    pushEnabled,
    updatingPush,
    setPushEnabled,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
  }), [notifications, unreadCount, loading, pushEnabled, updatingPush, setPushEnabled, fetchNotifications, markAsRead, markAllAsRead]);

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotificationsOptional = () => useContext(NotificationContext);

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within a NotificationProvider');
  return context;
};
