import { useEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import {
    View, Text, ScrollView, StyleSheet, TouchableOpacity, TextInput,
    RefreshControl, ActivityIndicator, Dimensions, Animated, Image, Alert,
    Modal, StatusBar
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useDepartment } from "@/context/DepartmentContext";
import { getActivities } from "@/services/activities.service";
import {
    AIIntelligenceStats,
    DashboardStats,
    getAIIntelligenceStats,
    getDashboardStats,
    getMarketPulse,
    getRentalCommandTelemetry,
    getTeamLeaderboard,
    MarketPulseData,
    RentalOperationsDashboardPayload,
    TeamLeaderboardEntry,
} from "@/services/dashboard.service";
import {
    AcquisitionRevenuePanel,
    AIIntelligenceROICard,
    DashboardChapter,
    LeadIntakeTrendBlock,
    MarketPulseAndPriceCard,
    RentalCommandDashboard,
    SLAComplianceCard,
    TeamLeaderboardCard,
} from "@/components/dashboard/DashboardEnterpriseModules";
import api from "@/services/api";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useNotifications } from "@/context/NotificationContext";
import { NotificationListModal } from "@/components/NotificationListModal";
import { SafeAreaView } from "react-native-safe-area-context";
import { DashboardSkeleton } from "@/components/common/ListSkeleton";
import { getFieldCommandSummary, MobileFieldSummaryPayload } from "@/services/rentalField.service";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { ActionSheetHeader } from "@/components/ActionSheetPrimitives";
import { SWEET_SPOT_PADDING, useAppWidth } from "@/utils/responsive";

const CACHE_KEY_DASHBOARD = "@cache_dashboard_stats";

function getDashColors(themeCtxOrTheme: any, isDarkModeArg?: boolean) {
    const isCtx = Boolean(themeCtxOrTheme?.theme);
    const theme = isCtx ? themeCtxOrTheme.theme : themeCtxOrTheme;
    const accents = resolveThemeAccents(isCtx ? themeCtxOrTheme : { theme: themeCtxOrTheme, isDarkMode: isDarkModeArg });
    const isDark = accents.isDark;
    return {
        isDark,
        accents,
        pageBg: isDark ? (theme?.background || '#121212') : '#F8FAFC',
        cardBg: isDark ? (theme?.card || '#181818') : '#FFFFFF',
        cardBorder: isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0',
        subBoxBg: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC',
        primaryText: isDark ? (theme?.text || '#FFFFFF') : '#0F172A',
        secondaryText: isDark ? (theme?.textSecondary || '#CBD5E1') : (theme?.textSecondary || '#475569'),
        mutedText: isDark ? (theme?.textMuted || theme?.textLight || '#94A3B8') : (theme?.textMuted || theme?.textLight || '#64748B'),
        accentBlue: accents.primary,
    };
}

const STAGE_COLORS_LIGHT: Record<string, string> = {
    incoming: "#2563EB",
    prospect: "#7C3AED",
    opportunity: "#D97706",
    negotiation: "#EA580C",
    won: "#059669",
    closed: "#059669",
};

const STAGE_COLORS_DARK: Record<string, string> = {
    incoming: "#60A5FA",
    prospect: "#A78BFA",
    opportunity: "#FBBF24",
    negotiation: "#FB923C",
    won: "#34D399",
    closed: "#34D399",
};

const SHORT_NAMES: Record<string, string> = {
    incoming: "New",
    prospect: "Pros",
    opportunity: "Oppr",
    negotiation: "Nego",
    won: "Won",
    closed: "Won",
};

function formatCompactLakhs(rawValue: any): string {
    const num = Number(rawValue || 0);
    if (!Number.isFinite(num) || num <= 0) return "₹0L";
    const lakhs = num / 100000;
    const rounded = lakhs >= 10 ? Math.round(lakhs).toString() : lakhs.toFixed(1).replace(/\.0$/, "");
    return `₹${rounded}L`;
}

function formatCompactMoneyExact(rawValue: any): string {
    const num = Number(rawValue || 0);
    if (!Number.isFinite(num) || num <= 0) return "₹0";
    if (num >= 10000000) return `₹${(num / 10000000).toFixed(2).replace(/\.?0+$/, "")}Cr`;
    if (num >= 100000) return `₹${(num / 100000).toFixed(1).replace(/\.0$/, "")}L`;
    if (num >= 1000) return `₹${Math.round(num / 1000)}K`;
    return `₹${Math.round(num)}`;
}

function formatActivityScheduleLabel(act: any): string {
    const timePart = act?.dueTime || act?.time || "";
    const candidates = [act?.dueDate, act?.performedAt, act?.createdAt];
    let datePart = "";
    for (const rawDate of candidates) {
        if (!rawDate) continue;
        const d = new Date(rawDate);
        if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 2000) {
            datePart = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
            break;
        }
    }
    if (timePart && datePart) return `${timePart} • ${datePart}`;
    return timePart || datePart || "Today";
}

function normalizeDashboardActivityDisplay(act: any) {
    const title = act?.subject || act?.title || (act?.type ? `${act.type} Follow-up` : "Follow-up");
    const schedule = formatActivityScheduleLabel(act);
    const target =
        act?.participants?.[0]?.name ||
        act?.relatedTo?.[0]?.name ||
        act?.entityName ||
        act?.target ||
        "Follow-up";
    return { title, schedule, target };
}

function normalizeAutoSuggestionsList(suggestions: any): { type?: string; text: string }[] {
    if (!suggestions) return [];
    if (Array.isArray(suggestions)) {
        return suggestions.filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0);
    }
    if (typeof suggestions === "object") {
        return [
            ...(Array.isArray(suggestions.leads) ? suggestions.leads : []),
            ...(Array.isArray(suggestions.performance) ? suggestions.performance : []),
            ...(Array.isArray(suggestions.pipeline) ? suggestions.pipeline : []),
            ...(Array.isArray(suggestions.strategy) ? suggestions.strategy : []),
        ].filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0);
    }
    return [];
}

function matchPipelineItem(list: any[] | undefined, key: string, getter: (item: any) => string) {
    const safeList = Array.isArray(list) ? list : [];
    const upperKey = key.toUpperCase();
    return safeList.find((item) => {
        const val = String(getter(item) || "").toUpperCase();
        if (upperKey === "WON") {
            return val === "WON" || val === "CLOSED" || val === "CLOSED WON";
        }
        return val === upperKey;
    });
}

const ChevronSegment = memo(({
    label,
    count,
    percentage,
    color,
    isFirst = false,
    isLast = false
}: {
    label: string;
    count: number;
    percentage: number;
    color: string;
    isFirst?: boolean;
    isLast?: boolean;
}) => {
    const { theme, isDarkMode } = useTheme();
    const { isDark, cardBg } = getDashColors(theme, isDarkMode);
    const shortLabel = SHORT_NAMES[label.toLowerCase()] || label;

    return (
        <View style={[
            styles.dashChevronSegment,
            { backgroundColor: isDark ? color + '25' : color + '14' },
            isFirst && { borderTopLeftRadius: 12, borderBottomLeftRadius: 12 },
            isLast && { borderTopRightRadius: 12, borderBottomRightRadius: 12 }
        ]}>
            <View style={styles.chevronContentCompact}>
                <Text style={[styles.dashChevronLabel, { color }]}>{shortLabel}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
                    <Text style={[styles.dashChevronCount, { color }]}>{count}</Text>
                    <Text style={[styles.dashChevronPercent, { color }]}>{percentage}%</Text>
                </View>
            </View>
            {!isLast && (
                <View
                    style={[
                        styles.dashChevronArrow,
                        { borderTopColor: cardBg, borderRightColor: cardBg },
                    ]}
                />
            )}
        </View>
    );
});

function Counter({ value, style, prefix = "", suffix = "" }: { value: number; style?: any; prefix?: string; suffix?: string }) {
    const [displayValue, setDisplayValue] = useState(0);
    useEffect(() => {
        let start = 0;
        const end = Math.max(0, Math.floor(value || 0));
        if (start === end) {
            setDisplayValue(end);
            return;
        }

        const totalMilisecInterval = 1000;
        const stepTime = Math.max(16, Math.floor(totalMilisecInterval / (end || 1)));

        const timer = setInterval(() => {
            start += Math.ceil(end / 60);
            if (start >= end) {
                setDisplayValue(end);
                clearInterval(timer);
            } else {
                setDisplayValue(start);
            }
        }, stepTime);
        return () => clearInterval(timer);
    }, [value]);
    return <Text style={style}>{prefix}{displayValue}{suffix}</Text>;
}

function ProgressRing({ progress, size = 80, strokeWidth = 8, color }: { progress: number; size?: number; strokeWidth?: number; color?: string }) {
    const themeCtx = useTheme() as any;
    const { isDark, primaryText, accentBlue } = getDashColors(themeCtx);
    const ringColor = color || accentBlue;
    const trackColor = isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';
    return (
        <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
            <View style={{
                width: size, height: size, borderRadius: size / 2,
                borderWidth: strokeWidth, borderColor: trackColor,
                position: 'absolute'
            }} />
            <View style={{
                width: size, height: size, borderRadius: size / 2,
                borderWidth: strokeWidth,
                borderColor: ringColor,
                borderLeftColor: progress > 75 ? ringColor : 'transparent',
                borderBottomColor: progress > 50 ? ringColor : 'transparent',
                borderRightColor: progress > 25 ? ringColor : 'transparent',
                borderTopColor: ringColor,
                transform: [{ rotate: '-45deg' }]
            }} />
            <View style={[styles.ringInner, { backgroundColor: 'transparent' }]}>
                <Text style={[styles.ringVal, { color: primaryText }]}>{Math.round(progress)}%</Text>
            </View>
        </View>
    );
}

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const PulseTile = memo(({ count, label, color, filter, router }: any) => {
    const { theme, isDarkMode } = useTheme();
    const { cardBg, cardBorder, primaryText, mutedText } = getDashColors(theme, isDarkMode);
    const pulseAnim = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        if (count > 0 && label === 'Overdue') {
            Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, { toValue: 1.04, duration: 1000, useNativeDriver: true }),
                    Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true })
                ])
            ).start();
        }
    }, [count, label]);

    return (
        <Animated.View style={{ flex: 1, transform: [{ scale: pulseAnim }] }}>
            <TouchableOpacity
                style={[styles.monitorTile, { borderLeftColor: color, backgroundColor: cardBg, borderColor: cardBorder }]}
                onPress={() => router.push({ pathname: "/(tabs)/activities", params: { filter } })}
            >
                <View style={styles.monitorIconBoxCompact}>
                    <Counter value={count} style={[styles.monitorValueSmall, { color: primaryText }]} />
                </View>
                <Text style={[styles.monitorLabelCompact, { color: mutedText }]} numberOfLines={2} ellipsizeMode="tail">{label}</Text>
            </TouchableOpacity>
        </Animated.View>
    );
});

