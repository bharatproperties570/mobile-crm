import React, { useState, useEffect, useCallback, memo, useMemo, useRef } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity,
    ActivityIndicator, RefreshControl, TextInput, Alert, Vibration, Linking, Modal, Pressable, Animated, StatusBar, ScrollView, DeviceEventEmitter
} from "react-native";
import { SyncEvents } from "@/utils/sync-events";
import { FlashList } from "@shopify/flash-list";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Audio } from 'expo-av';
import { getActivities, Activity, deleteActivity, updateActivity } from "@/services/activities.service";
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Swipeable } from "react-native-gesture-handler";
import { useUsers } from "@/context/UserContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { applyOptimisticSwrPatch, applyOptimisticSwrRemove, usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { buildRecordingAudioSource, extractActivityRecordingUrl } from "@/utils/callAudio";
import ListSkeleton from "@/components/common/ListSkeleton";
import HeroSearchBar from "@/components/common/HeroSearchBar";
import HeaderAddIcon from "@/components/common/HeaderAddIcon";
import { GlidingTabIndicator, OriginAwareSheet, SkeletonHandoff, TabLayoutRect } from "@/components/common/MotionPrimitives";
import { triggerHaptic } from "@/utils/haptics";
import ActivityFilterModal from "@/components/filter/ActivityFilterModal";
import { ActiveFilterChipsBar } from "@/components/filter/EnterpriseFilterPrimitives";
import {
    ACTIVITY_FILTER_CHIP_LABELS,
    ACTIVITY_SORT_OPTIONS,
    ActivityFilters,
    ActivitySortOption,
    DEFAULT_ACTIVITY_SORT,
    DRAWER_OMNICHANNEL_TYPES,
    EMPTY_ACTIVITY_FILTERS,
    buildActivityApiParams,
    countActiveActivityFilters,
    formatActivityFilterChipValue,
    normalizeActivityTypeKey,
    sanitizeActivityFilters,
} from "@/utils/activityFilterUtils";
import { buildGenericFilterChips } from "@/utils/filterOptionHelpers";
import { summarizeSiteVisitStops } from "@/utils/siteVisitSummary";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { usePermissions } from "@/hooks/usePermissions";
import { getFieldCommandSummary, MobileFieldSummaryPayload } from "@/services/rentalField.service";

const TYPE_META_LIGHT: Record<string, { color: string; icon: string; emoji: string }> = {
    "Call": { color: "#2563EB", icon: "call-outline", emoji: "📞" },
    "Call Back": { color: "#3B82F6", icon: "call-outline", emoji: "📲" },
    "Email": { color: "#0EA5E9", icon: "mail-outline", emoji: "✉️" },
    "Meeting": { color: "#7C3AED", icon: "people-outline", emoji: "🤝" },
    "Site Visit": { color: "#059669", icon: "map-outline", emoji: "🏠" },
    "Task": { color: "#D97706", icon: "checkbox-outline", emoji: "✅" },
    "Feedback": { color: "#EC4899", icon: "chatbubble-ellipses-outline", emoji: "💬" },
    "Follow Up": { color: "#6366F1", icon: "repeat-outline", emoji: "🔁" },
    "Note": { color: "#64748B", icon: "document-text-outline", emoji: "📝" },
    "WhatsApp": { color: "#16A34A", icon: "logo-whatsapp", emoji: "💬" },
    "Marketing": { color: "#DB2777", icon: "megaphone-outline", emoji: "📣" },
    "Social Post": { color: "#9333EA", icon: "share-social-outline", emoji: "📱" },
    "System Event": { color: "#475569", icon: "hardware-chip-outline", emoji: "⚙️" },
    "System": { color: "#475569", icon: "hardware-chip-outline", emoji: "⚙️" },
    "Status Change": { color: "#0284C7", icon: "git-compare-outline", emoji: "🔄" },
    "Portal Syndication": { color: "#0D9488", icon: "globe-outline", emoji: "🌐" },
    "Messaging": { color: "#0284C7", icon: "chatbubbles-outline", emoji: "💬" },
    "SMS": { color: "#0284C7", icon: "chatbox-outline", emoji: "💬" },
    "Property Inspection": { color: "#0F766E", icon: "clipboard-outline", emoji: "📋" },
    "Handover": { color: "#0284C7", icon: "key-outline", emoji: "🔑" },
    "Maintenance Visit": { color: "#D97706", icon: "construct-outline", emoji: "🛠️" },
    "Lease Renewal": { color: "#7C3AED", icon: "document-attach-outline", emoji: "📄" },
};

const TYPE_META_DARK: Record<string, { color: string; icon: string; emoji: string }> = {
    "Call": { color: "#60A5FA", icon: "call-outline", emoji: "📞" },
    "Call Back": { color: "#60A5FA", icon: "call-outline", emoji: "📲" },
    "Email": { color: "#38BDF8", icon: "mail-outline", emoji: "✉️" },
    "Meeting": { color: "#A78BFA", icon: "people-outline", emoji: "🤝" },
    "Site Visit": { color: "#34D399", icon: "map-outline", emoji: "🏠" },
    "Task": { color: "#FBBF24", icon: "checkbox-outline", emoji: "✅" },
    "Feedback": { color: "#F472B6", icon: "chatbubble-ellipses-outline", emoji: "💬" },
    "Follow Up": { color: "#818CF8", icon: "repeat-outline", emoji: "🔁" },
    "Note": { color: "#94A3B8", icon: "document-text-outline", emoji: "📝" },
    "WhatsApp": { color: "#4ADE80", icon: "logo-whatsapp", emoji: "💬" },
    "Marketing": { color: "#F472B6", icon: "megaphone-outline", emoji: "📣" },
    "Social Post": { color: "#C084FC", icon: "share-social-outline", emoji: "📱" },
    "System Event": { color: "#94A3B8", icon: "hardware-chip-outline", emoji: "⚙️" },
    "System": { color: "#94A3B8", icon: "hardware-chip-outline", emoji: "⚙️" },
    "Status Change": { color: "#38BDF8", icon: "git-compare-outline", emoji: "🔄" },
    "Portal Syndication": { color: "#2DD4BF", icon: "globe-outline", emoji: "🌐" },
    "Messaging": { color: "#38BDF8", icon: "chatbubbles-outline", emoji: "💬" },
    "SMS": { color: "#38BDF8", icon: "chatbox-outline", emoji: "💬" },
    "Property Inspection": { color: "#2DD4BF", icon: "clipboard-outline", emoji: "📋" },
    "Handover": { color: "#38BDF8", icon: "key-outline", emoji: "🔑" },
    "Maintenance Visit": { color: "#FBBF24", icon: "construct-outline", emoji: "🛠️" },
    "Lease Renewal": { color: "#C084FC", icon: "document-attach-outline", emoji: "📄" },
};

