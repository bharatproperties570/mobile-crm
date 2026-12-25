import React, { useState, useEffect, useCallback, memo, useMemo, useRef } from "react";
import {
    View, Text, StyleSheet, FlatList, TouchableOpacity,
    ActivityIndicator, RefreshControl, TextInput, Alert, Vibration, Linking, Modal, Pressable, Animated, StatusBar, ScrollView
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Audio } from 'expo-av';
import { getActivities, Activity, deleteActivity, updateActivity } from "@/services/activities.service";
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Swipeable } from "react-native-gesture-handler";
import { useUsers } from "@/context/UserContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useTheme } from "@/context/ThemeContext";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";

const TYPE_META_LIGHT: Record<string, { color: string; icon: string; emoji: string }> = {
    "Call": { color: "#2563EB", icon: "call-outline", emoji: "📞" },
    "Email": { color: "#0EA5E9", icon: "mail-outline", emoji: "✉️" },
    "Meeting": { color: "#7C3AED", icon: "people-outline", emoji: "🤝" },
    "Site Visit": { color: "#059669", icon: "map-outline", emoji: "🏠" },
    "Task": { color: "#D97706", icon: "checkbox-outline", emoji: "✅" },
};

const TYPE_META_DARK: Record<string, { color: string; icon: string; emoji: string }> = {
    "Call": { color: "#60A5FA", icon: "call-outline", emoji: "📞" },
    "Email": { color: "#38BDF8", icon: "mail-outline", emoji: "✉️" },
    "Meeting": { color: "#A78BFA", icon: "people-outline", emoji: "🤝" },
    "Site Visit": { color: "#34D399", icon: "map-outline", emoji: "🏠" },
    "Task": { color: "#FBBF24", icon: "checkbox-outline", emoji: "✅" },
};

const STATUS_COLORS_LIGHT: Record<string, { bg: string; text: string; border: string }> = {
    "Pending": { bg: "#FEF3C7", text: "#92400E", border: "#FDE68A" },
    "In Progress": { bg: "#DBEAFE", text: "#1E40AF", border: "#BFDBFE" },
    "Completed": { bg: "#D1FAE5", text: "#065F46", border: "#A7F3D0" },
    "Deferred": { bg: "#F1F5F9", text: "#475569", border: "#E2E8F0" },
    "Overdue": { bg: "#FEE2E2", text: "#991B1B", border: "#FECACA" },
};

const STATUS_COLORS_DARK: Record<string, { bg: string; text: string; border: string }> = {
    "Pending": { bg: "rgba(245, 158, 11, 0.16)", text: "#FBBF24", border: "rgba(251, 191, 36, 0.30)" },
    "In Progress": { bg: "rgba(59, 130, 246, 0.18)", text: "#60A5FA", border: "rgba(96, 165, 250, 0.30)" },
    "Completed": { bg: "rgba(16, 185, 129, 0.16)", text: "#34D399", border: "rgba(52, 211, 153, 0.30)" },
    "Deferred": { bg: "rgba(148, 163, 184, 0.14)", text: "#94A3B8", border: "rgba(148, 163, 184, 0.25)" },
    "Overdue": { bg: "rgba(239, 68, 68, 0.18)", text: "#F87171", border: "rgba(248, 113, 113, 0.35)" },
};

const PRIORITY_META: Record<string, { color: string; emoji: string }> = {
    "High": { color: "#EF4444", emoji: "🔴" },
    "Normal": { color: "#F59E0B", emoji: "🟡" },
    "Low": { color: "#10B981", emoji: "🟢" },
};

const TYPE_TABS = ["All", "Call", "Email", "Meeting", "Site Visit", "Task"];
const STATUS_TABS = ["Pending", "Today", "Overdue", "Completed", "All"];

