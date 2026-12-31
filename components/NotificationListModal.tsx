import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNotifications } from '@/context/NotificationContext';
import { useTheme } from '@/context/ThemeContext';
import { useRouter } from 'expo-router';
import {
  classifyNotificationCategory,
  extractNotificationPresentation,
  formatNotificationTime,
  resolveMobileNotificationRoute,
} from '@/utils/notificationFormat';

interface NotificationListModalProps {
  visible: boolean;
  onClose: () => void;
}

type FilterKey = 'all' | 'unread' | 'match' | 'reminder';

const CATEGORY_VISUALS = {
  match: { icon: 'flash', color: '#10B981', tint: 'rgba(16, 185, 129, 0.14)' },
  reminder: { icon: 'time', color: '#F59E0B', tint: 'rgba(245, 158, 11, 0.14)' },
  messaging: { icon: 'logo-whatsapp', color: '#22C55E', tint: 'rgba(34, 197, 94, 0.14)' },
  alert: { icon: 'warning', color: '#EF4444', tint: 'rgba(239, 68, 68, 0.14)' },
  lead_deal: { icon: 'person-add', color: '#3B82F6', tint: 'rgba(59, 130, 246, 0.14)' },
  system: { icon: 'notifications', color: '#6366F1', tint: 'rgba(99, 102, 241, 0.14)' },
} as const;