const STATUS_COLORS_LIGHT: Record<string, { bg: string; text: string; border: string }> = {
    "Pending": { bg: "#FEF3C7", text: "#92400E", border: "#FDE68A" },
    "Upcoming": { bg: "#DBEAFE", text: "#1D4ED8", border: "#BFDBFE" },
    "In Progress": { bg: "#DBEAFE", text: "#1E40AF", border: "#BFDBFE" },
    "Completed": { bg: "#D1FAE5", text: "#065F46", border: "#A7F3D0" },
    "Deferred": { bg: "#F1F5F9", text: "#475569", border: "#E2E8F0" },
    "Overdue": { bg: "#FEE2E2", text: "#991B1B", border: "#FECACA" },
    "Sent": { bg: "#E0F2FE", text: "#0369A1", border: "#BAE6FD" },
    "Failed": { bg: "#FEE2E2", text: "#B91C1C", border: "#FECACA" },
};

const STATUS_COLORS_DARK: Record<string, { bg: string; text: string; border: string }> = {
    "Pending": { bg: "rgba(245, 158, 11, 0.16)", text: "#FBBF24", border: "rgba(251, 191, 36, 0.30)" },
    "Upcoming": { bg: "rgba(59, 130, 246, 0.18)", text: "#60A5FA", border: "rgba(96, 165, 250, 0.30)" },
    "In Progress": { bg: "rgba(59, 130, 246, 0.18)", text: "#60A5FA", border: "rgba(96, 165, 250, 0.30)" },
    "Completed": { bg: "rgba(16, 185, 129, 0.16)", text: "#34D399", border: "rgba(52, 211, 153, 0.30)" },
    "Deferred": { bg: "rgba(148, 163, 184, 0.14)", text: "#94A3B8", border: "rgba(148, 163, 184, 0.25)" },
    "Overdue": { bg: "rgba(239, 68, 68, 0.18)", text: "#F87171", border: "rgba(248, 113, 113, 0.35)" },
    "Sent": { bg: "rgba(14, 165, 233, 0.18)", text: "#38BDF8", border: "rgba(56, 189, 248, 0.30)" },
    "Failed": { bg: "rgba(239, 68, 68, 0.18)", text: "#F87171", border: "rgba(248, 113, 113, 0.35)" },
};

const PRIORITY_META: Record<string, { color: string; emoji: string }> = {
    "High": { color: "#EF4444", emoji: "🔴" },
    "Normal": { color: "#F59E0B", emoji: "🟡" },
    "Low": { color: "#10B981", emoji: "🟢" },
};

const TYPE_TABS = ["All", "Feedback", "Call", "Site Visit", "Meeting", "Task", "Property Inspection", "Handover", "Maintenance Visit", "Lease Renewal", "Follow Up", "Email"];
const STATUS_TABS = ["Pending", "Today", "Overdue", "Completed", "All"];