const CommandLogItem = memo(({ act, idx, config, router }: any) => {
    const { theme, isDarkMode } = useTheme();
    const { subBoxBg, cardBorder, primaryText, mutedText } = getDashColors(theme, isDarkMode);
    const itemFade = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.timing(itemFade, {
            toValue: 1,
            duration: 400,
            delay: idx * 80,
            useNativeDriver: true
        }).start();
    }, [idx]);

    const { title: logTitle, schedule: logSchedule } = normalizeDashboardActivityDisplay(act);

    return (
        <Animated.View style={{ opacity: itemFade, transform: [{ translateY: itemFade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
            <TouchableOpacity
                style={[styles.logRow, { backgroundColor: subBoxBg, borderColor: cardBorder }]}
                onPress={() => {
                    if (act.entityId && act.entityType) {
                        const type = act.entityType.toLowerCase();
                        const route = `/${type}-detail` as any;
                        router.push({ pathname: route, params: { id: act.entityId } });
                    }
                }}
            >
                <View style={[styles.logIndicator, { backgroundColor: config.color, zIndex: 10 }]}>
                    <View style={styles.timelineDot} />
                </View>
                <View style={styles.timelineContent}>
                    <Text style={[styles.logSubject, { color: primaryText }]} numberOfLines={1}>{logTitle}</Text>
                    <Text style={[styles.logTime, { color: mutedText }]}>{logSchedule}</Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color={mutedText} />
            </TouchableOpacity>
        </Animated.View>
    );
});

function KPIItem({ label, value, icon, color, delay = 0, prefix = "", suffix = "" }: { label: string; value: number; icon: string; color: string; delay?: number; trend?: string; prefix?: string; suffix?: string }) {
    const { theme, isDarkMode } = useTheme();
    const { isDark, cardBg, cardBorder, primaryText, mutedText } = getDashColors(theme, isDarkMode);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(0.92)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 500, delay, useNativeDriver: true }),
            Animated.spring(scaleAnim, { toValue: 1, friction: 8, tension: 40, delay, useNativeDriver: true })
        ]).start();
    }, []);

    return (
        <Animated.View style={[styles.kpiItem, { opacity: fadeAnim, transform: [{ scale: scaleAnim }], backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={[styles.kpiCircle, { backgroundColor: color + (isDark ? "22" : "15") }]}>
                <Ionicons name={icon as any} size={17} color={color} />
            </View>
            <View style={{ flex: 1, minWidth: 56 }}>
                <Counter value={value} style={[styles.kpiItemValue, { color: primaryText }]} prefix={prefix} suffix={suffix} />
                <Text style={[styles.kpiItemLabel, { color: mutedText }]} numberOfLines={1}>{label}</Text>
            </View>
        </Animated.View>
    );
}

const IntelligenceTile = memo(({ count, label, icon, color, delay = 0, onPress }: any) => {
    const { theme, isDarkMode } = useTheme();
    const router = useRouter();
    const { isDark, cardBg, primaryText, mutedText } = getDashColors(theme, isDarkMode);
    const slideAnim = useRef(new Animated.Value(16)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(slideAnim, { toValue: 0, duration: 500, delay, useNativeDriver: true }),
            Animated.timing(opacityAnim, { toValue: 1, duration: 500, delay, useNativeDriver: true })
        ]).start();
    }, []);

    return (
        <Animated.View style={[{ flex: 1, opacity: opacityAnim, transform: [{ translateY: slideAnim }] }]}>
            <TouchableOpacity
                style={[styles.intelTile, { backgroundColor: cardBg, borderColor: isDark ? color + '45' : color + '28' }]}
                onPress={() => {
                    if (onPress) {
                        onPress();
                    } else if (label.toLowerCase().includes('future')) {
                        router.push({ pathname: "/(tabs)/leads", params: { filter: 'NFA' } });
                    } else if (label.toLowerCase().includes('engaged')) {
                        router.push({ pathname: "/(tabs)/leads", params: { filter: 'revived' } });
                    }
                }}
            >
                <View style={[styles.intelIconBox, { backgroundColor: color + (isDark ? '22' : '14') }]}>
                    <Ionicons name={icon} size={18} color={color} />
                </View>
                <View style={{ flex: 1, flexShrink: 1 }}>
                    <Counter value={count} style={[styles.intelValue, { color: primaryText }]} />
                    <Text style={[styles.intelLabel, { color: mutedText }]} numberOfLines={1}>{label}</Text>
                </View>
            </TouchableOpacity>
        </Animated.View>
    );
});

const IntelligencePulse = memo(({ revived, nfa, onNfaPress }: { revived: number; nfa: number, onNfaPress: () => void }) => {
    const { theme, isDarkMode } = useTheme();
    const { mutedText } = getDashColors(theme, isDarkMode);
    return (
        <View style={styles.intelContainer}>
            <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Intelligence Pulse</Text>
                <View style={styles.aiBadge}>
                    <Text style={styles.aiBadgeText}>AI ENGINE</Text>
                </View>
            </View>
            <View style={styles.intelGrid}>
                <IntelligenceTile count={revived} label="Leads Re-engaged" icon="refresh-circle" color="#10B981" delay={0} />
                <IntelligenceTile count={nfa} label="No Future Actions" icon="alert-circle" color="#EF4444" delay={100} onPress={onNfaPress} />
            </View>
        </View>
    );
});