export const NotificationListModal: React.FC<NotificationListModalProps> = ({ visible, onClose }) => {
  const { notifications, loading, markAsRead, markAllAsRead, unreadCount } = useNotifications();
  const { theme, isDarkMode } = useTheme() as any;
  const router = useRouter();
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');

  const isDark = Boolean(isDarkMode);
  const surfaceBg = theme?.card || (isDark ? '#141B2D' : '#FFFFFF');
  const subtleBg = theme?.background || (isDark ? '#0D1321' : '#F8FAFC');
  const borderCol = theme?.border || (isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0');
  const primaryColor = theme?.primary || '#2563EB';
  const textMain = theme?.text || (isDark ? '#F8FAFC' : '#0F172A');
  const textSec = theme?.textSecondary || (isDark ? '#CBD5E1' : '#334155');
  const textMuted = theme?.textMuted || theme?.textLight || (isDark ? '#94A3B8' : '#64748B');
  const chipBg = isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9';

  const counts = useMemo(() => {
    let unread = 0;
    let match = 0;
    let reminder = 0;
    for (const n of notifications) {
      if (!n.isRead) unread++;
      const cat = classifyNotificationCategory(n);
      if (cat === 'match') match++;
      else if (cat === 'reminder') reminder++;
    }
    return { all: notifications.length, unread, match, reminder };
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n: any) => {
      if (activeFilter === 'unread') return !n.isRead;
      if (activeFilter === 'match') return classifyNotificationCategory(n) === 'match';
      if (activeFilter === 'reminder') return classifyNotificationCategory(n) === 'reminder';
      return true;
    });
  }, [notifications, activeFilter]);

  const handleNotificationPress = (notification: any) => {
    markAsRead(notification._id);
    onClose();
    const target = resolveMobileNotificationRoute(notification);
    if (target) {
      if (target.params) {
        router.push({ pathname: target.pathname as any, params: target.params });
      } else {
        router.push(target.pathname as any);
      }
    }
  };

  const navigateEntityChip = (pathname: string, id: string, notification: any) => {
    if (!notification.isRead) {
      markAsRead(notification._id);
    }
    onClose();
    router.push({ pathname: pathname as any, params: { id } });
  };

  const filterOptions: { key: FilterKey; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'unread', label: 'Unread', count: counts.unread },
    { key: 'match', label: 'Matches', count: counts.match },
    { key: 'reminder', label: 'Alerts', count: counts.reminder },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <View style={styles.container}>
          <Pressable
            style={[styles.content, { backgroundColor: surfaceBg, borderColor: borderCol }]}
            onPress={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <Text style={[styles.title, { color: textMain }]}>Intelligence Center</Text>
                {unreadCount > 0 && (
                  <View style={[styles.badge, { backgroundColor: primaryColor }]}>
                    <Text style={styles.badgeText}>{unreadCount}</Text>
                  </View>
                )}
              </View>
              <TouchableOpacity onPress={markAllAsRead} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={{ color: primaryColor, fontWeight: '700', fontSize: 13 }}>Clear All</Text>
              </TouchableOpacity>
            </View>

            {/* Filter Pills */}
            <View style={[styles.filterRow, { backgroundColor: subtleBg, borderColor: borderCol }]}>
              {filterOptions.map((opt) => {
                const selected = activeFilter === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setActiveFilter(opt.key)}
                    style={[
                      styles.filterPill,
                      selected && { backgroundColor: primaryColor },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: selected ? '#FFFFFF' : textMuted },
                      ]}
                    >
                      {opt.label}{opt.count > 0 ? ` (${opt.count})` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Content */}
            {loading && notifications.length === 0 ? (
              <View style={{ flex: 1, justifyContent: 'center' }}>
                <ActivityIndicator size="large" color={primaryColor} />
              </View>
            ) : filteredNotifications.length === 0 ? (
              <View style={styles.emptyContainer}>
                <View style={[styles.emptyIconCircle, { backgroundColor: subtleBg }]}>
                  <Ionicons name="notifications-off-outline" size={30} color={textMuted} />
                </View>
                <Text style={[styles.emptyText, { color: textMuted }]}>
                  {activeFilter === 'all'
                    ? 'System clean. No new alerts.'
                    : `No ${activeFilter} notifications right now.`}
                </Text>
              </View>
            ) : (
              <FlatList
                data={filteredNotifications}
                keyExtractor={(item) => item._id}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 16 }}
                renderItem={({ item }) => {
                  const info = extractNotificationPresentation(item);
                  const visual = CATEGORY_VISUALS[info.category] || CATEGORY_VISUALS.system;
                  const matchBadgeBg =
                    (info.matchPercent || 0) >= 85
                      ? 'rgba(16, 185, 129, 0.16)'
                      : (info.matchPercent || 0) >= 70
                        ? 'rgba(37, 99, 235, 0.14)'
                        : 'rgba(245, 158, 11, 0.16)';
                  const matchBadgeText =
                    (info.matchPercent || 0) >= 85
                      ? '#059669'
                      : (info.matchPercent || 0) >= 70
                        ? primaryColor
                        : '#D97706';

                  return (
                    <TouchableOpacity
                      style={[
                        styles.notificationCard,
                        {
                          backgroundColor: item.isRead ? surfaceBg : (isDark ? 'rgba(59, 130, 246, 0.10)' : 'rgba(37, 99, 235, 0.045)'),
                          borderColor: borderCol,
                          borderLeftColor: item.isRead ? borderCol : primaryColor,
                        },
                      ]}
                      onPress={() => handleNotificationPress(item)}
                      activeOpacity={0.78}
                    >
                      <View style={[styles.iconBox, { backgroundColor: visual.tint }]}>
                        <Ionicons name={visual.icon as any} size={18} color={visual.color} />
                      </View>

                      <View style={styles.notificationContent}>
                        <View style={styles.notifHeaderRow}>
                          <Text
                            style={[
                              styles.notificationTitle,
                              { color: textMain },
                              !item.isRead && { fontWeight: '800' },
                            ]}
                            numberOfLines={1}
                          >
                            {info.cleanTitle}
                          </Text>

                          <View style={styles.headerMetaRight}>
                            {info.matchPercent != null && (
                              <View style={[styles.matchPill, { backgroundColor: matchBadgeBg }]}>
                                <Text style={[styles.matchPillText, { color: matchBadgeText }]}>
                                  {info.matchPercent}% Match
                                </Text>
                              </View>
                            )}
                            {!item.isRead && <View style={[styles.unreadDot, { backgroundColor: primaryColor }]} />}
                          </View>
                        </View>

                        <Text style={[styles.notificationMessage, { color: textSec }]} numberOfLines={2}>
                          {info.cleanMessage}
                        </Text>

                        {(info.leadName || info.leadMobile || info.dealSummary) ? (
                          <View style={styles.contextRow}>
                            {(info.leadName || info.leadMobile) ? (
                              <TouchableOpacity
                                style={[styles.contextChip, { backgroundColor: chipBg, borderColor: borderCol }]}
                                onPress={() => {
                                  if (info.leadId) navigateEntityChip('/lead-detail', info.leadId, item);
                                  else handleNotificationPress(item);
                                }}
                              >
                                <Ionicons name="person-outline" size={11} color={primaryColor} />
                                <Text style={[styles.contextChipText, { color: textMain }]} numberOfLines={1}>
                                  {info.leadName || 'Lead'}
                                  {info.leadMobile ? ` · ${info.leadMobile}` : ''}
                                </Text>
                              </TouchableOpacity>
                            ) : null}

                            {info.dealSummary ? (
                              <TouchableOpacity
                                style={[styles.contextChip, { backgroundColor: chipBg, borderColor: borderCol }]}
                                onPress={() => {
                                  if (info.dealId) navigateEntityChip('/deal-detail', info.dealId, item);
                                  else handleNotificationPress(item);
                                }}
                              >
                                <Ionicons name="business-outline" size={11} color="#10B981" />
                                <Text style={[styles.contextChipText, { color: textMain }]} numberOfLines={1}>
                                  {info.dealSummary}
                                  {info.extraCount > 0 ? ` (+${info.extraCount})` : ''}
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}

                        <View style={styles.footerRow}>
                          <Ionicons name="time-outline" size={11} color={textMuted} />
                          <Text style={[styles.notificationTime, { color: textMuted }]}>
                            {formatNotificationTime(item.createdAt)}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                }}
              />
            )}

            <TouchableOpacity style={[styles.closeBtn, { backgroundColor: primaryColor }]} onPress={onClose}>
              <Text style={styles.closeBtnText}>CLOSE CONSOLE</Text>
            </TouchableOpacity>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'flex-end',
  },
  container: {
    height: '82%',
  },
  content: {
    flex: 1,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 22,
    borderWidth: 1,
    elevation: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    minWidth: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  filterRow: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    marginBottom: 14,
    gap: 4,
  },
  filterPill: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  notificationCard: {
    flexDirection: 'row',
    gap: 11,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 3.5,
    marginBottom: 10,
    alignItems: 'flex-start',
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 1,
  },
  notificationContent: {
    flex: 1,
  },
  notifHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  headerMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  notificationTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  matchPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  matchPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  notificationMessage: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 7,
  },
  contextRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  contextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
    maxWidth: '100%',
  },
  contextChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notificationTime: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  closeBtn: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 4,
  },
  closeBtnText: {
    color: '#fff',
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
});