const ActivityCard = memo(({ item, onPress, onPressEntity, onDelete, onEdit, onReschedule, onComplete, onPlayAudio, isPlaying, onCall, onWhatsApp, findUser, onSwipeWillOpen }: {
    item: Activity;
    onPress: (item: Activity) => void;
    onPressEntity?: (item: Activity) => void;
    onDelete: (id: string) => void;
    onEdit: (id: string | undefined) => void;
    onReschedule: (item: Activity) => void;
    onComplete: (item: Activity) => void;
    onPlayAudio: (id: string, url: string) => void;
    isPlaying: boolean;
    onCall: (mobile: string, item: Activity) => void;
    onWhatsApp: (mobile: string) => void;
    findUser: (id: string) => any;
    onSwipeWillOpen?: (ref: any) => void;
}) => {
    const cardThemeCtx = useTheme() as any;
    const cardTheme = cardThemeCtx.theme;
    const cardAccents = resolveThemeAccents(cardThemeCtx);
    const { findTeam } = useUsers();
    const darkModeActive = cardAccents.isDark;
    const cBg = darkModeActive ? (cardTheme.card || '#181818') : '#FFFFFF';
    const cBorder = darkModeActive ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const cSubBg = darkModeActive ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
    const cText = darkModeActive ? (cardTheme.text || '#FFFFFF') : '#0F172A';
    const cSecondary = darkModeActive ? (cardTheme.textSecondary || '#CBD5E1') : (cardTheme.textSecondary || '#475569');
    const cMuted = darkModeActive ? (cardTheme.textMuted || cardTheme.textLight || '#94A3B8') : (cardTheme.textMuted || cardTheme.textLight || '#64748B');
    const cAccent = cardAccents.primary;
    const swipeableRef = useRef<any>(null);

    const cardAccent = cardAccents.primary;
    const metaMap = darkModeActive ? TYPE_META_DARK : TYPE_META_LIGHT;
    const meta = metaMap[item.type] || { color: darkModeActive ? "#94A3B8" : "#64748B", icon: "list-outline", emoji: "📌" };
    const statusStyle = darkModeActive
        ? (STATUS_COLORS_DARK[item.status] || { bg: "rgba(148, 163, 184, 0.14)", text: "#94A3B8", border: "rgba(148, 163, 184, 0.25)" })
        : (STATUS_COLORS_LIGHT[item.status] || { bg: "#F1F5F9", text: "#475569", border: "#E2E8F0" });
    const priorityMeta = PRIORITY_META[item.priority] || PRIORITY_META["Normal"];
    const dueDate = item.dueDate ? new Date(item.dueDate) : null;
    const isValidDueDate = dueDate && !isNaN(dueDate.getTime());
    const isToday = isValidDueDate ? dueDate!.toDateString() === new Date().toDateString() : false;
    const isOverdue = isValidDueDate ? (dueDate! < new Date() && item.status !== "Completed") : false;
    const related = (item as any).relatedTo?.[0];
    const relatedName = related?.name || (item as any).entityName || "";
    const relatedMobile = related?.mobile || "";

    const assignedName = useMemo(() => {
        const performedBy = (item as any).performedBy;
        if (performedBy && typeof performedBy === 'string' &&
            performedBy !== "System" &&
            performedBy !== "Bharat Properties") {
            const resolvedActor = resolveDisplayValue(performedBy, { findUser, findTeam, fallback: "" });
            if (resolvedActor && resolvedActor !== "Bharat Properties") return resolvedActor;
        }

        const assigned = item.assignedTo;
        if (assigned) {
            const resolvedAssigned = resolveDisplayValue(assigned, { findUser, findTeam, fallback: "" });
            if (resolvedAssigned && resolvedAssigned !== "Bharat Properties") return resolvedAssigned;
        }

        const creator = (item as any).createdBy || (item as any).creator || (item as any).user || (item as any).author;
        if (creator) {
            const resolvedCreator = resolveDisplayValue(creator, { findUser, findTeam, fallback: "" });
            if (resolvedCreator) return resolvedCreator;
        }

        return "Unassigned";
    }, [item.assignedTo, (item as any).createdBy, (item as any).creator, (item as any).user, (item as any).author, (item as any).performedBy, findUser, findTeam]);

    const teamBadgeLabel = useMemo(() => {
        const rawTeam = (item.assignedTo as any)?.team || (item as any).team;
        if (!rawTeam) return "";
        const resolved = resolveDisplayValue(rawTeam, { findTeam, findUser, fallback: "" });
        return resolved ? resolved.substring(0, 3).toUpperCase() : "";
    }, [item.assignedTo, (item as any).team, findTeam, findUser]);

    const renderLeftActions = () => (
        <View style={styles.leftActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: darkModeActive ? '#1E40AF' : "#2563EB" }]} onPress={() => { swipeableRef.current?.close(); onEdit(item._id); }}>
                <Ionicons name="create" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: darkModeActive ? '#991B1B' : "#EF4444" }]} onPress={() => { swipeableRef.current?.close(); onDelete(item._id!); }}>
                <Ionicons name="trash" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Delete</Text>
            </TouchableOpacity>
        </View>
    );

    const renderRightActions = () => (
        <View style={styles.rightActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: darkModeActive ? '#92400E' : "#F59E0B" }]} onPress={() => { swipeableRef.current?.close(); onReschedule(item); }}>
                <Ionicons name="calendar-outline" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Reschedule</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: darkModeActive ? '#065F46' : "#10B981" }]} onPress={() => { swipeableRef.current?.close(); onComplete(item); }}>
                <Ionicons name="checkmark-circle-outline" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Complete</Text>
            </TouchableOpacity>
        </View>
    );

    return (
        <Swipeable
            ref={swipeableRef}
            renderLeftActions={renderLeftActions}
            renderRightActions={renderRightActions}
            overshootLeft={false}
            overshootRight={false}
            onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                onPress={() => onPress(item)}
                style={({ pressed }) => [
                    styles.card,
                    { backgroundColor: cBg, borderColor: cBorder },
                    isOverdue && {
                        borderColor: darkModeActive ? 'rgba(248, 113, 113, 0.45)' : '#FCA5A5',
                        backgroundColor: darkModeActive ? 'rgba(239, 68, 68, 0.08)' : '#FFFBFB',
                    },
                    pressed && { opacity: 0.9, transform: [{ scale: 0.988 }] },
                ]}
            >
                    <View style={styles.cardTopRow}>
                        <View style={[styles.cardIconBox, { backgroundColor: meta.color + (darkModeActive ? '24' : '15'), borderColor: meta.color + '40' }]}>
                            <Ionicons name={meta.icon as any} size={18} color={meta.color} />
                        </View>

                        <View style={{ flex: 1 }}>
                            <View style={styles.cardHeader}>
                                <View style={[styles.typeBadge, { backgroundColor: meta.color + (darkModeActive ? '20' : '14'), borderColor: meta.color + '35' }]}>
                                    <Text style={styles.typeEmoji}>{meta.emoji}</Text>
                                    <Text style={[styles.typeText, { color: meta.color }]}>{item.type.toUpperCase()}</Text>
                                </View>
                                <View style={[styles.statusBadge, { backgroundColor: statusStyle.bg, borderColor: statusStyle.border }]}>
                                    <Text style={[styles.statusBadgeText, { color: statusStyle.text }]}>{item.status}</Text>
                                </View>
                            </View>
                            <Text style={[styles.subject, { color: cText }]} numberOfLines={2}>{item.subject}</Text>
                        </View>
                    </View>

                    {relatedName || relatedMobile || extractActivityRecordingUrl(item) ? (
                        <View style={[styles.clientRow, { backgroundColor: cSubBg, borderColor: cBorder }]}>
                            {item.entityId && item.entityType && onPressEntity ? (
                                <TouchableOpacity
                                    style={styles.clientInfoInline}
                                    onPress={(e: any) => {
                                        e?.stopPropagation?.();
                                        onPressEntity(item);
                                    }}
                                    activeOpacity={0.7}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Open ${item.entityType} details`}
                                >
                                    {relatedName ? (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                                            <Ionicons name="person-circle-outline" size={14} color={cAccent} />
                                            <Text style={[styles.clientName, { color: cAccent }]} numberOfLines={1}>{relatedName}</Text>
                                        </View>
                                    ) : null}
                                    {relatedName && relatedMobile ? (
                                        <Text style={[styles.clientDot, { color: cMuted }]}>•</Text>
                                    ) : null}
                                    {relatedMobile ? (
                                        <Text style={[styles.clientMobile, { color: cMuted }]} numberOfLines={1}>{relatedMobile}</Text>
                                    ) : null}
                                    <Ionicons name="chevron-forward" size={12} color={cAccent} />
                                </TouchableOpacity>
                            ) : (
                                <View style={styles.clientInfoInline}>
                                    {relatedName ? (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                                            <Ionicons name="person-circle-outline" size={14} color={cMuted} />
                                            <Text style={[styles.clientName, { color: cSecondary }]} numberOfLines={1}>{relatedName}</Text>
                                        </View>
                                    ) : null}
                                    {relatedName && relatedMobile ? (
                                        <Text style={[styles.clientDot, { color: cMuted }]}>•</Text>
                                    ) : null}
                                    {relatedMobile ? (
                                        <Text style={[styles.clientMobile, { color: cMuted }]} numberOfLines={1}>{relatedMobile}</Text>
                                    ) : null}
                                </View>
                            )}

                            <View style={styles.actionGroup}>
                                {relatedMobile ? (
                                    <>
                                        <TouchableOpacity
                                            style={[styles.actionBtn, { backgroundColor: '#2563EB' + (darkModeActive ? '24' : '15'), borderColor: '#2563EB35' }]}
                                            onPress={() => onCall(relatedMobile, item)}
                                            accessibilityLabel="Call contact"
                                        >
                                            <Ionicons name="call" size={13} color={cAccent} />
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={[styles.actionBtn, { backgroundColor: darkModeActive ? 'rgba(34, 197, 94, 0.20)' : '#DCFCE7', borderColor: darkModeActive ? 'rgba(74, 222, 128, 0.30)' : '#BBF7D0' }]}
                                            onPress={() => onWhatsApp(relatedMobile)}
                                            accessibilityLabel="WhatsApp contact"
                                        >
                                            <Ionicons name="logo-whatsapp" size={13} color={darkModeActive ? '#4ADE80' : '#16A34A'} />
                                        </TouchableOpacity>
                                    </>
                                ) : null}

                                {(() => {
                                    const recUrl = extractActivityRecordingUrl(item);
                                    if (!recUrl) return null;
                                    return (
                                        <TouchableOpacity
                                            style={[
                                                styles.playBadge,
                                                {
                                                    backgroundColor: isPlaying ? cAccent : cardAccents.primaryTint,
                                                    borderColor: cAccent + '35',
                                                },
                                            ]}
                                            onPress={() => onPlayAudio(item._id!, recUrl)}
                                        >
                                            <Ionicons name={isPlaying ? "pause" : "play"} size={11} color={isPlaying ? "#fff" : cAccent} />
                                            <Text style={[styles.playBadgeText, { color: isPlaying ? "#fff" : cAccent }]}>
                                                {isPlaying ? "PLAYING" : "VOICE"}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })()}
                            </View>
                        </View>
                    ) : null}

                    {item.type === "Site Visit" && (() => {
                        const svSummary = summarizeSiteVisitStops((item as any).details?.visitedProperties);
                        if (!svSummary || (svSummary.ratedCount === 0 && svSummary.skippedCount === 0 && svSummary.arrivedCount === 0)) return null;
                        const firstComment = svSummary.highlights.find((h) => h.comment || (h.isSkipped && h.skippedReason));
                        return (
                            <View style={{ marginBottom: 8, gap: 4 }}>
                                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                                    {svSummary.avgRating !== null ? (
                                        <View style={{ backgroundColor: darkModeActive ? "rgba(16,185,129,0.16)" : "#ECFDF5", borderColor: "rgba(16,185,129,0.3)", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                                            <Text style={{ fontSize: 10, fontWeight: "800", color: darkModeActive ? "#6EE7B7" : "#047857" }}>
                                                ⭐ {svSummary.avgRating}/5 ({svSummary.ratedCount}/{svSummary.total})
                                            </Text>
                                        </View>
                                    ) : null}
                                    {svSummary.skippedCount > 0 ? (
                                        <View style={{ backgroundColor: darkModeActive ? "rgba(148,163,184,0.14)" : "#F1F5F9", borderColor: cBorder, borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                                            <Text style={{ fontSize: 10, fontWeight: "700", color: cSecondary }}>
                                                ⏭️ {svSummary.skippedCount} Skipped
                                            </Text>
                                        </View>
                                    ) : null}
                                    {svSummary.arrivedCount > 0 ? (
                                        <View style={{ backgroundColor: darkModeActive ? "rgba(37,99,235,0.16)" : "#EFF6FF", borderColor: "rgba(37,99,235,0.28)", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                                            <Text style={{ fontSize: 10, fontWeight: "700", color: darkModeActive ? "#93C5FD" : "#1D4ED8" }}>
                                                📍 {svSummary.arrivedCount} Arrived
                                            </Text>
                                        </View>
                                    ) : null}
                                    {svSummary.revisitCount > 0 ? (
                                        <View style={{ backgroundColor: darkModeActive ? "rgba(245,158,11,0.16)" : "#FFFBEB", borderColor: "rgba(245,158,11,0.3)", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                                            <Text style={{ fontSize: 10, fontWeight: "700", color: darkModeActive ? "#FCD34D" : "#B45309" }}>
                                                Revisit ({svSummary.revisitCount})
                                            </Text>
                                        </View>
                                    ) : null}
                                </View>
                                {firstComment ? (
                                    <Text style={{ fontSize: 11, color: darkModeActive ? "#93C5FD" : "#1E40AF", fontWeight: "600" }} numberOfLines={1}>
                                        {firstComment.comment ? `💬 "${firstComment.comment}"` : `Skip: ${firstComment.skippedReason}`}
                                    </Text>
                                ) : null}
                            </View>
                        );
                    })()}

                    <View style={[styles.cardFooter, { borderTopColor: cBorder }]}>
                        <View style={styles.metaGroup}>
                            <Ionicons name={isOverdue ? "alert-circle" : "calendar-outline"} size={13} color={isOverdue ? "#EF4444" : cMuted} />
                            <Text style={[styles.metaText, { color: cMuted }, isOverdue && { color: "#EF4444", fontWeight: "800" }]}>
                                {isToday ? "Today" : (isValidDueDate ? dueDate!.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : "No Due Date")}
                                {item.dueTime ? ` @ ${item.dueTime}` : ""}
                            </Text>
                        </View>
                        <View style={[styles.priorityPill, { backgroundColor: priorityMeta.color + (darkModeActive ? '20' : '14'), borderColor: priorityMeta.color + '35' }]}>
                            <Text style={styles.priorityEmoji}>{priorityMeta.emoji}</Text>
                            <Text style={[styles.priorityText, { color: priorityMeta.color }]}>{item.priority || "Normal"}</Text>
                        </View>
                        <View style={styles.assigneeContainer}>
                            <View style={[styles.assigneeTextContent, { backgroundColor: cSubBg, borderColor: cBorder }]}>
                                <Text style={[styles.assigneeName, { color: cSecondary }]} numberOfLines={1}>{assignedName}</Text>
                                {teamBadgeLabel ? (
                                    <View style={[styles.teamBadge, { backgroundColor: cAccent + '18', borderColor: cAccent + '35' }]}>
                                        <Text style={[styles.teamBadgeText, { color: cAccent }]}>{teamBadgeLabel}</Text>
                                    </View>
                                ) : null}
                            </View>
                        </View>
                    </View>
            </Pressable>
        </Swipeable>
    );
});

export default function ActivitiesScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const pageBg = isDark ? (theme.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme.textSecondary || '#CBD5E1') : (theme.textSecondary || '#475569');
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textMuted || theme.textLight || '#64748B');
    const accentBlue = accents.primary;
    const router = useRouter();
    const { field: paramField } = useLocalSearchParams<{ field?: string }>();
    const { trackCall } = useCallTracking();
    const [typeFilter, setTypeFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState("Pending");
    const [statusTabLayouts, setStatusTabLayouts] = useState<Record<string, TabLayoutRect>>({});
    const [fieldTodayOnly, setFieldTodayOnly] = useState(() => String(paramField || '').toLowerCase() === 'today');
    useEffect(() => {
        if (String(paramField || '').toLowerCase() === 'today') {
            setFieldTodayOnly(true);
        }
    }, [paramField]);
    const [advFilters, setAdvFilters] = useState<ActivityFilters>(EMPTY_ACTIVITY_FILTERS);
    const [filterModalVisible, setFilterModalVisible] = useState(false);
    const [facets, setFacets] = useState<any>(null);
    const [summaryCounts, setSummaryCounts] = useState<any>(null);
    const [serverTotalCount, setServerTotalCount] = useState<number | null>(null);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState<ActivitySortOption>(DEFAULT_ACTIVITY_SORT);
    const userCtx = (useUsers() as any) || {};
    const findUser = userCtx.findUser || (() => null);
    const users: any[] = userCtx.users || [];
    const teams: any[] = userCtx.teams || [];

    const activeRowRef = useRef<any>(null);
    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    const [playingId, setPlayingId] = useState<string | null>(null);
    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const lastFetchTime = useRef<number>(0);
    const { hasRentalCapability } = usePermissions();
    const canSeeRentalField = hasRentalCapability('view');
    const [rentalFieldSummary, setRentalFieldSummary] = useState<MobileFieldSummaryPayload | null>(null);
    const { pendingCount: offlinePendingCount, syncNow } = useOfflineSync();

    useEffect(() => {
        if (!canSeeRentalField || typeof getFieldCommandSummary !== 'function') return;
        getFieldCommandSummary().then(setRentalFieldSummary).catch(() => {});
    }, [canSeeRentalField]);

    const {
        items: activities,
        setItems: setActivities,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        filtering,
        revalidating,
        refreshing,
        loadingMore,
        loadMore,
        refresh: onRefresh,
        reload: reloadActivities,
    } = usePaginatedSearch<Activity, { typeFilter: string; statusFilter: string; advFilters: ActivityFilters; sortBy: string; sortOrder: number }>({
        initialFilters: { typeFilter: "All", statusFilter: "Pending", advFilters: EMPTY_ACTIVITY_FILTERS, sortBy: DEFAULT_ACTIVITY_SORT.by, sortOrder: DEFAULT_ACTIVITY_SORT.order },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@cache_activities_list_default_v1",
        isDefaultFilterFn: (f) =>
            f.typeFilter === "All" &&
            f.statusFilter === "Pending" &&
            f.sortBy === DEFAULT_ACTIVITY_SORT.by &&
            f.sortOrder === DEFAULT_ACTIVITY_SORT.order &&
            countActiveActivityFilters(f.advFilters) === 0,
        fetcher: (params, opts) => getActivities(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const apiParams = buildActivityApiParams(f.advFilters, {
                typeFilter: f.typeFilter,
                statusFilter: f.statusFilter,
                sortBy: f.sortBy,
                sortOrder: f.sortOrder,
                search: q,
            });
            return {
                ...apiParams,
                page: String(pg),
                limit: String(lim),
                includeCommunications: 'false',
                includeStats: pg === 1 ? 'true' : 'false',
                includeFacets: pg === 1 ? 'true' : 'false',
            };
        },
        onResponse: (res, meta) => {
            if (meta.page === 1) {
                if (!meta.isSearch) lastFetchTime.current = Date.now();
                if (res?.facets) setFacets(res.facets);
                if (res?.summaryCounts) setSummaryCounts(res.summaryCounts);
                if (typeof res?.totalCount === 'number') setServerTotalCount(res.totalCount);
            }
        },
        onError: (err) => {
            console.error("Fetch activities error:", err);
            Alert.alert("Error", "Could not synchronize activities with backend");
        },
    });

    const didMountActFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountActFiltersRef.current) {
            didMountActFiltersRef.current = true;
            return;
        }
        setHookFilters({
            typeFilter,
            statusFilter,
            advFilters,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
        });
    }, [typeFilter, statusFilter, advFilters, sortConfig, setHookFilters]);

    const needsSyncRefreshRef = useRef(false);

    useEffect(() => {
        const handleSync = () => {
            lastFetchTime.current = 0;
            needsSyncRefreshRef.current = true;
            reloadActivities(1);
        };
        const sub1 = DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync);
        const sub2 = DeviceEventEmitter.addListener(SyncEvents.INVENTORY_UPDATED, handleSync);
        return () => {
            sub1.remove();
            sub2.remove();
        };
    }, [reloadActivities]);

    useFocusEffect(
        React.useCallback(() => {
            const now = Date.now();
            if (needsSyncRefreshRef.current || (lastFetchTime.current > 0 && (now - lastFetchTime.current > 120000))) {
                needsSyncRefreshRef.current = false;
                reloadActivities(1);
            }
        }, [reloadActivities])
    );

    const handleReschedule = async (item: Activity, timeframe: 'tomorrow' | 'nextWeek') => {
        const nextDate = new Date();
        if (timeframe === 'tomorrow') nextDate.setDate(nextDate.getDate() + 1);
        else nextDate.setDate(nextDate.getDate() + 7);
        const patch = { dueDate: nextDate.toISOString(), status: 'Pending' };

        const previous = activities;
        setActivities((prev) => prev.map((a) => (a._id === item._id ? { ...a, ...patch } : a)));
        const rollbackSwr = applyOptimisticSwrPatch("@cache_activities_list_default_v1", item._id, patch);
        Vibration.vibrate(15);

        try {
            await updateActivity(item._id!, patch);
        } catch {
            rollbackSwr();
            setActivities(previous);
            Alert.alert("Error", "Failed to reschedule activity");
        }
    };

    const pendingCount = summaryCounts
        ? ((summaryCounts.overdue || 0) + (summaryCounts.upcoming || 0))
        : activities.filter(a => ["Pending", "In Progress", "Overdue"].includes(a.status)).length;
    const todayCount = summaryCounts?.today ?? activities.filter(a => {
        if (!a.dueDate) return false;
        return new Date(a.dueDate).toDateString() === new Date().toDateString();
    }).length;
    const overdueCount = summaryCounts?.overdue ?? activities.filter(a => {
        if (!a.dueDate || a.status === "Completed") return false;
        return new Date(a.dueDate) < new Date();
    }).length;
    const completedCount = summaryCounts?.completed ?? activities.filter(a => a.status === "Completed").length;

    const filtersCount = useMemo(() => countActiveActivityFilters(advFilters), [advFilters]);

    const activityFilterChips = useMemo(
        () =>
            buildGenericFilterChips<ActivityFilters>(
                advFilters,
                EMPTY_ACTIVITY_FILTERS,
                ACTIVITY_FILTER_CHIP_LABELS,
                (key) =>
                    setAdvFilters((prev) => {
                        const next = { ...prev, [key]: EMPTY_ACTIVITY_FILTERS[key] };
                        if (key === 'startDate' || key === 'endDate') {
                            if (!next.startDate && !next.endDate) next.datePreset = '';
                        }
                        return next;
                    }),
                (key, val) => formatActivityFilterChipValue(key, val, { facets, users, teams })
            ),
        [advFilters, facets, users, teams]
    );

    const filteredActivities = useMemo(() => {
        const seen = new Set<string>();
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);
        const fieldTypes = new Set(['Site Visit', 'Property Inspection', 'Handover', 'Maintenance Visit']);
        return activities.filter(a => {
            const id = a._id || (a as any).id;
            if (id && seen.has(id)) return false;
            if (id) seen.add(id);
            if (fieldTodayOnly) {
                const isFieldType = fieldTypes.has(normalizeActivityTypeKey(a.type));
                const isDueTodayOrOverdue = Boolean(a.dueDate && new Date(a.dueDate) <= endOfToday && a.status !== 'Completed');
                if (!isFieldType && !isDueTodayOrOverdue) return false;
            }
            return true;
        });
    }, [activities, fieldTodayOnly]);

    const handlePlayAudio = async (id: string, url: string) => {
        if (!url) {
            Alert.alert("Error", "No audio recording available for this activity.");
            return;
        }
        try {
            if (playingId === id) {
                if (sound) {
                    await sound.stopAsync();
                    await sound.unloadAsync();
                }
                setPlayingId(null);
                setSound(null);
                return;
            }

            if (sound) {
                await sound.unloadAsync();
            }

            setPlayingId(id);
            const source = await buildRecordingAudioSource(url);
            if (!source.uri) {
                setPlayingId(null);
                Alert.alert("Error", "No valid audio URL available.");
                return;
            }
            const { sound: newSound } = await Audio.Sound.createAsync(
                source as any,
                { shouldPlay: true }
            );
            setSound(newSound);
            newSound.setOnPlaybackStatusUpdate((status: any) => {
                if (status.didJustFinish) {
                    setPlayingId(null);
                }
            });
        } catch (e) {
            console.error("Playback error:", e);
            Alert.alert("Error", "Could not play audio");
            setPlayingId(null);
        }
    };

    const handleCall = (mobile: string, activity: Activity) => {
        if (!mobile) return Alert.alert("Error", "No mobile number available");
        if (activity && activity.entityId) {
            trackCall(mobile, activity.entityId, activity.entityType || "Lead", (activity as any).entityName || "Unknown");
        } else {
            Linking.openURL(`tel:${mobile}`);
        }
    };

    const handleWhatsApp = (mobile: string) => {
        if (!mobile) return Alert.alert("Error", "No mobile number available");
        const cleanMobile = mobile.replace(/\D/g, "");
        const url = `whatsapp://send?phone=${cleanMobile.startsWith("+") ? cleanMobile : "+" + (cleanMobile.length === 10 ? "91" + cleanMobile : cleanMobile)}`;
        Linking.openURL(url).catch(() => Alert.alert("Error", "WhatsApp is not installed"));
    };

    const handleEntityPress = useCallback((item: Activity) => {
        if (activeRowRef.current) {
            activeRowRef.current.close();
            activeRowRef.current = null;
            return;
        }
        if (item.entityId && item.entityType) {
            const type = item.entityType.toLowerCase();
            let route = `/${type}-detail` as any;
            if (type === 'developer' || type === 'company') route = '/company-detail';
            else if (type === 'project') route = '/project-detail';
            else if (type === 'inventory') route = '/inventory-detail';
            else if (type === 'deal') route = '/deal-detail';
            else if (type === 'lead') route = '/lead-detail';
            router.push({ pathname: route, params: { id: item.entityId } });
        }
    }, [router]);

    const handleActivityPress = useCallback((item: Activity) => {
        if (activeRowRef.current) {
            activeRowRef.current.close();
            activeRowRef.current = null;
            return;
        }
        const actId = item._id || (item as any).id;
        if (actId) {
            router.push(`/activity/${encodeURIComponent(String(actId))}` as any);
            return;
        }
        handleEntityPress(item);
    }, [router, handleEntityPress]);

    const handleActivityDelete = useCallback((id: string) => {
        Alert.alert("Delete Activity", "Are you sure? This cannot be undone.", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete", style: "destructive", onPress: async () => {
                    let prevSnapshot: Activity[] = [];
                    setActivities((prev) => {
                        prevSnapshot = prev;
                        return prev.filter((a) => a._id !== id);
                    });
                    const rollbackSwr = applyOptimisticSwrRemove("@cache_activities_list_default_v1", id);
                    try {
                        await deleteActivity(id);
                    } catch {
                        rollbackSwr();
                        setActivities(prevSnapshot);
                        Alert.alert("Error", "Failed to delete");
                    }
                }
            }
        ]);
    }, [setActivities]);

    const handleActivityEdit = useCallback((id: string | undefined) => {
        router.push({ pathname: "/add-activity", params: { id } } as any);
    }, [router]);

    const handleActivityReschedule = useCallback((act: Activity) => {
        Alert.alert("Reschedule", "When would you like to move this to?", [
            { text: "Tomorrow", onPress: () => handleReschedule(act, 'tomorrow') },
            { text: "Next Week", onPress: () => handleReschedule(act, 'nextWeek') },
            { text: "Custom", onPress: () => router.push({ pathname: "/add-activity", params: { id: act._id } } as any) },
            { text: "Cancel", style: "cancel" }
        ]);
    }, [handleReschedule, router]);

    const handleActivityComplete = useCallback((act: Activity) => {
        router.push(`/outcome?id=${act._id}` as any);
    }, [router]);

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.topRow}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Activities</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{serverTotalCount ?? activities.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>
                                {filteredActivities.length} of {serverTotalCount ?? activities.length} scheduled interactions
                            </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <TouchableOpacity
                                onPress={() => router.push("/add-activity" as any)}
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                accessibilityRole="button"
                                accessibilityLabel="Add activity"
                            >
                                <HeaderAddIcon icon="calendar-outline" badgeBgColor={accents.primary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Integrated KPI Strip */}
                    <View style={styles.kpiRow}>
                        <TouchableOpacity
                            style={[styles.kpiItem, statusFilter === 'Pending' && { borderColor: '#FB923C', backgroundColor: 'rgba(251, 146, 60, 0.16)' }]}
                            onPress={() => setStatusFilter('Pending')}
                        >
                            <View style={[styles.kpiIcon, { backgroundColor: 'rgba(251, 146, 60, 0.22)' }]}>
                                <Ionicons name="time" size={13} color="#FB923C" />
                            </View>
                            <View>
                                <Text style={styles.kpiValue}>{pendingCount}</Text>
                                <Text style={styles.kpiLabel}>PENDING</Text>
                            </View>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.kpiItem, statusFilter === 'Today' && { borderColor: accents.primary, backgroundColor: accents.primaryTint }]}
                            onPress={() => setStatusFilter('Today')}
                        >
                            <View style={[styles.kpiIcon, { backgroundColor: accents.primaryTint }]}>
                                <Ionicons name="today" size={13} color={accents.primary} />
                            </View>
                            <View>
                                <Text style={styles.kpiValue}>{todayCount}</Text>
                                <Text style={styles.kpiLabel}>TODAY</Text>
                            </View>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.kpiItem, statusFilter === 'Overdue' && { borderColor: '#F87171', backgroundColor: 'rgba(248, 113, 113, 0.16)' }]}
                            onPress={() => setStatusFilter('Overdue')}
                        >
                            <View style={[styles.kpiIcon, { backgroundColor: 'rgba(248, 113, 113, 0.22)' }]}>
                                <Ionicons name="alert-circle" size={13} color="#F87171" />
                            </View>
                            <View>
                                <Text style={styles.kpiValue}>{overdueCount}</Text>
                                <Text style={styles.kpiLabel}>OVERDUE</Text>
                            </View>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.kpiItem, statusFilter === 'Completed' && { borderColor: '#34D399', backgroundColor: 'rgba(52, 211, 153, 0.16)' }]}
                            onPress={() => setStatusFilter('Completed')}
                        >
                            <View style={[styles.kpiIcon, { backgroundColor: 'rgba(52, 211, 153, 0.22)' }]}>
                                <Ionicons name="checkmark-circle" size={13} color="#34D399" />
                            </View>
                            <View>
                                <Text style={styles.kpiValue}>{completedCount}</Text>
                                <Text style={styles.kpiLabel}>DONE</Text>
                            </View>
                        </TouchableOpacity>
                    </View>

                    {/* Frosted Search Bar */}
                    <HeroSearchBar
                        containerStyle={styles.heroSearchBar}
                        inputStyle={styles.searchInput}
                        iconSize={15}
                        placeholder="Search Client or Subject..."
                        value={search}
                        onChangeText={setSearch}
                        onClear={() => setSearch('')}
                        searching={Boolean(searching || filtering || revalidating || (loading && activities.length > 0))}
                        onPressSort={() => setSortVisible(true)}
                        onPressFilter={() => setFilterModalVisible(true)}
                        sortActive={sortConfig.label !== DEFAULT_ACTIVITY_SORT.label}
                        filterCount={filtersCount}
                        accentColor={accents.primary}
                        badgeTextColor={accents.heroBg}
                        sortAccessibilityLabel="Sort activities"
                        filterAccessibilityLabel="Filter activities"
                    />
                </SafeAreaView>
            </View>

            {/* Type Chips & Status Dock matching Lead Details / Inbox */}
            <View style={[styles.filterBar, { backgroundColor: cardBg, borderBottomColor: cardBorder }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                    {TYPE_TABS.map((t) => {
                        const active = typeFilter === t;
                        const metaMap = isDark ? TYPE_META_DARK : TYPE_META_LIGHT;
                        const meta = metaMap[t];
                        const chipColor = meta ? meta.color : accents.primary;
                        return (
                            <TouchableOpacity
                                key={t}
                                style={[
                                    styles.filterChip,
                                    active
                                        ? { backgroundColor: chipColor, borderColor: chipColor }
                                        : { backgroundColor: subBoxBg, borderColor: cardBorder },
                                ]}
                                onPress={() => {
                                    triggerHaptic("selection");
                                    setTypeFilter(t);
                                }}
                            >
                                <Ionicons
                                    name={(meta ? meta.icon : 'apps-outline') as any}
                                    size={14}
                                    color={active ? '#FFFFFF' : mutedText}
                                />
                                <Text style={[styles.chipText, { color: active ? '#FFFFFF' : secondaryText }]}>{t}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>

                <View style={styles.statusDock}>
                    {STATUS_TABS.map((s) => {
                        const active = statusFilter === s;
                        const hasMeasured = Boolean(statusTabLayouts[statusFilter]);
                        return (
                            <TouchableOpacity
                                key={s}
                                style={[styles.dockItem, active && !hasMeasured && { borderBottomColor: accentBlue }]}
                                onPress={() => {
                                    triggerHaptic("selection");
                                    setStatusFilter(s);
                                }}
                                onLayout={(e) => {
                                    const rect = { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width };
                                    setStatusTabLayouts((prev) => {
                                        const cur = prev[s];
                                        if (cur && cur.x === rect.x && cur.width === rect.width) return prev;
                                        return { ...prev, [s]: rect };
                                    });
                                }}
                            >
                                <Text style={[styles.dockText, { color: active ? accentBlue : mutedText }]}>{s}</Text>
                            </TouchableOpacity>
                        );
                    })}
                    <GlidingTabIndicator activeLayout={statusTabLayouts[statusFilter]} color={accentBlue} height={2.5} />
                </View>
            </View>

            <ActiveFilterChipsBar
                chips={activityFilterChips}
                onClearAll={() => setAdvFilters(EMPTY_ACTIVITY_FILTERS)}
            />

            {(canSeeRentalField || offlinePendingCount > 0) && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ maxHeight: 48, backgroundColor: isDark ? 'rgba(15,118,110,0.16)' : '#F0FDFA', borderBottomWidth: 1, borderBottomColor: '#99F6E4' }}
                    contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 8, gap: 8, alignItems: 'center' }}
                >
                    <TouchableOpacity
                        onPress={() => setFieldTodayOnly((v) => !v)}
                        style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 8,
                            backgroundColor: fieldTodayOnly ? '#1D4ED8' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: '#1D4ED8',
                        }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: fieldTodayOnly ? '#FFFFFF' : '#1D4ED8' }}>
                            My Field Today{fieldTodayOnly ? ' ✓' : ''}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => router.push('/rental/visit-tours' as any)}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#0F766E' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                            Visit Tours ({rentalFieldSummary?.todayVisitBatches?.length ?? 0})
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => router.push('/rental/inspection' as any)}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#0F766E' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F766E' }}>
                            Inspections ({rentalFieldSummary?.pendingInspections?.length ?? 0})
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => router.push('/rental/handover' as any)}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#0284C7' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#0284C7' }}>
                            Handovers ({rentalFieldSummary?.pendingHandovers?.length ?? 0})
                        </Text>
                    </TouchableOpacity>
                    {offlinePendingCount > 0 && (
                        <TouchableOpacity
                            onPress={() => syncNow().catch(() => {})}
                            style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#D97706' }}
                        >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400E' }}>
                                Sync Outbox ({offlinePendingCount})
                            </Text>
                        </TouchableOpacity>
                    )}
                </ScrollView>
            )}

            <SkeletonHandoff
                loading={(loading || filtering) && activities.length === 0}
                skeleton={<ListSkeleton count={6} variant="compact" />}
            >
                    <FlashList
                    data={filteredActivities}
                    extraData={playingId}
                    keyExtractor={(item: Activity, index: number) => item._id || String(index)}
                    renderItem={({ item }: { item: Activity }) => (
                        <ActivityCard
                            item={item}
                            onPress={handleActivityPress}
                            onPressEntity={handleEntityPress}
                            onPlayAudio={handlePlayAudio}
                            isPlaying={playingId === item._id}
                            onCall={handleCall}
                            onWhatsApp={handleWhatsApp}
                            findUser={findUser}
                            onDelete={handleActivityDelete}
                            onEdit={handleActivityEdit}
                            onReschedule={handleActivityReschedule}
                            onComplete={handleActivityComplete}
                            onSwipeWillOpen={onSwipeableWillOpen}
                        />
                    )}
                    onScrollBeginDrag={() => {
                        if (activeRowRef.current) {
                            activeRowRef.current.close();
                            activeRowRef.current = null;
                        }
                    }}
                    contentContainerStyle={styles.list}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.5}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentBlue} />}
                    ListFooterComponent={loadingMore ? <ActivityIndicator color={accentBlue} style={{ marginVertical: 20 }} /> : null}
                    ListEmptyComponent={
                        <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={[styles.emptyIconWrap, { backgroundColor: accents.primaryTint, borderColor: accents.borderFocus }]}>
                                <Ionicons name="calendar-outline" size={40} color={accentBlue} />
                            </View>
                            <Text style={[styles.emptyText, { color: primaryText }]}>No activities scheduled</Text>
                            <Text style={[styles.emptySub, { color: mutedText }]}>Scheduled calls, meetings, site visits & tasks will appear here.</Text>
                        </View>
                    }
                />
            </SkeletonHandoff>

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <OriginAwareSheet visible={sortVisible} origin="top-right">
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: cardBg,
                                borderColor: cardBorder,
                                borderTopWidth: isDark ? 1 : 0,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Activities"
                            subtitle="Order interactions by recency, due date, or priority"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort activities"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {ACTIVITY_SORT_OPTIONS.map((opt) => {
                                const selected = sortConfig.label === opt.label;
                                return (
                                    <TouchableOpacity
                                        key={opt.label}
                                        onPress={() => {
                                            setSortConfig(opt);
                                            setSortVisible(false);
                                        }}
                                        style={[
                                            styles.sortItem,
                                            {
                                                backgroundColor: selected ? accents.primaryTint : subBoxBg,
                                                borderColor: selected ? accents.primary : cardBorder,
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={20} color={selected ? accents.primary : mutedText} />
                                        <Text style={{ flex: 1, color: selected ? accents.primary : primaryText, fontWeight: selected ? '800' : '600' }}>{opt.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color={accents.primary} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                    </OriginAwareSheet>
                </Pressable>
            </Modal>

            <ActivityFilterModal
                visible={filterModalVisible}
                filters={advFilters}
                facets={facets}
                users={users}
                teams={teams}
                totalRecords={serverTotalCount ?? activities.length}
                onApply={(next) => {
                    const cleaned = sanitizeActivityFilters(next);
                    setAdvFilters(cleaned);
                    if (cleaned.status.length > 0) setStatusFilter('All');
                    if (cleaned.activityType.length > 0) setTypeFilter('All');
                }}
                onReset={() => {
                    setAdvFilters(EMPTY_ACTIVITY_FILTERS);
                    setStatusFilter('Pending');
                    setTypeFilter('All');
                }}
                onClose={() => setFilterModalVisible(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    loadingText: { marginTop: 12, fontSize: 13, fontWeight: "700" },

    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: 'rgba(59, 130, 246, 0.10)',
    },
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    subtitle: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    filterBadge: {
        position: 'absolute',
        top: -4,
        right: -4,
        width: 15,
        height: 15,
        borderRadius: 7.5,
        backgroundColor: '#FFFFFF',
        justifyContent: 'center',
        alignItems: 'center',
    },
    filterBadgeText: { fontSize: 9, fontWeight: '900' },

    kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    kpiItem: {
        flex: 1,
        paddingHorizontal: 8,
        paddingVertical: 7,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    kpiIcon: { width: 24, height: 24, borderRadius: 7, justifyContent: 'center', alignItems: 'center' },
    kpiValue: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
    kpiLabel: { fontSize: 9, fontWeight: '700', color: '#94A3B8', textTransform: 'uppercase' },

    heroSearchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderRadius: 12,
        paddingLeft: 12,
        paddingRight: 7,
        height: 42,
        gap: 6,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    searchInput: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600', color: '#FFFFFF', padding: 0 },

    filterBar: { borderBottomWidth: 1, paddingTop: 10 },
    filterScroll: { paddingHorizontal: 14, gap: 8, paddingBottom: 10 },
    filterChip: {
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, paddingVertical: 6,
        borderRadius: 10, borderWidth: 1, gap: 6
    },
    chipText: { fontSize: 12, fontWeight: "700" },

    statusDock: { flexDirection: 'row', paddingHorizontal: 16, gap: 20, position: 'relative' },
    dockItem: { paddingVertical: 9, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    dockText: { fontSize: 13, fontWeight: "800" },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110, gap: 6 },
    card: {
        borderRadius: 14,
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 10,
        shadowColor: "#0B1E3D",
        shadowOpacity: 0.04,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    cardTopRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    cardIconBox: {
        width: 38,
        height: 38,
        borderRadius: 11,
        borderWidth: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3, gap: 8 },

    typeBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, borderWidth: 1, gap: 3 },
    typeEmoji: { fontSize: 9 },
    typeText: { fontSize: 9, fontWeight: "800" },

    statusBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
    statusBadgeText: { fontSize: 9, fontWeight: "800" },

    subject: { fontSize: 14, fontWeight: "800", lineHeight: 18 },
    clientRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginTop: 7,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1,
    },
    clientInfoInline: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 5,
    },
    clientName: { fontSize: 12, fontWeight: "700", flexShrink: 1 },
    clientDot: { fontSize: 11, fontWeight: "700" },
    clientMobile: { fontSize: 11, fontWeight: "600" },

    cardFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 7,
        paddingTop: 7,
        borderTopWidth: 1,
    },
    metaGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    metaText: { fontSize: 11, fontWeight: "700" },
    priorityPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        borderWidth: 1,
    },
    priorityEmoji: { fontSize: 9 },
    priorityText: { fontSize: 10, fontWeight: "800" },

    actionGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    actionBtn: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },

    empty: { alignItems: "center", marginTop: 24, borderRadius: 16, borderWidth: 1, paddingVertical: 36, paddingHorizontal: 24 },
    emptyIconWrap: { width: 80, height: 80, borderRadius: 22, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
    emptyText: { marginTop: 16, fontSize: 18, fontWeight: "800", textAlign: 'center' },
    emptySub: { marginTop: 6, fontSize: 13, fontWeight: "500", textAlign: 'center' },

    leftActions: { flexDirection: 'row', marginBottom: 8, borderRadius: 14, overflow: 'hidden' },
    rightActions: { flexDirection: 'row', marginBottom: 8, borderRadius: 14, overflow: 'hidden' },
    swipeAction: { width: 76, height: '100%', justifyContent: 'center', alignItems: 'center' },
    swipeLabel: { color: '#fff', fontSize: 10, fontWeight: '800', marginTop: 3 },

    assigneeContainer: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
    assigneeTextContent: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, borderWidth: 1, gap: 5 },
    assigneeName: { fontSize: 10, fontWeight: '700', maxWidth: 85 },
    teamBadge: { paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4, borderWidth: 1 },
    teamBadgeText: { fontSize: 8, fontWeight: '800' },

    playBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
    playBadgeText: { fontSize: 9, fontWeight: '800' },

    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1 },
});