export default function ActivitiesScreen() {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const pageBg = isDark ? (theme.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
    const primaryText = isDark ? (theme.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme.textSecondary || '#CBD5E1') : (theme.textSecondary || '#475569');
    const mutedText = isDark ? (theme.textMuted || theme.textLight || '#94A3B8') : (theme.textMuted || theme.textLight || '#64748B');
    const accentBlue = isDark ? '#60A5FA' : '#2563EB';
    const router = useRouter();
    const { trackCall } = useCallTracking();
    const [activities, setActivities] = useState<Activity[]>([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [typeFilter, setTypeFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState("Pending");
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' });
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const { findUser } = useUsers();

    const activeRowRef = useRef<any>(null);
    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    // Audio Playback State
    const [playingId, setPlayingId] = useState<string | null>(null);
    const [sound, setSound] = useState<Audio.Sound | null>(null);
    const lastFetchTime = useRef<number>(0);

    const fetchActivities = async (pageNum = 1, shouldAppend = false) => {
        // 1. Instant Cache Load (only on first page, non-append load)
        if (pageNum === 1 && !shouldAppend && activities.length === 0) {
            try {
                const cached = await AsyncStorage.getItem("@cache_activities_list");
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        setActivities(parsed);
                        setLoading(false); // Show cached data instantly
                    }
                }
            } catch (e) { console.warn("[Activities] Cache read failed", e); }
        }

        if (activities.length === 0) setLoading(true);

        console.log("[Activities] Senior Fetch: Filtering for Manual Interactions Only");
        try {
            const params: any = { 
                search, 
                page: String(pageNum),
                limit: 20, // 🚀 SENIOR: Reduced from 500→20
                includeCommunications: 'false', // Strict exclusion of WhatsApp/SMS/Email campaigns
                sortBy: sortConfig.by,
                sortOrder: String(sortConfig.order)
            };

            // If "All" is selected, we let the backend use its $nin communication filter.
            if (typeFilter !== "All") {
                params.type = typeFilter;
            }

            // Status Filter Logic
            if (["Pending", "Completed", "In Progress"].includes(statusFilter)) {
                params.status = statusFilter;
            }

            const res = await getActivities(params);
            const data = (res.data || res.records || (Array.isArray(res) ? res : [])) as Activity[];
            
            setActivities(prev => {
                const combined = shouldAppend ? [...prev, ...data] : data;
                const seen = new Set();
                const filtered = combined.filter((c: any) => {
                    const id = c?._id || c?.id;
                    if (!id || seen.has(id)) return false;
                    seen.add(id);
                    return true;
                });

                // 2. Update Cache (only for first page)
                if (pageNum === 1 && !shouldAppend) {
                    AsyncStorage.setItem("@cache_activities_list", JSON.stringify(filtered.slice(0, 20))).catch(() => {});
                    lastFetchTime.current = Date.now();
                }

                return filtered;
            });
            
            setHasMore(data.length === 20);
            setPage(pageNum);
        } catch (error) {
            console.error("Fetch activities error:", error);
            Alert.alert("Error", "Could not synchronize activities with backend");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useFocusEffect(
        React.useCallback(() => {
            const now = Date.now();
            // 🚀 Stale-while-revalidate: Only refetch if cache is stale (>2 min) or empty
            if (activities.length === 0 || (now - lastFetchTime.current > 120000)) {
                fetchActivities(1, false);
            }
        }, [search, typeFilter, statusFilter, sortConfig, activities.length])
    );

    const loadMore = useCallback(() => {
        if (!loading && hasMore) {
            fetchActivities(page + 1, true);
        }
    }, [loading, hasMore, page, search, typeFilter, statusFilter, sortConfig]);

    const handleReschedule = async (item: Activity, timeframe: 'tomorrow' | 'nextWeek') => {
        try {
            const nextDate = new Date();
            if (timeframe === 'tomorrow') nextDate.setDate(nextDate.getDate() + 1);
            else nextDate.setDate(nextDate.getDate() + 7);

            await updateActivity(item._id!, {
                dueDate: nextDate.toISOString(),
                status: 'Pending'
            });
            fetchActivities(1, false);
            Vibration.vibrate(15);
        } catch (e) {
            Alert.alert("Error", "Failed to reschedule activity");
        }
    };

    // Stats
    const pendingCount = activities.filter(a => a.status === "Pending").length;
    const todayCount = activities.filter(a => {
        if (!a.dueDate) return false;
        return new Date(a.dueDate).toDateString() === new Date().toDateString();
    }).length;
    const overdueCount = activities.filter(a => {
        if (!a.dueDate || a.status === "Completed") return false;
        return new Date(a.dueDate) < new Date();
    }).length;
    const completedCount = activities.filter(a => a.status === "Completed").length;

    const filteredActivities = useMemo(() => {
        return activities.filter(a => {
            const isExcludedType = ["SMS", "WhatsApp", "Conversation", "Messaging", "RCS", "Chat", "Marketing", "Campaign", "Bulk"].includes(a.type);
            if (isExcludedType) return false;
            
            // Differentiate Manual vs Automated Call/Email
            const isManual = !a.details?.sid && !a.details?.callSid && !a.details?.isAutomated;
            if ((a.type === "Call" || a.type === "Email") && !isManual) return false;

            if (typeFilter !== "All" && a.type !== typeFilter) return false;

            if (search.trim()) {
                const q = search.toLowerCase();
                const related = (a as any).relatedTo?.[0];
                const clientName = related?.name || (a as any).entityName || "";
                const subj = a.subject || "";
                if (!subj.toLowerCase().includes(q) && !clientName.toLowerCase().includes(q)) {
                    return false;
                }
            }

            if (statusFilter === "Pending") return ["Pending", "In Progress", "Overdue"].includes(a.status);
            if (statusFilter === "Completed") return a.status === "Completed";
            if (statusFilter === "Today") {
                if (!a.dueDate) return false;
                return new Date(a.dueDate).toDateString() === new Date().toDateString();
            }
            if (statusFilter === "Overdue") {
                if (!a.dueDate || a.status === "Completed") return false;
                return new Date(a.dueDate) < new Date();
            }
            return true;
        });
    }, [activities, statusFilter, typeFilter, search]);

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
            const { sound: newSound } = await Audio.Sound.createAsync(
                { uri: url },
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

    const ActivityCard = memo(({ item, onPress, onDelete, onEdit, onReschedule, onComplete, onPlayAudio, isPlaying, onCall, onWhatsApp, findUser, onSwipeWillOpen }: {
        item: Activity;
        onPress: () => void;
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
        const { theme: cardTheme, isDarkMode: cardIsDark } = useTheme();
        const darkModeActive = Boolean(cardIsDark) || cardTheme.background === '#121212' || cardTheme.background === '#0F172A';
        const cBg = darkModeActive ? (cardTheme.card || '#181818') : '#FFFFFF';
        const cBorder = darkModeActive ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
        const cSubBg = darkModeActive ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
        const cText = darkModeActive ? (cardTheme.text || '#FFFFFF') : '#0F172A';
        const cSecondary = darkModeActive ? (cardTheme.textSecondary || '#CBD5E1') : (cardTheme.textSecondary || '#475569');
        const cMuted = darkModeActive ? (cardTheme.textMuted || cardTheme.textLight || '#94A3B8') : (cardTheme.textMuted || cardTheme.textLight || '#64748B');
        const cAccent = darkModeActive ? '#60A5FA' : '#2563EB';
        const swipeableRef = useRef<any>(null);

        const scaleAnim = useRef(new Animated.Value(1)).current;

        const animatePress = (toValue: number) => {
            Animated.spring(scaleAnim, {
                toValue,
                useNativeDriver: true,
                tension: 100,
                friction: 5
            }).start();
        };
        const metaMap = isDark ? TYPE_META_DARK : TYPE_META_LIGHT;
        const meta = metaMap[item.type] || { color: isDark ? "#94A3B8" : "#64748B", icon: "list-outline", emoji: "📌" };
        const statusStyle = isDark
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
            // 1. Resolve Performed By (The ACTUAL Actor) - HIGHEST PRIORITY for professional oversight
            const performedBy = (item as any).performedBy;
            if (performedBy && typeof performedBy === 'string' && 
                performedBy !== "System" && 
                performedBy !== "Bharat Properties") { 
                return performedBy;
            }

            // 2. Resolve Assigned To (Object or ID) 
            const assigned = item.assignedTo;
            if (assigned) {
                if (typeof assigned === 'object' && assigned !== null) {
                    const name = (assigned as any).fullName || (assigned as any).name || (assigned as any).lookup_value;
                    if (name && name !== "Bharat Properties") return name;
                }
                const user = findUser(String(assigned));
                if (user && (user.fullName || user.name) && user.name !== "Bharat Properties") return user.fullName || user.name;
            }

            // 3. Resolve Creator (Fallback)
            const creator = (item as any).createdBy || (item as any).creator || (item as any).user || (item as any).author;
            if (creator) {
                if (typeof creator === 'object' && creator !== null) {
                    const name = (creator as any).fullName || (creator as any).name || (creator as any).lookup_value;
                    if (name && name !== "Bharat Properties") return name;
                }
                const user = findUser(String(creator));
                if (user && (user.fullName || user.name)) return user.fullName || user.name;
            }

            return "Unassigned";
        }, [item.assignedTo, (item as any).createdBy, (item as any).creator, (item as any).user, (item as any).author, (item as any).performedBy, findUser]);

        const renderLeftActions = () => (
            <View style={styles.leftActions}>
                <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E40AF' : "#2563EB" }]} onPress={() => { swipeableRef.current?.close(); onEdit(item._id); }}>
                    <Ionicons name="create" size={22} color="#fff" />
                    <Text style={styles.swipeLabel}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#991B1B' : "#EF4444" }]} onPress={() => { swipeableRef.current?.close(); onDelete(item._id!); }}>
                    <Ionicons name="trash" size={22} color="#fff" />
                    <Text style={styles.swipeLabel}>Delete</Text>
                </TouchableOpacity>
            </View>
        );

        const renderRightActions = () => (
            <View style={styles.rightActions}>
                <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#92400E' : "#F59E0B" }]} onPress={() => { swipeableRef.current?.close(); onReschedule(item); }}>
                    <Ionicons name="calendar-outline" size={22} color="#fff" />
                    <Text style={styles.swipeLabel}>Reschedule</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#065F46' : "#10B981" }]} onPress={() => { swipeableRef.current?.close(); onComplete(item); }}>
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
                    onPressIn={() => animatePress(0.98)}
                    onPressOut={() => animatePress(1)}
                    onPress={onPress}
                >
                    <Animated.View style={[
                        styles.card, 
                        { backgroundColor: cBg, borderColor: cBorder, transform: [{ scale: scaleAnim }] },
                        isOverdue && {
                            borderColor: darkModeActive ? 'rgba(248, 113, 113, 0.45)' : '#FCA5A5',
                            backgroundColor: darkModeActive ? 'rgba(239, 68, 68, 0.08)' : '#FFFBFB',
                        }
                    ]}>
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

                        {relatedName || relatedMobile || item.details?.audioUrl ? (
                            <View style={[styles.clientRow, { backgroundColor: cSubBg, borderColor: cBorder }]}>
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

                                    {item.details?.audioUrl ? (
                                        <TouchableOpacity
                                            style={[
                                                styles.playBadge,
                                                {
                                                    backgroundColor: isPlaying ? '#2563EB' : ('#2563EB' + (darkModeActive ? '24' : '15')),
                                                    borderColor: '#2563EB35',
                                                },
                                            ]}
                                            onPress={() => onPlayAudio(item._id!, item.details.audioUrl)}
                                        >
                                            <Ionicons name={isPlaying ? "pause" : "play"} size={11} color={isPlaying ? "#fff" : cAccent} />
                                            <Text style={[styles.playBadgeText, { color: isPlaying ? "#fff" : cAccent }]}>
                                                {isPlaying ? "PLAYING" : "VOICE"}
                                            </Text>
                                        </TouchableOpacity>
                                    ) : null}
                                </View>
                            </View>
                        ) : null}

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
                                    {item.assignedTo?.team && (
                                        <View style={[styles.teamBadge, { backgroundColor: '#2563EB18', borderColor: '#2563EB35' }]}>
                                            <Text style={[styles.teamBadgeText, { color: cAccent }]}>{item.assignedTo.team.substring(0, 3).toUpperCase()}</Text>
                                        </View>
                                    )}
                                </View>
                            </View>
                        </View>
                    </Animated.View>
                </Pressable>
        </Swipeable>
        );
    });

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />

            {/* Deep Navy Hero Header matching Lead Details UI */}
            <View style={styles.heroWrapper}>
                <SafeAreaView style={styles.navyHero} edges={['top', 'left', 'right']}>
                    <View style={styles.heroGlow} pointerEvents="none" />

                    <View style={styles.topRow}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Activities</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={styles.whiteCountBadgeText}>{activities.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>
                                {filteredActivities.length} of {activities.length} scheduled interactions
                            </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <TouchableOpacity
                                onPress={() => setSortVisible(true)}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Sort activities"
                            >
                                <Ionicons name="swap-vertical" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => router.push("/add-activity" as any)}
                                style={[styles.heroIconBtn, { backgroundColor: '#2563EB' }]}
                                accessibilityRole="button"
                                accessibilityLabel="Add activity"
                            >
                                <Ionicons name="add" size={22} color="#FFFFFF" />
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
                            style={[styles.kpiItem, statusFilter === 'Today' && { borderColor: '#60A5FA', backgroundColor: 'rgba(96, 165, 250, 0.16)' }]}
                            onPress={() => setStatusFilter('Today')}
                        >
                            <View style={[styles.kpiIcon, { backgroundColor: 'rgba(96, 165, 250, 0.22)' }]}>
                                <Ionicons name="today" size={13} color="#60A5FA" />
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
                    <View style={styles.heroSearchBar}>
                        <Ionicons name="search" size={15} color="#94A3B8" />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search Client or Subject..."
                            placeholderTextColor="#94A3B8"
                            value={search}
                            onChangeText={setSearch}
                        />
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Clear search">
                                <Ionicons name="close-circle" size={16} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>
                </SafeAreaView>
            </View>

            {/* Type Chips & Status Dock matching Lead Details / Inbox */}
            <View style={[styles.filterBar, { backgroundColor: cardBg, borderBottomColor: cardBorder }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                    {TYPE_TABS.map((t) => {
                        const active = typeFilter === t;
                        const metaMap = isDark ? TYPE_META_DARK : TYPE_META_LIGHT;
                        const meta = metaMap[t];
                        const chipColor = meta ? meta.color : '#2563EB';
                        return (
                            <TouchableOpacity
                                key={t}
                                style={[
                                    styles.filterChip,
                                    active
                                        ? { backgroundColor: chipColor, borderColor: chipColor }
                                        : { backgroundColor: subBoxBg, borderColor: cardBorder },
                                ]}
                                onPress={() => setTypeFilter(t)}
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
                        return (
                            <TouchableOpacity
                                key={s}
                                style={[styles.dockItem, active && { borderBottomColor: accentBlue }]}
                                onPress={() => setStatusFilter(s)}
                            >
                                <Text style={[styles.dockText, { color: active ? accentBlue : mutedText }]}>{s}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            </View>

            {loading ? (
                <View style={styles.center}>
                    <ActivityIndicator size="large" color={accentBlue} />
                    <Text style={[styles.loadingText, { color: secondaryText }]}>Syncing Activities...</Text>
                </View>
            ) : (
                <FlatList
                    data={filteredActivities}
                    keyExtractor={item => item._id || Math.random().toString()}
                    renderItem={({ item }) => (
                        <ActivityCard
                            item={item}
                            onPress={() => {
                                if (activeRowRef.current) { 
                                    activeRowRef.current.close(); 
                                    activeRowRef.current = null; 
                                    return; 
                                }
                                if (item.entityId && item.entityType) {
                                    const type = item.entityType.toLowerCase();
                                    let route = `/${type}-detail` as any;
                                    
                                    // Map backend entity types to frontend file routes
                                    if (type === 'developer' || type === 'company') {
                                        route = '/company-detail';
                                    } else if (type === 'project') {
                                        route = '/project-detail';
                                    } else if (type === 'inventory') {
                                        route = '/inventory-detail';
                                    } else if (type === 'deal') {
                                        route = '/deal-detail';
                                    } else if (type === 'lead') {
                                        route = '/lead-detail';
                                    }
                                    
                                    router.push({ pathname: route, params: { id: item.entityId } });
                                }
                            }}
                            onPlayAudio={handlePlayAudio}
                            isPlaying={playingId === item._id}
                            onCall={handleCall}
                            onWhatsApp={handleWhatsApp}
                            findUser={findUser}
                            onDelete={(id) => {
                                Alert.alert("Delete Activity", "Are you sure? This cannot be undone.", [
                                    { text: "Cancel", style: "cancel" },
                                    {
                                        text: "Delete", style: "destructive", onPress: async () => {
                                            try {
                                                await deleteActivity(id);
                                                setActivities(prev => prev.filter(a => a._id !== id));
                                            } catch (e) { Alert.alert("Error", "Failed to delete"); }
                                        }
                                    }
                                ]);
                            }}
                            onEdit={(id) => router.push({ pathname: "/add-activity", params: { id } } as any)}
                            onReschedule={(act) => {
                                Alert.alert("Reschedule", "When would you like to move this to?", [
                                    { text: "Tomorrow", onPress: () => handleReschedule(act, 'tomorrow') },
                                    { text: "Next Week", onPress: () => handleReschedule(act, 'nextWeek') },
                                    { text: "Custom", onPress: () => router.push({ pathname: "/add-activity", params: { id: act._id } } as any) },
                                    { text: "Cancel", style: "cancel" }
                                ]);
                            }}
                            onComplete={(act) => {
                                console.log("[Activities] complete pressed for", act._id);
                                router.push(`/outcome?id=${act._id}` as any);
                            }}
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
                    initialNumToRender={10}
                    maxToRenderPerBatch={10}
                    windowSize={5}
                    removeClippedSubviews={true}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.5}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchActivities(1, false); }} tintColor={accentBlue} />}
                    ListFooterComponent={loading && page > 1 ? <ActivityIndicator color={accentBlue} style={{ marginVertical: 20 }} /> : null}
                    ListEmptyComponent={
                        <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={[styles.emptyIconWrap, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.16)' : '#EFF6FF', borderColor: isDark ? 'rgba(96, 165, 250, 0.28)' : '#DBEAFE' }]}>
                                <Ionicons name="calendar-outline" size={40} color={accentBlue} />
                            </View>
                            <Text style={[styles.emptyText, { color: primaryText }]}>No activities scheduled</Text>
                            <Text style={[styles.emptySub, { color: mutedText }]}>Scheduled calls, meetings, site visits & tasks will appear here.</Text>
                        </View>
                    }
                />
            )}

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortVisible(false)}>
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
                            accentColor="#2563EB"
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort activities"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Due Date', by: 'dueDate', order: 1, icon: 'calendar-outline' },
                                { label: 'Priority', by: 'priority', order: 1, icon: 'alert-circle-outline' },
                            ].map((opt: any) => {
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
                                                backgroundColor: selected ? '#2563EB18' : subBoxBg,
                                                borderColor: selected ? '#2563EB' : cardBorder,
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={20} color={selected ? '#2563EB' : mutedText} />
                                        <Text style={{ flex: 1, color: selected ? '#2563EB' : primaryText, fontWeight: selected ? '800' : '600' }}>{opt.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color="#2563EB" />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                </Pressable>
            </Modal>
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
    },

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
        paddingHorizontal: 12,
        height: 40,
        gap: 8,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    searchInput: { flex: 1, fontSize: 13, fontWeight: '600', color: '#FFFFFF', padding: 0 },

    filterBar: { borderBottomWidth: 1, paddingTop: 10 },
    filterScroll: { paddingHorizontal: 14, gap: 8, paddingBottom: 10 },
    filterChip: {
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, paddingVertical: 6,
        borderRadius: 10, borderWidth: 1, gap: 6
    },
    chipText: { fontSize: 12, fontWeight: "700" },

    statusDock: { flexDirection: 'row', paddingHorizontal: 16, gap: 20 },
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