const ActivityTypeGrid = memo(({ data, theme, isDarkMode }: { data: any[]; theme: any; isDarkMode?: boolean }) => {
    if (!data || data.length === 0) return null;
    const { isDark, cardBg, cardBorder, primaryText, mutedText } = getDashColors(theme, isDarkMode);
    const icons: any = { Call: 'call', WhatsApp: 'logo-whatsapp', Meeting: 'people', Note: 'document-text', Email: 'mail', Task: 'checkbox' };
    const colors: any = { Call: '#10B981', WhatsApp: '#22C55E', Meeting: '#2563EB', Note: '#F59E0B', Email: '#3B82F6', Task: '#EF4444' };

    return (
        <View style={styles.activityBreakdownRow}>
            {data.slice(0, 4).map((item, idx) => {
                const c = colors[item._id] || '#64748B';
                return (
                    <View key={idx} style={[styles.activityTypeCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                        <View style={[styles.activityTypeIcon, { backgroundColor: c + (isDark ? '24' : '15') }]}>
                            <Ionicons name={icons[item._id] || 'apps'} size={15} color={c} />
                        </View>
                        <Text style={[styles.activityTypeCount, { color: primaryText }]}>{item.count}</Text>
                        <Text style={[styles.activityTypeLabel, { color: mutedText }]}>{item._id}</Text>
                    </View>
                );
            })}
        </View>
    );
});

const LeadSourceList = memo(({ data, theme, isDarkMode }: { data: any[]; theme: any; isDarkMode?: boolean }) => {
    if (!data || data.length === 0) return null;
    const { isDark, primaryText, mutedText, accentBlue } = getDashColors(theme, isDarkMode);
    const trackBg = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    return (
        <View style={styles.sourceList}>
            {data.slice(0, 3).map((item, idx) => (
                <View key={idx} style={styles.sourceItem}>
                    <View style={styles.sourceHeader}>
                        <Text style={[styles.sourceName, { color: primaryText }]}>{item.source}</Text>
                        <Text style={[styles.sourceCount, { color: mutedText }]}>{item.count} leads</Text>
                    </View>
                    <View style={[styles.sourceBarBase, { backgroundColor: trackBg }]}>
                        <View style={[styles.sourceBarFill, { width: `${(item.count / (data[0].count || 1)) * 100}%`, backgroundColor: accentBlue }]} />
                    </View>
                </View>
            ))}
        </View>
    );
});

const AIRecommendationsList = memo(({ suggestions, theme, isDarkMode }: { suggestions: any; theme: any; isDarkMode?: boolean }) => {
    const { cardBg, cardBorder, subBoxBg, primaryText, secondaryText, mutedText, accentBlue, isDark } = getDashColors(theme, isDarkMode);
    const suggestionsList = useMemo(() => normalizeAutoSuggestionsList(suggestions), [suggestions]);

    if (suggestionsList.length === 0) return (
        <View style={[styles.insightCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.insightHeader}>
                <View style={[styles.insightIconCircle, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF' }]}>
                    <Ionicons name="bulb" size={16} color={accentBlue} />
                </View>
                <Text style={[styles.insightTitle, { color: primaryText }]}>Smart Insight</Text>
            </View>
            <Text style={[styles.insightText, { color: secondaryText }]}>Consistency is key. Focus on 'Qualified' leads to maintain a healthy deal funnel.</Text>
        </View>
    );

    return (
        <View style={[styles.recommendationsContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.sectionHeader, { color: mutedText }]}>AI Recommendations</Text>
            {suggestionsList.slice(0, 3).map((s: any, i: number) => {
                const glyphs: any = { optimization: '⚡', training: '📚', growth: '🚀', strategy: '🎯' };
                return (
                    <View key={i} style={[styles.recommendationItem, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]}>
                        <Text style={styles.recommendationGlyph}>{glyphs[s.type] || '💡'}</Text>
                        <Text style={[styles.recommendationText, { color: primaryText }]}>{s.text}</Text>
                    </View>
                );
            })}
        </View>
    );
});

const ProjectQuickList = memo(({ data, theme, isDarkMode, router }: { data: any[]; theme: any; isDarkMode?: boolean; router: any }) => {
    if (!data || data.length === 0) return null;
    const { isDark, subBoxBg, cardBorder, primaryText, mutedText, accentBlue } = getDashColors(theme, isDarkMode);
    return (
        <View style={styles.projectListContainer}>
            {data.slice(0, 3).map((proj, idx) => (
                <TouchableOpacity
                    key={idx}
                    style={[styles.miniProjCard, { backgroundColor: subBoxBg, borderColor: cardBorder, borderLeftColor: accentBlue }]}
                    onPress={() => router.push({ pathname: "/project-detail", params: { id: proj._id } })}
                >
                    <View style={styles.miniProjInfo}>
                        <Text style={[styles.miniProjName, { color: primaryText }]} numberOfLines={1}>{proj.name}</Text>
                        <Text style={[styles.miniProjLoc, { color: mutedText }]}>{proj.location || 'Primary'}</Text>
                    </View>
                    <View style={styles.miniProjStats}>
                        <View style={[styles.miniProjBadge, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF' }]}>
                            <Text style={[styles.miniProjBadgeText, { color: accentBlue }]}>{proj.units?.available || 0} Avail</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={14} color={mutedText} />
                    </View>
                </TouchableOpacity>
            ))}
        </View>
    );
});


export default function MissionControlScreen() {
    const { currentDept, config, setDepartment } = useDepartment() as any;
    const router = useRouter();
    const themeCtx = useTheme() as any;
    const { theme, isDarkMode } = themeCtx;
    const appWidth = useAppWidth();
    const { isDark, accents, pageBg, cardBg, cardBorder, subBoxBg, primaryText, secondaryText, mutedText, accentBlue } = getDashColors(themeCtx);
    const { getLookupValue } = useLookup();
    const { isAuthenticated, user } = useAuth();
    const { canView, hasRentalCapability } = usePermissions();
    const { unreadCount } = useNotifications();
    const [dashboardData, setDashboardData] = useState<DashboardStats | null>(null);
    const [aiIntelligence, setAiIntelligence] = useState<AIIntelligenceStats | null>(null);
    const [marketPulse, setMarketPulse] = useState<MarketPulseData | null>(null);
    const [leaderboard, setLeaderboard] = useState<TeamLeaderboardEntry[]>([]);
    const rentalCommandMode = currentDept === 'Rental';
    const [rentalDashboard, setRentalDashboard] = useState<RentalOperationsDashboardPayload | null>(null);
    const [rentalPerf, setRentalPerf] = useState<{ monthlyCollectionRatePercent?: number } | null>(null);
    const [rentalPeriodKey] = useState(() => new Date().toISOString().slice(0, 7));
    const [bookingStats, setBookingStats] = useState<any>(null);
    const [stats, setStats] = useState<any>({});
    const [activities, setActivities] = useState<any[]>([]);
    const [fieldSummary, setFieldSummary] = useState<MobileFieldSummaryPayload | null>(null);
    const {
        pendingCount,
        failedCount,
        conflictCount,
        migrationError,
        refreshQueueStats,
    } = useOfflineSync();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const { notifications, unreadCount: nc, markAsRead: mr, markAllAsRead: mar } = useNotifications();
    const { users, teams } = useUsers();
    const [selectedFilter, setSelectedFilter] = useState('all');
    const [scopeSearch, setScopeSearch] = useState('');
    const [showAllAgenda, setShowAllAgenda] = useState(false);
    const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
    const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);

    const fadeAnim = useRef(new Animated.Value(0)).current;
    const rotateAnim = useRef(new Animated.Value(0)).current;
    const lastFetchAtRef = useRef<number>(0);
    const lastFetchedScopeRef = useRef<string | null>(null);
    const syncDirtyRef = useRef<boolean>(false);
    const teamsRef = useRef(teams);
    teamsRef.current = teams;

    const fetchData = useCallback(async () => {
        if (!isAuthenticated) {
            setLoading(false);
            return;
        }
        try {
            const scopeCacheKey = `${CACHE_KEY_DASHBOARD}_${selectedFilter}`;
            // 1. Try Scope-Isolated Cache First (never cross-contaminate scopes)
            const cached = await AsyncStorage.getItem(scopeCacheKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                setDashboardData(parsed);
                setStats({
                    leads: (parsed.leads || []).reduce((s: number, l: any) => s + l.count, 0),
                    deals: (parsed.deals || []).reduce((s: number, d: any) => s + d.count, 0),
                    inventory: (parsed.inventoryHealth || []).reduce((s: number, i: any) => s + i.count, 0),
                    projects: parsed.projects || 0,
                    rawProjects: [],
                    rawInventory: []
                });
                setLoading(false);
                Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
            }

            const params: { userId?: string; teamId?: string } = {};
            if (selectedFilter !== 'all') {
                const isTeam = teamsRef.current?.some(t => t.id === selectedFilter || t._id === selectedFilter);
                if (isTeam) params.teamId = selectedFilter;
                else params.userId = selectedFilter;
            }

            const activityParams: Record<string, any> = { status: 'Pending', limit: 5 };
            if (params.userId) activityParams.assignedTo = params.userId;
            if (params.teamId) activityParams.teamId = params.teamId;

            const wantClassic = (
                canView('leads') ||
                canView('deals') ||
                canView('inventory') ||
                canView('projects') ||
                canView('activities')
            );
            const wantBookings = canView('bookings') || canView('deals');
            const wantField = hasRentalCapability('view');

            // 2. Parallel Fetching for Fresh Scoped Data
            const [actvRes, dsRes, rfRes, bStatsRes, aiRes, pulseRes, lbRes] = await Promise.all([
                wantClassic ? getActivities(activityParams).catch(() => null) : Promise.resolve(null),
                wantClassic ? getDashboardStats(params).catch(() => null) : Promise.resolve(null),
                wantField ? getFieldCommandSummary().catch(() => null) : Promise.resolve(null),
                wantBookings ? api.get("/bookings/dashboard/stats", { params }).catch(() => null) : Promise.resolve(null),
                wantClassic && typeof getAIIntelligenceStats === 'function' ? getAIIntelligenceStats(params).catch(() => null) : Promise.resolve(null),
                wantClassic && typeof getMarketPulse === 'function' ? getMarketPulse(5).catch(() => null) : Promise.resolve(null),
                wantClassic && typeof getTeamLeaderboard === 'function' ? getTeamLeaderboard(5, params).catch(() => []) : Promise.resolve([]),
            ]);

            if (aiRes !== undefined) setAiIntelligence(aiRes);
            if (pulseRes) setMarketPulse(pulseRes);
            if (Array.isArray(lbRes)) setLeaderboard(lbRes);

            if (wantField && rfRes) {
                setFieldSummary(rfRes);
            }
            const liveBStats = bStatsRes?.data?.data || (bStatsRes?.data?.totalBookings !== undefined ? bStatsRes.data : null);
            if (liveBStats) {
                setBookingStats(liveBStats);
            }
            refreshQueueStats().catch(() => {});

            if (actvRes) {
                const actData = actvRes?.data ?? actvRes?.records ?? [];
                setActivities(Array.isArray(actData) ? actData : []);
            }

            if (dsRes && dsRes.data && (dsRes.data as any).success !== false) {
                const data = dsRes.data;
                setDashboardData(data);

                // Update Scope-Isolated Cache
                AsyncStorage.setItem(scopeCacheKey, JSON.stringify(data)).catch(() => { });

                const mtdBookingsCount = (data as any)?.mtdBookings
                    ? (data as any).mtdBookings.reduce((s: number, b: any) => s + (b.count || 0), 0)
                    : 0;
                const projList = Array.isArray(data.projectList) ? data.projectList : [];

                setStats({
                    leads: (data.leads || []).reduce((s: number, l: any) => s + l.count, 0),
                    deals: (data.deals || []).reduce((s: number, d: any) => s + d.count, 0),
                    inventory: (data.inventoryHealth || []).reduce((s: number, i: any) => s + i.count, 0),
                    projects: data.projects || 0,
                    bookings: liveBStats?.activeBookings ?? liveBStats?.totalBookings ?? mtdBookingsCount,
                    rawProjects: projList,
                    rawInventory: []
                });
            } else if (dsRes && (dsRes.data as any).success === false) {
                console.warn("[Mission Control] Backend returned success:false", (dsRes.data as any).error);
            } else if (liveBStats) {
                setStats((prev: any) => ({
                    ...prev,
                    bookings: liveBStats.activeBookings ?? liveBStats.totalBookings ?? prev.bookings ?? 0,
                }));
            }

            lastFetchAtRef.current = Date.now();
            lastFetchedScopeRef.current = selectedFilter;
            syncDirtyRef.current = false;
            Animated.timing(fadeAnim, {
                toValue: 1,
                duration: 800,
                useNativeDriver: true
            }).start();
        } catch (e) {
            console.warn("Mission Control fetch error:", e);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [fadeAnim, selectedFilter, isAuthenticated, canView, hasRentalCapability, refreshQueueStats]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (
                lastFetchAtRef.current === 0 ||
                lastFetchedScopeRef.current !== selectedFilter ||
                syncDirtyRef.current ||
                now - lastFetchAtRef.current > 60000
            ) {
                fetchData();
            }
        }, [fetchData, selectedFilter])
    );

    // Global Sync Listener
    useEffect(() => {
        const { DeviceEventEmitter } = require('react-native');
        const { SyncEvents } = require("@/utils/sync-events");

        const handleSync = (detail: any) => {
            console.log("[Dashboard] Sync event received, refreshing stats:", detail);
            syncDirtyRef.current = true;
            fetchData();
        };

        const subs = [
            DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync),
            DeviceEventEmitter.addListener(SyncEvents.LEAD_UPDATED, handleSync),
            DeviceEventEmitter.addListener(SyncEvents.DEAL_UPDATED, handleSync),
            DeviceEventEmitter.addListener(SyncEvents.INVENTORY_UPDATED, handleSync)
        ];

        return () => {
            subs.forEach(s => s.remove());
        };
    }, [fetchData]);

    useEffect(() => {
        if (!isAuthenticated || (currentDept !== 'Rental' && currentDept !== 'All') || typeof getRentalCommandTelemetry !== 'function') return;
        let cancelled = false;
        getRentalCommandTelemetry(rentalPeriodKey)
            .then(({ dashboard, performance }) => {
                if (cancelled) return;
                setRentalDashboard(dashboard);
                setRentalPerf(performance);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isAuthenticated, currentDept, rentalPeriodKey]);

    const dashPalette = useMemo(
        () => ({
            isDark,
            cardBg,
            cardBorder,
            subBoxBg,
            primaryText,
            secondaryText,
            mutedText,
            accentBlue,
        }),
        [isDark, cardBg, cardBorder, subBoxBg, primaryText, secondaryText, mutedText, accentBlue]
    );

    const getFilterLabel = () => {
        if (selectedFilter === 'all') return "Enterprise Analytics";
        const team = teams.find(t => t._id === selectedFilter || t.id === selectedFilter);
        if (team) return `Team: ${team.name}`;
        const foundUser = users.find(u => u._id === selectedFilter || u.id === selectedFilter);
        if (foundUser) return `Me: ${foundUser.fullName}`;
        return "Custom Scope";
    };

    const renderSalesDashboard = () => {
        const dueTodayCount =
            Number(dashboardData?.activities?.overdue || 0) +
            Number(dashboardData?.activities?.today || 0);
        const dealTotal = Number(stats.deals || 0);
        const nfaAlertCount = Number(dashboardData?.nfaCount || 0);
        const overdueAlertCount = Number(dashboardData?.activities?.overdue || 0);
        const riskCount = nfaAlertCount + overdueAlertCount;
        const hotLeadsCount = dashboardData?.aiAlertHub?.hotLeads?.length || 0;
        const recentEventCount =
            dashboardData?.recentActivityFeed?.length || activities.length || 0;

        return (
            <View>
                {/* CHAPTER 1: PIPELINES, REVENUE & MARKET (PRIORITIZED ABOVE DAILY EXECUTION) */}
                <DashboardChapter
                    eyebrow="REVENUE & MARKET"
                    title="Pipelines, Revenue & Market"
                    subtitle="Lead pipeline, deal funnel, telemetry & market pulse"
                    icon="git-network-outline"
                    badgeText={`${dealTotal} Deals`}
                    palette={dashPalette}
                >
                    <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                        <View style={styles.pipeHeaderRow}>
                            <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Lead Pipeline</Text>
                            <View style={[styles.pipeBadge, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]}>
                                <Text style={[styles.pipeBadgeText, { color: primaryText }]}>{stats.leads || 0}</Text>
                            </View>
                        </View>
                        <View style={styles.segmentedPipeline}>
                            {['INCOMING', 'PROSPECT', 'OPPORTUNITY', 'NEGOTIATION', 'WON'].map((cat, idx) => {
                                const item = matchPipelineItem(dashboardData?.leads, cat, (l) => l.status) || { count: 0 };
                                const colors = ["#2563EB", "#3B82F6", "#60A5FA", "#8B5CF6", "#10B981"];
                                return (
                                    <View key={idx} style={{ flex: Math.max(item.count, 0.5), minWidth: 20 }}>
                                        <View style={styles.segHeader}>
                                            <Text style={[styles.segCount, { color: primaryText }]}>{item.count}</Text>
                                            <Text style={[styles.segLabel, { color: mutedText }]} numberOfLines={1}>{cat === 'WON' ? 'W' : cat[0]}</Text>
                                        </View>
                                        <View style={[styles.segBar, { backgroundColor: colors[idx % colors.length] }]} />
                                    </View>
                                );
                            })}
                        </View>
                        <View style={styles.segLabelsRow}>
                            {['Inc.', 'Pros.', 'Opp.', 'Neg.', 'Won'].map((s, i) => (
                                <Text key={i} style={[styles.segLabelMuted, { color: mutedText }]}>{s}</Text>
                            ))}
                        </View>
                        <LeadIntakeTrendBlock leadTrend={dashboardData?.leadTrend} palette={dashPalette} />
                        {dashboardData?.leadSourceStats && dashboardData.leadSourceStats.length > 0 && (
                            <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: cardBorder }}>
                                <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 10 }]}>Top Lead Sources</Text>
                                <LeadSourceList data={dashboardData.leadSourceStats} theme={theme} isDarkMode={isDarkMode} />
                            </View>
                        )}
                    </View>

                    <AcquisitionRevenuePanel
                        dashboardData={dashboardData}
                        palette={dashPalette}
                        onOpenDeals={() => router.push("/(tabs)/deals")}
                        showLeadIntake={false}
                        dealPipelineNode={
                            <View>
                                <View style={styles.pipeHeaderRow}>
                                    <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Deal Pipeline</Text>
                                    <TouchableOpacity onPress={() => router.push("/(tabs)/deals")}>
                                        <Text style={[styles.pipeTotal, { color: accentBlue, fontWeight: '800' }]}>View All</Text>
                                    </TouchableOpacity>
                                </View>

                                <View style={styles.dashboardChevronContainer}>
                                    {['INCOMING', 'PROSPECT', 'OPPORTUNITY', 'NEGOTIATION', 'WON'].map((cat, idx) => {
                                        const item = matchPipelineItem(dashboardData?.deals, cat, (d) => d.stage) || { count: 0 };
                                        const total = dashboardData?.deals?.reduce((acc: number, d: any) => acc + d.count, 0) || 1;
                                        const colors = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
                                        return (
                                            <ChevronSegment
                                                key={idx}
                                                label={cat}
                                                count={item.count}
                                                percentage={Math.round((item.count / total) * 100)}
                                                color={colors[cat.toLowerCase()] || '#2563EB'}
                                                isFirst={idx === 0}
                                                isLast={idx === 4}
                                            />
                                        );
                                    })}
                                </View>

                                <View style={[styles.funnelFooterRow, { borderTopColor: cardBorder }]}>
                                    <View style={styles.funnelStatItem}>
                                        <Text style={[styles.funnelStatVal, { color: primaryText }]}>
                                            ₹{(((matchPipelineItem(dashboardData?.deals, 'WON', (d) => d.stage)?.value) || dashboardData?.performance?.achieved || 0) / 10000000).toFixed(1)}Cr
                                        </Text>
                                        <Text style={[styles.funnelStatLab, { color: mutedText }]}>Won Value</Text>
                                    </View>
                                    <View style={[styles.funnelStatDivider, { backgroundColor: cardBorder }]} />
                                    <View style={styles.funnelStatItem}>
                                        <Text style={[styles.funnelStatVal, { color: primaryText }]}>{dashboardData?.performance?.conversion || 0}%</Text>
                                        <Text style={[styles.funnelStatLab, { color: mutedText }]}>Win Rate</Text>
                                    </View>
                                </View>
                            </View>
                        }
                        marketPulse={{
                            pulse: marketPulse,
                            priceTrendDeals: dashboardData?.priceTrendDeals,
                        }}
                    />
                </DashboardChapter>

                {/* CHAPTER 2: ACTIVITIES, EXECUTION & SLA (COMBINED EXECUTION + FOLLOW-UP RISK) */}
                <DashboardChapter
                    eyebrow="DAILY EXECUTION & SLA"
                    title="Activities, Execution & SLA"
                    subtitle="Monitor, agenda, follow-up risk, mix & log"
                    icon="flash-outline"
                    badgeText={
                        riskCount > 0 && dueTodayCount > 0
                            ? `${dueTodayCount} Due • ${riskCount} Risk`
                            : riskCount > 0
                              ? `${riskCount} At Risk`
                              : dueTodayCount > 0
                                ? `${dueTodayCount} Due`
                                : `${recentEventCount} Logged`
                    }
                    palette={dashPalette}
                >
                    {/* Activity Monitor (Urgency Based) */}
                    <View style={styles.monitorContainer}>
                        <View style={styles.sectionHeaderRow}>
                            <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Activity Monitor</Text>
                            <View style={[styles.liveIndicator, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2' }]}>
                                <View style={[styles.dot, { backgroundColor: '#EF4444' }]} />
                                <Text style={[styles.liveText, { color: '#EF4444' }]}>LIVE</Text>
                            </View>
                        </View>
                        <View style={styles.monitorGrid}>
                            <PulseTile count={dashboardData?.activities?.overdue || 0} label="Overdue" color="#EF4444" filter="Overdue" router={router} />
                            <PulseTile count={dashboardData?.activities?.today || 0} label="Today" color="#F59E0B" filter="Today" router={router} />
                            <PulseTile count={dashboardData?.activities?.upcoming || 0} label="Upcoming" color={accentBlue} filter="Upcoming" router={router} />
                        </View>

                        {/* ACTION FOCUS: TODAY'S AGENDA */}
                        {activities && activities.length > 0 ? (
                            <View style={{ marginTop: 14, gap: 8 }}>
                                <Text style={{ fontSize: 11, fontWeight: '800', color: mutedText, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.6 }}>Your Next Actions</Text>
                                {activities.slice(0, 3).map((act, i) => {
                                    const normalized = normalizeDashboardActivityDisplay(act);
                                    return (
                                        <TouchableOpacity
                                            key={act._id || i}
                                            style={[styles.nextActionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}
                                            onPress={() => {
                                                if (act.entityId && act.entityType) {
                                                    router.push({ pathname: `/${act.entityType.toLowerCase()}-detail` as any, params: { id: act.entityId } });
                                                } else {
                                                    router.push("/(tabs)/activities?filter=Today");
                                                }
                                            }}
                                        >
                                            <View style={[styles.nextActionIconWrap, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF' }]}>
                                                <Ionicons name={act.type === 'Call' ? 'call' : act.type === 'Meeting' ? 'people' : 'calendar'} size={17} color={accentBlue} />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ color: primaryText, fontWeight: '700', fontSize: 13 }} numberOfLines={1}>{normalized.title}</Text>
                                                <Text style={{ color: secondaryText, fontSize: 11, marginTop: 2 }} numberOfLines={1}>{normalized.schedule} • {normalized.target}</Text>
                                            </View>
                                            <Ionicons name="chevron-forward" size={16} color={mutedText} />
                                        </TouchableOpacity>
                                    );
                                })}
                                {activities.length > 3 && (
                                    <TouchableOpacity onPress={() => router.push("/(tabs)/activities?filter=Today")}>
                                        <Text style={{ color: accentBlue, fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 6 }}>View {activities.length - 3} more actions</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        ) : (
                            <View style={[styles.emptyAgendaCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                <Text style={{ color: mutedText, fontSize: 12, fontWeight: '600' }}>Inbox Zero! No pending actions for today.</Text>
                            </View>
                        )}
                    </View>

                    {/* High-Value Agenda Section (Top 5 with Expand Toggle) */}
                    {(() => {
                        const agendaItems = [
                            ...(dashboardData?.agenda?.siteVisits || []).map((sv: any, idx: number) => ({
                                kind: 'visit' as const,
                                key: sv._id || sv.id || `sv-${idx}`,
                                data: sv,
                            })),
                            ...(dashboardData?.agenda?.tasks || []).map((t: any, idx: number) => ({
                                kind: 'task' as const,
                                key: t._id || t.id || `task-${idx}`,
                                data: t,
                            })),
                        ];
                        if (agendaItems.length === 0) return null;
                        const visibleAgenda = showAllAgenda ? agendaItems : agendaItems.slice(0, 5);
                        return (
                            <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                <View style={styles.pipeHeaderRow}>
                                    <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>High-Value Agenda</Text>
                                    <View style={[styles.pipeBadge, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]}>
                                        <Text style={[styles.pipeBadgeText, { color: primaryText }]}>{agendaItems.length}</Text>
                                    </View>
                                </View>
                                {visibleAgenda.map((item, idx) => {
                                    const isLast = idx === visibleAgenda.length - 1;
                                    if (item.kind === 'visit') {
                                        const sv = item.data;
                                        return (
                                            <View key={item.key} style={[styles.agendaItem, { borderBottomColor: cardBorder, borderBottomWidth: isLast ? 0 : 1 }]}>
                                                <View style={[styles.agendaIcon, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5' }]}>
                                                    <Ionicons name="navigate" size={16} color={isDark ? '#34D399' : "#10B981"} />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.agendaTitle, { color: primaryText }]}>{sv.target}</Text>
                                                    <Text style={[styles.agendaSub, { color: secondaryText }]}>{sv.client} • {sv.time}</Text>
                                                </View>
                                                <View style={[styles.activeTag, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#10B981' }]}>
                                                    <Text style={[styles.activeTagText, { color: isDark ? '#34D399' : '#fff' }]}>VISIT</Text>
                                                </View>
                                            </View>
                                        );
                                    }
                                    const t = item.data;
                                    return (
                                        <View key={item.key} style={[styles.agendaItem, { borderBottomColor: cardBorder, borderBottomWidth: isLast ? 0 : 1 }]}>
                                            <View style={[styles.agendaIcon, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF' }]}>
                                                <Ionicons name="call" size={16} color={accentBlue} />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.agendaTitle, { color: primaryText }]}>{t.title}</Text>
                                                <Text style={[styles.agendaSub, { color: secondaryText }]}>{t.target} • {t.time}</Text>
                                            </View>
                                            <View style={[styles.statusTag, { backgroundColor: t.status === 'overdue' ? (isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEE2E2') : subBoxBg }]}>
                                                <Text style={[styles.statusTagText, { color: t.status === 'overdue' ? (isDark ? '#F87171' : '#EF4444') : mutedText }]}>{(t.status || 'PENDING').toUpperCase()}</Text>
                                            </View>
                                        </View>
                                    );
                                })}
                                {agendaItems.length > 5 && (
                                    <TouchableOpacity
                                        onPress={() => setShowAllAgenda((prev) => !prev)}
                                        style={[styles.agendaToggleBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]}
                                        accessibilityRole="button"
                                        accessibilityLabel={showAllAgenda ? "Show fewer high-value agenda items" : `View all ${agendaItems.length} high-value agenda items`}
                                    >
                                        <Text style={{ color: accentBlue, fontSize: 12.5, fontWeight: '800' }}>
                                            {showAllAgenda
                                                ? "Show top 5 agenda items"
                                                : `View all ${agendaItems.length} agenda items (+${agendaItems.length - 5} more)`}
                                        </Text>
                                        <Ionicons name={showAllAgenda ? "chevron-up" : "chevron-down"} size={14} color={accentBlue} />
                                    </TouchableOpacity>
                                )}
                            </View>
                        );
                    })()}

                    {/* Follow-up Risk, Recovery Pulse & SLA Compliance (Unified) */}
                    <IntelligencePulse
                        revived={dashboardData?.reengagedCount || 0}
                        nfa={dashboardData?.nfaCount || 0}
                        onNfaPress={() => {
                            Alert.alert("No Future Actions", `There are ${dashboardData?.nfaCount || 0} leads requiring attention. View them now?`, [
                                { text: "Later", style: "cancel" },
                                { text: "View Leads", onPress: () => router.push({ pathname: "/(tabs)/leads", params: { filter: 'NFA' } }) }
                            ]);
                        }}
                    />

                    <SLAComplianceCard
                        nfaCount={dashboardData?.nfaCount || 0}
                        overdueCount={dashboardData?.activities?.overdue || 0}
                        palette={dashPalette}
                        onPressUntouched={() => router.push({ pathname: "/(tabs)/leads", params: { filter: "NFA" } })}
                        onPressOverdue={() => router.push({ pathname: "/(tabs)/activities", params: { filter: "Overdue" } })}
                    />

                    {dashboardData?.aiAlertHub?.followupFailure && dashboardData.aiAlertHub.followupFailure.length > 0 && (
                        <View style={styles.alertHubContainer}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                                {dashboardData.aiAlertHub.followupFailure.map((alert: any) => (
                                    <TouchableOpacity
                                        key={alert.id}
                                        style={[
                                            styles.alertCard,
                                            {
                                                width: appWidth - SWEET_SPOT_PADDING * 2,
                                                borderColor: isDark ? 'rgba(248, 113, 113, 0.4)' : '#FCA5A5',
                                                borderLeftColor: '#EF4444',
                                                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.10)' : '#FEF2F2',
                                            },
                                        ]}
                                        onPress={() => router.push({ pathname: "/(tabs)/leads", params: { filter: 'NFA' } })}
                                        activeOpacity={0.75}
                                    >
                                        <View style={[styles.alertIcon, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2' }]}>
                                            <Ionicons name="warning" size={18} color="#EF4444" />
                                        </View>
                                        <View style={{ flex: 1, paddingRight: 4 }}>
                                            <Text style={[styles.alertTitle, { color: primaryText }]} numberOfLines={1}>{alert.title}</Text>
                                            <Text style={[styles.alertMsg, { color: secondaryText }]} numberOfLines={3}>{alert.message}</Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={14} color={mutedText} />
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    )}

                    {/* Weekly Activity Mix */}
                    {dashboardData?.activityTypeBreakdown && dashboardData.activityTypeBreakdown.length > 0 && (
                        <View style={styles.sectionContainer}>
                            <Text style={[styles.sectionHeader, { color: mutedText }]}>Weekly Activity Mix</Text>
                            <ActivityTypeGrid data={dashboardData.activityTypeBreakdown} theme={theme} isDarkMode={isDarkMode} />
                        </View>
                    )}

                    {/* Command Log (Recent Events) grouped right inside Activities */}
                    {(canView('activities') || canView('leads')) && (
                        <View style={[styles.activityBox, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>Command Log (Recent Events)</Text>
                            {dashboardData?.recentActivityFeed?.length ? (
                                <View style={styles.timelineContainer}>
                                    <View style={[styles.timelineLine, { backgroundColor: cardBorder }]} />
                                    {dashboardData.recentActivityFeed.slice(0, 6).map((act, idx) => {
                                        const aColor: any = { Call: '#10B981', WhatsApp: '#25D366', Meeting: '#2563EB', Note: '#F59E0B', Email: '#3B82F6', Site_Visit: '#8B5CF6' };
                                        const itemConfig = { color: aColor[act.type] || accentBlue };
                                        return <CommandLogItem key={idx} act={act} idx={idx} config={itemConfig} router={router} />;
                                    })}
                                </View>
                            ) : activities.length > 0 ? (
                                <View style={styles.timelineContainer}>
                                    <View style={[styles.timelineLine, { backgroundColor: cardBorder }]} />
                                    {activities.map((act, idx) => (
                                        <CommandLogItem key={act._id || idx} act={act} idx={idx} config={config} router={router} />
                                    ))}
                                </View>
                            ) : (
                                <Text style={[styles.emptyText, { color: mutedText }]}>Standing by... No logs reported.</Text>
                            )}
                        </View>
                    )}
                </DashboardChapter>

                {/* CHAPTER 3: AI INTELLIGENCE & RECOMMENDATIONS */}
                <DashboardChapter
                    eyebrow="AI COPILOT"
                    title="AI Hot Leads & Insights"
                    subtitle="Hot prospects, portfolio ROI & next-best actions"
                    icon="sparkles-outline"
                    badgeText={hotLeadsCount > 0 ? `${hotLeadsCount} Hot` : "Active"}
                    palette={dashPalette}
                >
                    {dashboardData?.aiAlertHub?.hotLeads && dashboardData.aiAlertHub.hotLeads.length > 0 && (
                        <View style={{ marginBottom: 14 }}>
                            <View style={styles.sectionHeaderRow}>
                                <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>AI Hot Leads</Text>
                                <View style={[styles.callNowPill, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEF2F2' }]}>
                                    <Text style={{ color: isDark ? '#F87171' : '#EF4444', fontSize: 10, fontWeight: '800' }}>CALL NOW</Text>
                                </View>
                            </View>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                                {dashboardData.aiAlertHub.hotLeads.map((lead: any, idx: number) => (
                                    <TouchableOpacity
                                        key={lead.id || idx}
                                        style={[
                                            styles.hotLeadCard,
                                            {
                                                backgroundColor: cardBg,
                                                borderColor: isDark ? 'rgba(248, 113, 113, 0.32)' : '#FECACA',
                                            },
                                        ]}
                                        onPress={() =>
                                            lead?.entityId
                                                ? router.push({ pathname: "/lead-detail", params: { id: lead.entityId } })
                                                : router.push({ pathname: "/(tabs)/leads", params: { filter: "hot" } })
                                        }
                                    >
                                        <Text style={{ color: primaryText, fontWeight: '800', fontSize: 14, marginBottom: 4 }} numberOfLines={1}>{lead.title || 'Hot Prospect'}</Text>
                                        <Text style={{ color: secondaryText, fontSize: 12, marginBottom: 12 }} numberOfLines={2}>{lead.message}</Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <Ionicons name="call" size={14} color={isDark ? '#34D399' : '#10B981'} />
                                            <Text style={{ color: isDark ? '#34D399' : '#10B981', fontSize: 12, fontWeight: '800' }}>Engage Immediately</Text>
                                        </View>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    )}

                    <AIIntelligenceROICard
                        stats={aiIntelligence}
                        palette={dashPalette}
                    />

                    <AIRecommendationsList suggestions={dashboardData?.autoSuggestions} theme={theme} isDarkMode={isDarkMode} />
                </DashboardChapter>

                {/* CHAPTER 5: TEAM LEADERBOARD */}
                {leaderboard.length > 0 && (
                    <DashboardChapter
                        eyebrow="TEAM PERFORMANCE"
                        title="Leaderboard & Output"
                        subtitle="Live 7-day execution rankings"
                        icon="trophy-outline"
                        badgeText={`Top ${Math.min(leaderboard.length, 5)}`}
                        palette={dashPalette}
                    >
                        <TeamLeaderboardCard
                            entries={leaderboard}
                            palette={dashPalette}
                        />
                    </DashboardChapter>
                )}
            </View>
        );
    };

    const renderInventoryDashboard = () => {
        const total = stats.inventory || 0;
        const available = dashboardData?.inventoryHealth?.find(i => i.status === 'Available')?.count || 0;
        const blocked = dashboardData?.inventoryHealth?.find(i => i.status === 'Blocked')?.count || 0;
        const sold = dashboardData?.inventoryHealth?.find(i => i.status === 'Sold')?.count || 0;

        const projectTotal = stats.projects || 0;
        const activeProjects = stats.rawProjects?.filter((p: any) => p.status === 'Active' || (getLookupValue("Status", p.status) === 'Active')).length || projectTotal;
        const barTrackBg = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';

        return (
            <DashboardChapter
                eyebrow="INVENTORY SUITE"
                title="Projects & Unit Stock"
                subtitle="Availability, blocked units & launch health"
                icon="cube-outline"
                badgeText={`${total} Units`}
                palette={dashPalette}
            >
                {/* 6. Project Overview Widget */}
                <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <Text style={[styles.sectionHeader, { color: mutedText }]}>Project Overview</Text>
                    <View style={styles.projGrid}>
                        <View style={styles.projStat}>
                            <Text style={[styles.projVal, { color: primaryText }]}>{projectTotal}</Text>
                            <Text style={[styles.projLab, { color: mutedText }]}>Total Projects</Text>
                        </View>
                        <View style={styles.projStat}>
                            <Text style={[styles.projVal, { color: isDark ? '#34D399' : '#10B981' }]}>{activeProjects}</Text>
                            <Text style={[styles.projLab, { color: mutedText }]}>Active</Text>
                        </View>
                    </View>
                    <View style={[styles.stackedBar, { backgroundColor: barTrackBg }]}>
                        <View style={[styles.stackFill, { flex: sold || 1, backgroundColor: "#10B981" }]} />
                        <View style={[styles.stackFill, { flex: available || 1, backgroundColor: "#2563EB" }]} />
                    </View>
                    <View style={styles.stackLabelRow}>
                        <Text style={[styles.stackLabText, { color: mutedText }]}>Units Sold ({Math.round((sold / (total || 1)) * 100)}%)</Text>
                        <Text style={[styles.stackLabText, { color: mutedText }]}>Available ({Math.round((available / (total || 1)) * 100)}%)</Text>
                    </View>
                </View>

                {/* 7. Inventory Health Snapshot */}
                <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <Text style={[styles.sectionHeader, { color: mutedText }]}>Inventory Health</Text>
                    <View style={styles.healthBars}>
                        {[
                            { label: 'Available', val: available, color: accentBlue },
                            { label: 'Blocked', val: blocked, color: '#F59E0B' },
                            { label: 'Sold', val: sold, color: '#10B981' }
                        ].map((item, idx) => (
                            <View key={idx} style={styles.healthItem}>
                                <View style={styles.healthTextRow}>
                                    <Text style={[styles.healthLab, { color: primaryText }]}>{item.label}</Text>
                                    <Text style={[styles.healthCount, { color: mutedText }]}>{item.val}</Text>
                                </View>
                                <View style={[styles.healthBarBase, { backgroundColor: barTrackBg }]}>
                                    <View style={[styles.healthBarFill, { width: `${(item.val / (total || 1)) * 100}%`, backgroundColor: item.color }]} />
                                </View>
                            </View>
                        ))}
                    </View>
                </View>

                {/* Project Quick List */}
                {dashboardData?.projectList && dashboardData.projectList.length > 0 && (
                    <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                        <View style={styles.pipeHeaderRow}>
                            <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Recent Projects</Text>
                            <TouchableOpacity onPress={() => router.push("/(tabs)/projects")}>
                                <Text style={[styles.pipeTotal, { color: accentBlue, fontWeight: '800' }]}>View All</Text>
                            </TouchableOpacity>
                        </View>
                        <ProjectQuickList data={dashboardData.projectList} theme={theme} isDarkMode={isDarkMode} router={router} />
                    </View>
                )}

                <TouchableOpacity style={[styles.actionBtn, { backgroundColor: "#F59E0B" }]} onPress={() => router.push("/add-project")}>
                    <Ionicons name="business" size={22} color="#fff" />
                    <Text style={styles.actionBtnText}>Add New Project</Text>
                </TouchableOpacity>
            </DashboardChapter>
        );
    };

    const renderRentalFieldSection = () => {
        if (!hasRentalCapability('view')) return null;

        const fieldCards = [
            hasRentalCapability('inspections') && {
                key: 'inspections',
                label: 'Inspections',
                value: String(fieldSummary?.pendingInspections?.length ?? 0),
                sub: 'Scheduled / In Progress',
                icon: 'clipboard-outline',
                color: '#7C3AED',
                route: '/rental/inspection',
            },
            hasRentalCapability('mandatesConsent') && {
                key: 'mandates',
                label: 'Mandates & Heartbeat',
                value: String(fieldSummary?.mandatesForConsentAndHeartbeat?.length ?? 0),
                sub: 'Consent & 72h Pulse',
                icon: 'document-lock-outline',
                color: '#0F766E',
                route: '/rental/mandate-consent',
            },
            hasRentalCapability('visitTours') && {
                key: 'visits',
                label: 'RM Visit Tours',
                value: String(fieldSummary?.todayVisitBatches?.length ?? 0),
                sub: 'Multi-Property Stops',
                icon: 'navigate-outline',
                color: '#2563EB',
                route: '/rental/visit-tours',
            },
            hasRentalCapability('handovers') && {
                key: 'handovers',
                label: 'Handovers (In/Out)',
                value: String(fieldSummary?.pendingHandovers?.length ?? 0),
                sub: 'Meters, Keys & Photos',
                icon: 'key-outline',
                color: '#D97706',
                route: '/rental/handover',
            },
            hasRentalCapability('incentives') && {
                key: 'incentives',
                label: 'Incentives Wallet',
                value: `₹${Number(fieldSummary?.incentiveWallet?.eligible || 0).toLocaleString('en-IN')}`,
                sub: 'Eligible Payouts',
                icon: 'wallet-outline',
                color: '#059669',
                route: '/rental/incentives',
            },
        ].filter(Boolean) as Array<{
            key: string;
            label: string;
            value: string;
            sub: string;
            icon: string;
            color: string;
            route: string;
        }>;

        const isErrorQueue = conflictCount > 0 || failedCount > 0 || Boolean(migrationError);

        return (
            <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder, marginBottom: 20 }]}>
                <View style={styles.pipeHeaderRow}>
                    <View>
                        <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 2 }]}>RENTAL & FIELD OPS</Text>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: primaryText }}>
                            Field Operations Suite
                        </Text>
                    </View>
                    <TouchableOpacity
                        style={{ backgroundColor: isDark ? 'rgba(15, 118, 110, 0.25)' : '#0F766E18', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}
                        onPress={() => router.push('/(tabs)/activities?field=today' as any)}
                    >
                        <Text style={{ color: isDark ? '#5EEAD4' : '#0F766E', fontSize: 11, fontWeight: '800' }}>
                            FIELD QUEUE
                        </Text>
                    </TouchableOpacity>
                </View>

                {(pendingCount > 0 || failedCount > 0 || conflictCount > 0 || Boolean(migrationError)) && (
                    <TouchableOpacity
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            padding: 10,
                            borderRadius: 12,
                            marginBottom: 12,
                            backgroundColor: isErrorQueue
                                ? (isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2')
                                : (isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB'),
                            borderWidth: 1,
                            borderColor: isErrorQueue
                                ? (isDark ? 'rgba(248, 113, 113, 0.35)' : '#FCA5A5')
                                : (isDark ? 'rgba(251, 191, 36, 0.35)' : '#FCD34D'),
                        }}
                        onPress={() => router.push('/(tabs)/activities?field=today' as any)}
                    >
                        <Ionicons
                            name={isErrorQueue ? 'alert-circle' : 'cloud-upload-outline'}
                            size={16}
                            color={isErrorQueue ? '#EF4444' : '#F59E0B'}
                        />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: isErrorQueue ? (isDark ? '#FCA5A5' : '#991B1B') : (isDark ? '#FCD34D' : '#92400E'), flex: 1 }}>
                            {migrationError
                                ? 'Offline Queue issue detected · Tap to inspect & sync'
                                : `Offline Queue: ${pendingCount} pending · ${failedCount} failed · ${conflictCount} conflicts`}
                        </Text>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: accentBlue }}>Sync</Text>
                    </TouchableOpacity>
                )}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {fieldCards.map((fc) => (
                        <TouchableOpacity
                            key={fc.key}
                            style={{
                                flex: 1,
                                minWidth: '46%',
                                padding: 12,
                                borderRadius: 14,
                                borderWidth: 1,
                                borderColor: cardBorder,
                                backgroundColor: subBoxBg,
                            }}
                            onPress={() => router.push(fc.route as any)}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                                <Ionicons name={fc.icon as any} size={18} color={fc.color} />
                                <Text style={{ fontSize: 17, fontWeight: '900', color: fc.color }}>{fc.value}</Text>
                            </View>
                            <Text style={{ fontSize: 13, fontWeight: '800', color: primaryText }} numberOfLines={1}>{fc.label}</Text>
                            <Text style={{ fontSize: 11, color: mutedText, marginTop: 2 }} numberOfLines={1}>{fc.sub}</Text>
                        </TouchableOpacity>
                    ))}
                </View>

                <TouchableOpacity
                    style={{
                        marginTop: 14,
                        backgroundColor: '#0F766E',
                        paddingVertical: 13,
                        borderRadius: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                    }}
                    onPress={() => router.push('/(tabs)/activities?field=today' as any)}
                >
                    <Ionicons name="key-outline" size={18} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 14, fontWeight: '800' }}>Open My Field Today (Activities)</Text>
                </TouchableOpacity>
            </View>
        );
    };

    const renderPostSalesDashboard = () => {
        const barTrackBg = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
        const pendingCnt = Number(bookingStats?.pendingCount || 0);
        const bookedCnt = Number(bookingStats?.bookedCount || 0);
        const agreementCnt = Number(bookingStats?.agreementCount || 0);
        const registryCnt = Number(bookingStats?.registryCount || 0);
        const pipelineTotal = Math.max(pendingCnt + bookedCnt + agreementCnt + registryCnt, 1);
        const totalBookingsVal = bookingStats?.activeBookings ?? bookingStats?.totalBookings ?? stats.bookings ?? 0;
        const collectedLakhs = Math.round((bookingStats?.totalPaidValue ?? dashboardData?.performance?.achieved ?? 0) / 100000);

        return (
            <DashboardChapter
                eyebrow="POST-SALES SUITE"
                title="Bookings & Collections"
                subtitle="Booking stages, collected funds & financials"
                icon="receipt-outline"
                badgeText={`${totalBookingsVal} Active`}
                palette={dashPalette}
            >
                <View style={styles.grid}>
                    <KPIItem label="Active Bookings" value={totalBookingsVal} icon="document-text" color="#10B981" delay={0} />
                    <KPIItem label="Collected (L)" value={collectedLakhs} icon="wallet" color="#8B5CF6" delay={100} />
                    <KPIItem label="Upcoming Acts" value={dashboardData?.activities?.upcoming || 0} icon="time" color="#F59E0B" delay={200} />
                    <KPIItem label="Open Deals" value={stats.deals || 0} icon="create" color="#2563EB" delay={300} />
                </View>

                <View style={[styles.pipelineContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <View style={styles.pipeHeaderRow}>
                        <Text style={[styles.sectionHeader, { color: mutedText, marginBottom: 0 }]}>Booking & Agreement Pipeline</Text>
                        <Text style={[styles.pipeTotal, { color: accentBlue }]}>{pendingCnt + bookedCnt + agreementCnt + registryCnt} Total</Text>
                    </View>
                    <View style={styles.healthBars}>
                        {[
                            { label: 'Pending', val: pendingCnt, color: '#64748B' },
                            { label: 'Booked', val: bookedCnt, color: '#2563EB' },
                            { label: 'Agreement', val: agreementCnt, color: '#F59E0B' },
                            { label: 'Registry', val: registryCnt, color: '#10B981' }
                        ].map((item, idx) => (
                            <View key={idx} style={styles.healthItem}>
                                <View style={styles.healthTextRow}>
                                    <Text style={[styles.healthLab, { color: primaryText }]}>{item.label}</Text>
                                    <Text style={[styles.healthCount, { color: mutedText }]}>{item.val}</Text>
                                </View>
                                <View style={[styles.healthBarBase, { backgroundColor: barTrackBg }]}>
                                    <View style={[styles.healthBarFill, { width: `${(item.val / pipelineTotal) * 100}%`, backgroundColor: item.color }]} />
                                </View>
                            </View>
                        ))}
                    </View>
                </View>

                <TouchableOpacity style={[styles.actionBtn, { backgroundColor: accents.primary }]} onPress={() => router.push("/(tabs)/bookings")}>
                    <Ionicons name="receipt" size={22} color="#fff" />
                    <Text style={styles.actionBtnText}>Manage Financials</Text>
                </TouchableOpacity>
            </DashboardChapter>
        );
    };

    const isErrorQueueMain = conflictCount > 0 || failedCount > 0 || Boolean(migrationError);

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            <ScrollView
                style={[styles.container, { backgroundColor: pageBg }]}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchData(); }} tintColor={accents.primary} />}
            >
                <Animated.View style={{ opacity: fadeAnim }}>
                    {/* 1. Deep Navy Hero Header matching Lead Details UI */}
                    <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                        <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                            <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                            <View style={styles.headerTop}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                                    <View style={styles.logoFrame}>
                                        <Image
                                            source={isDark ? require("../../assets/images/logo_dark.png") : require("../../assets/images/logo.png")}
                                            resizeMode="contain"
                                            style={styles.headerLogo}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.greetText} numberOfLines={1}>
                                            Morning, {user?.fullName?.split(" ")?.[0] || "Bharat"}
                                        </Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                                            <View style={[styles.versionBadge, { backgroundColor: accents.heroBadgeBg }]}>
                                                <Text style={[styles.versionText, { color: accents.heroBadgeText }]}>v3.1 ENTERPRISE</Text>
                                            </View>
                                            <TouchableOpacity
                                                style={[
                                                    styles.filterSelector,
                                                    selectedFilter !== 'all' && {
                                                        borderColor: accents.primary,
                                                        borderWidth: 1,
                                                        backgroundColor: 'rgba(37, 99, 235, 0.25)',
                                                    },
                                                ]}
                                                onPress={() => {
                                                    setScopeSearch('');
                                                    setIsFilterModalOpen(true);
                                                }}
                                                accessibilityRole="button"
                                                accessibilityLabel="Open Visibility Center"
                                            >
                                                <Ionicons name="filter" size={10} color={accents.primary} />
                                                <Text style={styles.filterLabelText}>{getFilterLabel()}</Text>
                                                <Ionicons name="chevron-down" size={10} color="#94A3B8" />
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                </View>

                                <View style={{ flexDirection: 'row', gap: 7 }}>
                                    <TouchableOpacity
                                        style={styles.heroIconBtn}
                                        onPress={() => router.push("/search")}
                                        accessibilityLabel="Search CRM"
                                    >
                                        <Ionicons name="search-outline" size={19} color="#FFFFFF" />
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.heroIconBtn}
                                        onPress={() => setIsNotificationModalOpen(true)}
                                        accessibilityLabel="Open notifications"
                                    >
                                        <Ionicons name="notifications-outline" size={19} color="#FFFFFF" />
                                        {unreadCount > 0 && (
                                            <View style={[styles.unreadBadge, { backgroundColor: accents.primary, borderColor: accents.heroBg }]}>
                                                <Text style={styles.unreadBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                                            </View>
                                        )}
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.heroIconBtn}
                                        accessibilityLabel="Open settings"
                                        onPress={() => {
                                            Animated.timing(rotateAnim, {
                                                toValue: 1,
                                                duration: 600,
                                                useNativeDriver: true,
                                            }).start(() => {
                                                rotateAnim.setValue(0);
                                                router.push("/settings");
                                            });
                                        }}
                                    >
                                        <Animated.View style={{
                                            transform: [{
                                                rotate: rotateAnim.interpolate({
                                                    inputRange: [0, 1],
                                                    outputRange: ['0deg', '360deg']
                                                })
                                            }]
                                        }}>
                                            <Ionicons name="settings-outline" size={19} color="#FFFFFF" />
                                        </Animated.View>
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {typeof setDepartment === "function" && (
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={styles.deptSwitchRow}
                                >
                                    {(["All", "Sales", "Rental", "Inventory", "Post-Sales"] as const).map((mode) => {
                                        const active = currentDept === mode;
                                        return (
                                            <TouchableOpacity
                                                key={mode}
                                                onPress={() => setDepartment(mode)}
                                                style={[
                                                    styles.deptSwitchPill,
                                                    active && {
                                                        backgroundColor: mode === "Rental" ? "#0F766E" : accents.primary,
                                                        borderColor: mode === "Rental" ? "#0F766E" : accents.primary,
                                                    },
                                                ]}
                                                accessibilityRole="button"
                                                accessibilityLabel={`Switch to ${mode} Dashboard`}
                                            >
                                                <Text
                                                    style={[
                                                        styles.deptSwitchText,
                                                        active && { color: "#FFFFFF" },
                                                    ]}
                                                >
                                                    {mode}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            )}
                        </SafeAreaView>
                    </View>

                    <NotificationListModal
                        visible={isNotificationModalOpen}
                        onClose={() => setIsNotificationModalOpen(false)}
                    />

                    {/* Performance Index Header Component */}
                    {(canView('leads') || canView('deals') || canView('bookings')) && (
                        <View style={[styles.performanceRow, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={styles.perfInfo}>
                                <View style={styles.perfHeaderRow}>
                                    <Text style={[styles.perfTitle, { color: mutedText }]}>Performance Index</Text>
                                    <View style={[styles.trendIndicator, { backgroundColor: subBoxBg }]}>
                                        <Ionicons name={dashboardData?.performance?.trend && dashboardData.performance.trend >= 0 ? "caret-up" : "caret-down"} size={12} color={dashboardData?.performance?.trend && dashboardData.performance.trend >= 0 ? "#10B981" : "#EF4444"} />
                                        <Text style={[styles.trendText, { color: primaryText }]}>{dashboardData?.performance?.trend || 0}%</Text>
                                    </View>
                                </View>
                                <View style={styles.targetGrid}>
                                    <View style={styles.targetCell}>
                                        <Text style={[styles.targetValSmall, { color: primaryText }]}>{formatCompactLakhs(dashboardData?.performance?.target)}</Text>
                                        <Text style={[styles.targetLabelSmall, { color: mutedText }]}>Target</Text>
                                    </View>
                                    <View style={styles.targetCell}>
                                        <Text style={[styles.targetValSmall, { color: isDark ? '#34D399' : "#10B981" }]}>{formatCompactLakhs(dashboardData?.performance?.achieved)}</Text>
                                        <Text style={[styles.targetLabelSmall, { color: mutedText }]}>Achieved</Text>
                                    </View>
                                    <View style={styles.targetCell}>
                                        <Text style={[styles.targetValSmall, { color: isDark ? '#FBBF24' : "#F59E0B" }]}>{formatCompactLakhs(dashboardData?.performance?.remaining)}</Text>
                                        <Text style={[styles.targetLabelSmall, { color: mutedText }]}>Rem.</Text>
                                    </View>
                                    <View style={styles.targetCell}>
                                        <Text style={[styles.targetValSmall, { color: accentBlue }]}>{Math.round(dashboardData?.performance?.conversion || 0)}%</Text>
                                        <Text style={[styles.targetLabelSmall, { color: mutedText }]}>Conv.</Text>
                                    </View>
                                </View>
                            </View>
                            <ProgressRing progress={dashboardData?.performance?.conversion || 0} size={72} strokeWidth={7} color={accentBlue} />
                        </View>
                    )}

                    {/* 2. Unified Overview Snapshot Box (No horizontal swipe required) */}
                    {(() => {
                        const leadsTotal = Array.isArray(dashboardData?.leads)
                            ? dashboardData.leads.reduce((s: number, l: any) => s + Number(l?.count || 0), 0)
                            : Number(stats.leads || 0);
                        const dealsTotal = Array.isArray(dashboardData?.deals)
                            ? dashboardData.deals.reduce((s: number, d: any) => s + Number(d?.count || 0), 0)
                            : Number(stats.deals || 0);
                        const invTotal = Array.isArray(dashboardData?.inventoryHealth)
                            ? dashboardData.inventoryHealth.reduce((s: number, i: any) => s + Number(i?.count || 0), 0)
                            : Number(stats.inventory || 0);
                        const projTotal = Number(dashboardData?.projects ?? stats.projects ?? 0);
                        const revRaw = Number(
                            dashboardData?.performance?.revenue ??
                            bookingStats?.totalCommissionReceived ??
                            0
                        );

                        const overviewTiles = [
                            canView('leads') && {
                                key: 'leads',
                                label: 'Leads',
                                value: leadsTotal.toLocaleString('en-IN'),
                                icon: 'people',
                                color: '#2563EB',
                                route: '/(tabs)/leads',
                            },
                            canView('deals') && {
                                key: 'deals',
                                label: 'Deals',
                                value: dealsTotal.toLocaleString('en-IN'),
                                icon: 'briefcase',
                                color: '#F59E0B',
                                route: '/(tabs)/deals',
                            },
                            canView('inventory') && {
                                key: 'inventory',
                                label: 'Inventory',
                                value: invTotal.toLocaleString('en-IN'),
                                icon: 'cube',
                                color: '#8B5CF6',
                                route: '/(tabs)/inventory',
                            },
                            canView('projects') && {
                                key: 'projects',
                                label: 'Projects',
                                value: projTotal.toLocaleString('en-IN'),
                                icon: 'business',
                                color: '#4F46E5',
                                route: '/(tabs)/projects',
                            },
                            (canView('bookings') || canView('reports')) && {
                                key: 'revenue',
                                label: 'Revenue',
                                value: formatCompactMoneyExact(revRaw),
                                icon: 'wallet',
                                color: '#10B981',
                                route: '/(tabs)/bookings',
                            },
                        ].filter(Boolean) as Array<{
                            key: string;
                            label: string;
                            value: string;
                            icon: string;
                            color: string;
                            route: string;
                        }>;

                        if (overviewTiles.length === 0) return null;

                        return (
                            <View
                                style={[
                                    styles.kpiUnifiedCard,
                                    { backgroundColor: cardBg, borderColor: cardBorder },
                                ]}
                                testID="unified-kpi-card"
                            >
                                <View style={styles.kpiSingleRow}>
                                    {overviewTiles.map((tile, idx) => (
                                        <TouchableOpacity
                                            key={tile.key}
                                            style={[
                                                styles.kpiInlineCol,
                                                idx < overviewTiles.length - 1 && {
                                                    borderRightWidth: 1,
                                                    borderRightColor: cardBorder,
                                                },
                                            ]}
                                            onPress={() => router.push(tile.route as any)}
                                            activeOpacity={0.75}
                                            accessibilityRole="button"
                                            accessibilityLabel={`${tile.label} ${tile.value}`}
                                        >
                                            <View
                                                style={[
                                                    styles.kpiCircleSmall,
                                                    { backgroundColor: tile.color + (isDark ? "24" : "16") },
                                                ]}
                                            >
                                                <Ionicons name={tile.icon as any} size={13} color={tile.color} />
                                            </View>
                                            <Text
                                                style={[
                                                    styles.kpiGridValue,
                                                    { color: tile.key === 'revenue' ? (isDark ? '#34D399' : '#059669') : primaryText },
                                                ]}
                                                numberOfLines={1}
                                                adjustsFontSizeToFit
                                                minimumFontScale={0.7}
                                            >
                                                {tile.value}
                                            </Text>
                                            <Text
                                                style={[styles.kpiGridLabel, { color: mutedText }]}
                                                numberOfLines={1}
                                                adjustsFontSizeToFit
                                                minimumFontScale={0.75}
                                            >
                                                {tile.label}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        );
                    })()}

                    <View style={styles.content}>
                        {!hasRentalCapability('view') && (pendingCount > 0 || failedCount > 0 || conflictCount > 0 || Boolean(migrationError)) && (
                            <TouchableOpacity
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 8,
                                    padding: 12,
                                    borderRadius: 14,
                                    marginBottom: 14,
                                    backgroundColor: isErrorQueueMain
                                        ? (isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2')
                                        : (isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB'),
                                    borderWidth: 1,
                                    borderColor: isErrorQueueMain
                                        ? (isDark ? 'rgba(248, 113, 113, 0.35)' : '#FCA5A5')
                                        : (isDark ? 'rgba(251, 191, 36, 0.35)' : '#FCD34D'),
                                }}
                                onPress={() => router.push('/settings' as any)}
                            >
                                <Ionicons
                                    name={isErrorQueueMain ? 'alert-circle' : 'cloud-upload-outline'}
                                    size={18}
                                    color={isErrorQueueMain ? '#EF4444' : '#F59E0B'}
                                />
                                <Text style={{ fontSize: 12, fontWeight: '700', color: isErrorQueueMain ? (isDark ? '#FCA5A5' : '#991B1B') : (isDark ? '#FCD34D' : '#92400E'), flex: 1 }}>
                                    {migrationError
                                        ? 'Offline Queue issue detected · Tap to inspect & sync'
                                        : `Offline Queue: ${pendingCount} pending · ${failedCount} failed · ${conflictCount} conflicts`}
                                </Text>
                                <Text style={{ fontSize: 11, fontWeight: '800', color: accentBlue }}>Manage</Text>
                            </TouchableOpacity>
                        )}
                        {loading ? (
                            <DashboardSkeleton />
                        ) : currentDept === 'Rental' ? (
                            <>
                                <RentalCommandDashboard
                                    rentalDashboard={rentalDashboard}
                                    rentalPerf={rentalPerf}
                                    periodKey={rentalPeriodKey}
                                    palette={dashPalette}
                                    onOpenRentalHub={() => router.push("/(tabs)/activities" as any)}
                                    onOpenDeals={() => router.push("/(tabs)/deals")}
                                    onOpenBookings={() => router.push("/(tabs)/bookings")}
                                />
                                {renderRentalFieldSection()}
                            </>
                        ) : currentDept === 'All' ? (
                            <>
                                {(canView('leads') || canView('deals') || canView('activities')) && renderSalesDashboard()}
                                <RentalCommandDashboard
                                    rentalDashboard={rentalDashboard}
                                    rentalPerf={rentalPerf}
                                    periodKey={rentalPeriodKey}
                                    palette={dashPalette}
                                    onOpenRentalHub={() => router.push("/(tabs)/activities" as any)}
                                    onOpenDeals={() => router.push("/(tabs)/deals")}
                                    onOpenBookings={() => router.push("/(tabs)/bookings")}
                                />
                                {renderRentalFieldSection()}
                            </>
                        ) : (
                            <>
                                {currentDept === 'Sales' && (canView('leads') || canView('deals') || canView('activities')) && renderSalesDashboard()}
                                {currentDept === 'Inventory' && (canView('inventory') || canView('projects')) && renderInventoryDashboard()}
                                {currentDept === 'Post-Sales' && (canView('bookings') || canView('deals')) && renderPostSalesDashboard()}
                                {renderRentalFieldSection()}
                            </>
                        )}

                        {/* Non-Sales modes retain insights & activity log cleanly below */}
                        {(rentalCommandMode || currentDept !== 'Sales') && (
                            <DashboardChapter
                                eyebrow="SYSTEM TELEMETRY"
                                title="Smart Insights & Activity Feed"
                                subtitle="AI next-best actions & real-time event timeline"
                                icon="pulse-outline"
                                badgeText={`${activities.length || dashboardData?.recentActivityFeed?.length || 0} Events`}
                                palette={dashPalette}
                            >
                                {/* 8. Smart Insight Card */}
                                <AIRecommendationsList suggestions={dashboardData?.autoSuggestions} theme={theme} isDarkMode={isDarkMode} />

                                {/* 9. Command Log (Timeline View - Activities RBAC) */}
                                {(canView('activities') || canView('leads')) && (
                                    <View style={[styles.activityBox, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                        <Text style={[styles.sectionTitle, { color: mutedText }]}>Command Log (Recent Events)</Text>
                                        {dashboardData?.recentActivityFeed?.length ? (
                                            <View style={styles.timelineContainer}>
                                                <View style={[styles.timelineLine, { backgroundColor: cardBorder }]} />
                                                {dashboardData.recentActivityFeed.slice(0, 6).map((act, idx) => {
                                                    const aColor: any = { Call: '#10B981', WhatsApp: '#25D366', Meeting: '#2563EB', Note: '#F59E0B', Email: '#3B82F6', Site_Visit: '#8B5CF6' };
                                                    const itemConfig = { color: aColor[act.type] || accentBlue };
                                                    return <CommandLogItem key={idx} act={act} idx={idx} config={itemConfig} router={router} />;
                                                })}
                                            </View>
                                        ) : activities.length > 0 ? (
                                            <View style={styles.timelineContainer}>
                                                <View style={[styles.timelineLine, { backgroundColor: cardBorder }]} />
                                                {activities.map((act, idx) => (
                                                    <CommandLogItem key={act._id || idx} act={act} idx={idx} config={config} router={router} />
                                                ))}
                                            </View>
                                        ) : (
                                            <Text style={[styles.emptyText, { color: mutedText }]}>Standing by... No logs reported.</Text>
                                        )}
                                    </View>
                                )}
                            </DashboardChapter>
                        )}

                        {/* System Message */}
                        <View style={[styles.systemNote, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.systemNoteText, { color: mutedText }]}>
                                💡 Active department: {currentDept}.
                            </Text>
                        </View>
                    </View>

                    {/* Filter Selection Modal */}
                    <Modal
                        visible={isFilterModalOpen}
                        transparent
                        animationType="fade"
                        onRequestClose={() => setIsFilterModalOpen(false)}
                    >
                        <TouchableOpacity
                            style={[styles.modalOverlay, { backgroundColor: 'rgba(11, 30, 61, 0.55)' }]}
                            activeOpacity={1}
                            onPress={() => setIsFilterModalOpen(false)}
                        >
                            <View style={[styles.filterModal, { backgroundColor: cardBg, borderColor: cardBorder, borderWidth: isDark ? 1 : 0 }]}>
                                <ActionSheetHeader
                                    title="Visibility Center"
                                    subtitle="Filter enterprise metrics by scope"
                                    accentColor={accents.primary}
                                    icon="eye-outline"
                                    onClose={() => setIsFilterModalOpen(false)}
                                    accessibilityLabel="Close visibility filter"
                                />

                                <ScrollView style={{ maxHeight: appWidth * 1.15, padding: 18 }} keyboardShouldPersistTaps="handled">
                                    <View style={[styles.scopeSearchWrap, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                                        <Ionicons name="search-outline" size={16} color={mutedText} />
                                        <TextInput
                                            value={scopeSearch}
                                            onChangeText={setScopeSearch}
                                            placeholder="Search team or operator..."
                                            placeholderTextColor={mutedText}
                                            style={[styles.scopeSearchInput, { color: primaryText }]}
                                            accessibilityLabel="Search teams and operators"
                                        />
                                        {scopeSearch.length > 0 && (
                                            <TouchableOpacity onPress={() => setScopeSearch('')}>
                                                <Ionicons name="close-circle" size={16} color={mutedText} />
                                            </TouchableOpacity>
                                        )}
                                    </View>

                                    <TouchableOpacity
                                        style={[styles.filterOption, { backgroundColor: selectedFilter === 'all' ? accents.primaryTint : subBoxBg, borderColor: selectedFilter === 'all' ? accentBlue : cardBorder }]}
                                        onPress={() => { setSelectedFilter('all'); setIsFilterModalOpen(false); }}
                                        accessibilityRole="button"
                                        accessibilityLabel="Scope Enterprise All"
                                    >
                                        <Ionicons name="globe-outline" size={20} color={selectedFilter === 'all' ? accentBlue : mutedText} />
                                        <Text style={[styles.filterOptionText, { color: selectedFilter === 'all' ? accentBlue : primaryText, flex: 1 }]}>Enterprise (All)</Text>
                                        {selectedFilter === 'all' && <Ionicons name="checkmark-circle" size={18} color={accentBlue} />}
                                    </TouchableOpacity>

                                    {(() => {
                                        const q = scopeSearch.trim().toLowerCase();
                                        const filteredTeams = (teams || []).filter((t: any) => !q || String(t?.name || '').toLowerCase().includes(q));
                                        const filteredUsers = (users || []).filter((u: any) => {
                                            if (!q) return true;
                                            const label = `${u?.fullName || u?.name || ''} ${u?.email || ''}`.toLowerCase();
                                            return label.includes(q);
                                        });

                                        return (
                                            <>
                                                {filteredTeams.length > 0 && (
                                                    <>
                                                        <Text style={[styles.modalSectionLabel, { color: mutedText }]}>TEAMS ({filteredTeams.length})</Text>
                                                        {filteredTeams.map((t: any) => {
                                                            const tid = t._id || t.id;
                                                            const isSelected = selectedFilter === tid;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={tid}
                                                                    style={[styles.filterOption, { backgroundColor: isSelected ? accents.primaryTint : subBoxBg, borderColor: isSelected ? accentBlue : cardBorder }]}
                                                                    onPress={() => { setSelectedFilter(tid); setIsFilterModalOpen(false); }}
                                                                    accessibilityRole="button"
                                                                    accessibilityLabel={`Scope Team ${t.name}`}
                                                                >
                                                                    <Ionicons name="people-outline" size={20} color={isSelected ? accentBlue : mutedText} />
                                                                    <Text style={[styles.filterOptionText, { color: isSelected ? accentBlue : primaryText, flex: 1 }]}>{t.name}</Text>
                                                                    {isSelected && <Ionicons name="checkmark-circle" size={18} color={accentBlue} />}
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </>
                                                )}

                                                {filteredUsers.length > 0 && (
                                                    <>
                                                        <Text style={[styles.modalSectionLabel, { color: mutedText }]}>OPERATORS ({filteredUsers.length})</Text>
                                                        {filteredUsers.map((u: any) => {
                                                            const uid = u._id || u.id;
                                                            const isSelected = selectedFilter === uid;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={uid}
                                                                    style={[styles.filterOption, { backgroundColor: isSelected ? accents.primaryTint : subBoxBg, borderColor: isSelected ? accentBlue : cardBorder }]}
                                                                    onPress={() => { setSelectedFilter(uid); setIsFilterModalOpen(false); }}
                                                                    accessibilityRole="button"
                                                                    accessibilityLabel={`Scope Operator ${u.fullName || u.name}`}
                                                                >
                                                                    <Ionicons name="person-outline" size={20} color={isSelected ? accentBlue : mutedText} />
                                                                    <Text style={[styles.filterOptionText, { color: isSelected ? accentBlue : primaryText, flex: 1 }]}>{u.fullName || u.name}</Text>
                                                                    {isSelected && <Ionicons name="checkmark-circle" size={18} color={accentBlue} />}
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </>
                                                )}

                                                {filteredTeams.length === 0 && filteredUsers.length === 0 && q.length > 0 && (
                                                    <Text style={[styles.emptyText, { color: mutedText }]}>No matching team or operator found.</Text>
                                                )}
                                            </>
                                        );
                                    })()}
                                </ScrollView>
                            </View>
                        </TouchableOpacity>
                    </Modal>
                </Animated.View>

                {/* 14. Notifications Modal (Real-time Flow) */}
                <Modal
                    visible={isNotificationModalOpen}
                    animationType="slide"
                    transparent={true}
                    onRequestClose={() => setIsNotificationModalOpen(false)}
                >
                    <View style={[styles.modalOverlay, { backgroundColor: 'rgba(11, 30, 61, 0.55)' }]}>
                        <View style={[styles.notificationModal, { backgroundColor: cardBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
                            <ActionSheetHeader
                                title="Notifications"
                                subtitle={`${nc} Unread Alerts`}
                                accentColor={accents.primary}
                                icon="notifications-outline"
                                onClose={() => setIsNotificationModalOpen(false)}
                                accessibilityLabel="Close notifications"
                            />

                            <View style={{ padding: 18, flex: 1 }}>
                                {nc > 0 && (
                                    <TouchableOpacity
                                        style={{ marginBottom: 14, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: accents.primaryTint, alignSelf: 'flex-start' }}
                                        onPress={() => mar()}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '800', color: accentBlue }}>MARK ALL AS READ</Text>
                                    </TouchableOpacity>
                                )}

                                <ScrollView showsVerticalScrollIndicator={false}>
                                    {notifications.length === 0 ? (
                                        <View style={{ alignItems: 'center', marginTop: 48 }}>
                                            <View style={{ width: 76, height: 76, borderRadius: 22, backgroundColor: subBoxBg, borderWidth: 1, borderColor: cardBorder, justifyContent: 'center', alignItems: 'center', marginBottom: 16 }}>
                                                <Ionicons name="notifications-off-outline" size={36} color={mutedText} />
                                            </View>
                                            <Text style={{ fontSize: 16, fontWeight: '800', color: primaryText }}>All Clear!</Text>
                                            <Text style={{ fontSize: 12, color: secondaryText, marginTop: 6 }}>No notifications to show for now.</Text>
                                        </View>
                                    ) : (
                                        notifications.map((n: any) => (
                                            <TouchableOpacity
                                                key={n._id}
                                                style={[
                                                    styles.notificationItem,
                                                    {
                                                        backgroundColor: n.isRead ? subBoxBg : accents.primaryTint,
                                                        borderLeftColor: n.isRead ? cardBorder : accents.primary,
                                                        borderColor: cardBorder,
                                                    }
                                                ]}
                                                onPress={() => {
                                                    mr(n._id);
                                                    if (n.link) {
                                                        setIsNotificationModalOpen(false);
                                                        router.push(n.link);
                                                    }
                                                }}
                                            >
                                                <View style={[styles.notifIconWrap, { backgroundColor: accents.primaryTint }]}>
                                                    <Ionicons
                                                        name={n.type === 'assignment' ? 'person-add' : n.type === 'reminder' ? 'time' : 'notifications'}
                                                        size={18}
                                                        color={accentBlue}
                                                    />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.notifTitle, { color: primaryText }]} numberOfLines={1}>{n.title}</Text>
                                                    <Text style={[styles.notifMsg, { color: secondaryText }]} numberOfLines={2}>{n.message}</Text>
                                                    <Text style={[styles.notifTime, { color: mutedText }]}>{new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                                                </View>
                                                {!n.isRead && <View style={[styles.notifDot, { backgroundColor: accents.primary }]} />}
                                            </TouchableOpacity>
                                        ))
                                    )}
                                </ScrollView>
                            </View>
                        </View>
                    </View>
                </Modal>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 18,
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
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
    },
    headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    logoFrame: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 4,
    },
    headerLogo: { width: 36, height: 36, borderRadius: 8 },
    greetText: { fontSize: 19, fontWeight: "800", color: '#FFFFFF', letterSpacing: -0.3 },
    versionBadge: { backgroundColor: 'rgba(37, 99, 235, 0.35)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
    versionText: { fontSize: 9, fontWeight: '800', color: '#93C5FD' },
    deptSwitchRow: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 12,
    },
    deptSwitchPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.16)',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
    },
    deptSwitchText: {
        fontSize: 11.5,
        fontWeight: '800',
        color: '#CBD5E1',
    },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    unreadBadge: {
        position: 'absolute',
        top: -3,
        right: -3,
        borderRadius: 9,
        minWidth: 17,
        height: 17,
        backgroundColor: '#2563EB',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 3,
        zIndex: 10,
        borderWidth: 1.5,
        borderColor: '#0B1E3D',
    },
    unreadBadgeText: {
        color: '#fff',
        fontSize: 8,
        fontWeight: '900',
    },

    performanceRow: {
        marginHorizontal: SWEET_SPOT_PADDING,
        marginTop: 12,
        padding: 15,
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        shadowColor: '#0B1E3D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 2,
    },
    perfInfo: { flex: 1 },
    perfTitle: { fontSize: 12, fontWeight: "800", textTransform: 'uppercase', letterSpacing: 0.6 },
    kpiUnifiedCard: {
        marginHorizontal: SWEET_SPOT_PADDING,
        marginTop: 10,
        marginBottom: 4,
        paddingVertical: 11,
        paddingHorizontal: 4,
        borderRadius: 16,
        borderWidth: 1,
        shadowColor: '#0B1E3D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    kpiSingleRow: {
        flexDirection: 'row',
        alignItems: 'stretch',
    },
    kpiInlineCol: {
        flex: 1,
        minWidth: 0,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 4,
        paddingVertical: 2,
    },
    kpiCircleSmall: {
        width: 24,
        height: 24,
        borderRadius: 7,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 4,
    },
    kpiGridLabel: { fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 1 },
    kpiGridValue: { fontSize: 15, fontWeight: '900', letterSpacing: -0.2, textAlign: 'center' },
    kpiItem: {
        paddingHorizontal: 12,
        paddingVertical: 11,
        borderRadius: 16,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minWidth: 106,
        marginBottom: 6,
    },
    kpiCircle: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
    kpiItemValue: { fontSize: 16, fontWeight: "800" },
    kpiItemLabel: { fontSize: 10, fontWeight: "700" },

    content: { paddingHorizontal: SWEET_SPOT_PADDING, paddingTop: 8 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 16 },

    callNowPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    hotLeadCard: {
        width: 224,
        padding: 15,
        borderRadius: 16,
        borderWidth: 1,
        borderLeftWidth: 4,
        borderLeftColor: '#EF4444',
    },
    nextActionCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    nextActionIconWrap: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    emptyAgendaCard: { marginTop: 12, padding: 16, borderRadius: 14, alignItems: 'center', borderWidth: 1, borderStyle: 'dashed' },

    actionBtn: {
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
        paddingVertical: 15, paddingHorizontal: 20, borderRadius: 16, marginBottom: 20,
    },
    actionBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
    activityBox: { borderRadius: 16, padding: 16, borderWidth: 1, marginBottom: 16 },
    sectionTitle: { fontSize: 12, fontWeight: "800", marginBottom: 14, textTransform: "uppercase", letterSpacing: 0.8 },
    logRow: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8, gap: 10 },
    logIndicator: { width: 10, height: 10, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
    logSubject: { fontSize: 14, fontWeight: "700" },
    logTime: { fontSize: 11, fontWeight: "600", marginTop: 2 },
    emptyText: { textAlign: "center", fontSize: 13, marginVertical: 16 },

    alertHubContainer: { marginBottom: 20 },
    alertCard: {
        width: SCREEN_WIDTH - 64, padding: 15, borderRadius: 16, borderWidth: 1, borderLeftWidth: 4,
        flexDirection: 'row', alignItems: 'center', gap: 12,
    },
    alertIcon: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
    alertTitle: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
    alertMsg: { fontSize: 12, fontWeight: '500', lineHeight: 16 },

    sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    liveIndicator: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    dot: { width: 5, height: 5, borderRadius: 3 },
    liveText: { fontSize: 9, fontWeight: '900' },
    agendaItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1 },
    agendaToggleBtn: {
        marginTop: 8,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    agendaIcon: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
    agendaTitle: { fontSize: 14, fontWeight: '700' },
    agendaSub: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    statusTag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
    statusTagText: { fontSize: 9, fontWeight: '900' },
    activeTag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
    activeTagText: { fontSize: 9, fontWeight: '900' },

    monitorContainer: { marginBottom: 20 },
    sectionHeader: { fontSize: 12, fontWeight: "800", marginBottom: 12, textTransform: "uppercase", letterSpacing: 0.8 },
    monitorGrid: { flexDirection: "row", gap: 10 },
    monitorTile: {
        flex: 1, padding: 14, borderRadius: 16, borderWidth: 1, borderLeftWidth: 4,
    },
    pipelineContainer: {
        marginBottom: 18,
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        shadowColor: '#0B1E3D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    pipeHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    pipeTotal: { fontSize: 12, fontWeight: "700" },
    pipeBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    pipeBadgeText: { fontSize: 12, fontWeight: "800" },

    projGrid: { flexDirection: 'row', gap: 24, marginBottom: 16 },
    projStat: { flex: 1 },
    projVal: { fontSize: 22, fontWeight: '800' },
    projLab: { fontSize: 12, fontWeight: '700', marginTop: 3 },
    stackedBar: { height: 10, borderRadius: 5, flexDirection: 'row', overflow: 'hidden', marginVertical: 10 },
    stackFill: { height: '100%' },
    stackLabelRow: { flexDirection: 'row', justifyContent: 'space-between' },
    stackLabText: { fontSize: 11, fontWeight: '700' },

    healthBars: { gap: 14 },
    healthItem: {},
    healthTextRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
    healthLab: { fontSize: 13, fontWeight: '700' },
    healthCount: { fontSize: 13, fontWeight: '800' },
    healthBarBase: { height: 7, borderRadius: 4, overflow: 'hidden' },
    healthBarFill: { height: '100%', borderRadius: 4 },

    insightCard: { borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1 },
    insightHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    insightIconCircle: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
    insightTitle: { fontSize: 14, fontWeight: '800' },
    insightText: { fontSize: 13, fontWeight: '500', lineHeight: 19 },

    timelineContainer: { marginTop: 4 },
    timelineLine: { position: 'absolute', left: 17, top: 8, bottom: 8, width: 1.5 },
    timelineDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
    timelineContent: { flex: 1 },

    ringInner: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
    ringVal: { fontSize: 15, fontWeight: '800' },
    monitorIconBoxCompact: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    monitorValueSmall: { fontSize: 20, fontWeight: '800' },
    monitorLabelCompact: { fontSize: 11, fontWeight: '700', marginTop: 4 },
    segmentedPipeline: { flexDirection: 'row', height: 40, alignItems: 'flex-end', gap: 4, marginVertical: 10 },
    segHeader: { alignItems: 'center', marginBottom: 4 },
    segCount: { fontSize: 12, fontWeight: '800' },
    segLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
    segBar: { height: 8, borderRadius: 4 },
    segLabelsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
    segLabelMuted: { fontSize: 10, fontWeight: '600' },
    perfHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    trendIndicator: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
    trendText: { fontSize: 11, fontWeight: '700' },
    targetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    targetCell: { minWidth: '45%', paddingVertical: 2 },
    targetValSmall: { fontSize: 13, fontWeight: '800' },
    targetLabelSmall: { fontSize: 10, fontWeight: '700' },

    dashboardChevronContainer: { flexDirection: 'row', width: '100%', height: 52, marginBottom: 16 },
    dashChevronSegment: { flex: 1, height: '100%', justifyContent: 'center', alignItems: 'center', position: 'relative' },
    chevronContentCompact: { alignItems: 'center' },
    dashChevronLabel: { fontSize: 9, fontWeight: '800', textTransform: 'uppercase', marginBottom: 2 },
    dashChevronCount: { fontSize: 14, fontWeight: '900' },
    dashChevronPercent: { fontSize: 9, fontWeight: '700', opacity: 0.85 },
    dashChevronArrow: {
        position: 'absolute', right: -8, width: 16, height: 16,
        transform: [{ rotate: '45deg' }], zIndex: 10,
        borderTopWidth: 2, borderRightWidth: 2, borderRadius: 2
    },
    funnelFooterRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 14, borderTopWidth: 1 },
    funnelStatItem: { flex: 1, alignItems: 'center' },
    funnelStatVal: { fontSize: 16, fontWeight: '800' },
    funnelStatLab: { fontSize: 10, fontWeight: '700', marginTop: 2 },
    funnelStatDivider: { width: 1, height: 22 },
    systemNote: { marginTop: 6, padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 40 },
    systemNoteText: { fontSize: 12, fontWeight: "600", textAlign: "center", lineHeight: 18 },

    sectionContainer: { marginBottom: 18 },
    activityBreakdownRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
    activityTypeCard: { flex: 1, minWidth: '45%', padding: 12, borderRadius: 16, borderWidth: 1, alignItems: 'center' },
    activityTypeIcon: { width: 30, height: 30, borderRadius: 9, justifyContent: 'center', alignItems: 'center', marginBottom: 6 },
    activityTypeCount: { fontSize: 16, fontWeight: '800' },
    activityTypeLabel: { fontSize: 10, fontWeight: '700', marginTop: 2 },

    intelContainer: { marginBottom: 18, marginTop: 4 },
    intelGrid: { flexDirection: 'row', gap: 10 },
    intelTile: {
        flex: 1, padding: 13, borderRadius: 16, borderWidth: 1,
        flexDirection: 'row', alignItems: 'center', gap: 10,
    },
    intelIconBox: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
    intelValue: { fontSize: 20, fontWeight: '800' },
    intelLabel: { fontSize: 9, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 1 },
    aiBadge: { backgroundColor: '#0B1E3D', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    aiBadgeText: { fontSize: 9, fontWeight: '900', color: '#FFFFFF' },

    sourceList: { gap: 12 },
    sourceItem: {},
    sourceHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
    sourceName: { fontSize: 13, fontWeight: '700' },
    sourceCount: { fontSize: 11, fontWeight: '700' },
    sourceBarBase: { height: 7, borderRadius: 4, overflow: 'hidden' },
    sourceBarFill: { height: '100%', borderRadius: 4 },

    recommendationsContainer: { marginBottom: 18, padding: 16, borderRadius: 16, borderWidth: 1 },
    recommendationItem: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, marginBottom: 8, alignItems: 'center' },
    recommendationGlyph: { fontSize: 16 },
    recommendationText: { fontSize: 12, fontWeight: '700', flex: 1 },

    projectListContainer: { gap: 10 },
    miniProjCard: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, borderWidth: 1, borderLeftWidth: 3, gap: 12 },
    miniProjInfo: { flex: 1 },
    miniProjName: { fontSize: 14, fontWeight: '800' },
    miniProjLoc: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    miniProjStats: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    miniProjBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    miniProjBadgeText: { fontSize: 10, fontWeight: '800' },

    filterSelector: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    filterLabelText: { fontSize: 9, fontWeight: '800', color: '#E2E8F0', textTransform: 'uppercase', letterSpacing: 0.2 },

    modalOverlay: { flex: 1, justifyContent: 'flex-end' },
    filterModal: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 32, overflow: 'hidden' },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 20,
        paddingVertical: 16,
    },
    modalTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    modalSubtitle: { fontSize: 12, fontWeight: '600', color: '#94A3B8', marginTop: 2 },
    modalSectionLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1, marginTop: 14, marginBottom: 10 },
    scopeSearchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
    },
    scopeSearchInput: { flex: 1, fontSize: 13.5, fontWeight: '600', paddingVertical: 0 },
    filterOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, marginBottom: 8 },
    filterOptionText: { fontSize: 14, fontWeight: '700' },

    notificationModal: { borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '80%', overflow: 'hidden' },
    notificationItem: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, marginBottom: 10, borderWidth: 1, borderLeftWidth: 4 },
    notifIconWrap: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    notifTitle: { fontSize: 14, fontWeight: '800' },
    notifMsg: { fontSize: 12, fontWeight: '500', marginTop: 2 },
    notifTime: { fontSize: 10, fontWeight: '700', marginTop: 4 },
    notifDot: { width: 8, height: 8, borderRadius: 4, position: 'absolute', top: 10, right: 10 }
});
