import React, { useCallback, useEffect, useState, useRef, useMemo, memo, Fragment } from "react";
import {
    View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView,
    RefreshControl, ActivityIndicator, Alert, Linking, Modal, Pressable, Animated,
    Dimensions, Vibration, Platform, UIManager, StatusBar
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable, GestureHandlerRootView } from 'react-native-gesture-handler';
import DealsMapView from '@/components/DealsMapView';
import HeroSearchBar from '@/components/common/HeroSearchBar';
import HeaderAddIcon from '@/components/common/HeaderAddIcon';
import { OriginAwareSheet, SkeletonHandoff } from "@/components/common/MotionPrimitives";
import { getDeals, type Deal, updateDeal } from "@/services/deals.service";
import { getMatchingLeads } from "@/services/leads.service";
import { safeApiCall, safeApiCallSingle, extractList } from "@/services/api.helpers";
import api from "@/services/api";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { useAuth } from "@/context/AuthContext";
import { deleteDetailSnapshot, patchDetailSnapshot, seedDetailEntity } from "@/utils/detailCache";
import DealFilterModal from "@/components/filter/DealFilterModal";
import { ActiveFilterChipsBar } from "@/components/filter/EnterpriseFilterPrimitives";
import {
    DealFilters,
    EMPTY_DEAL_FILTERS,
    buildDealApiParams,
    countActiveDealFilters,
} from "@/utils/dealFilterUtils";
import { buildGenericFilterChips } from "@/utils/filterOptionHelpers";
import { getDealScores, getStageDensity } from "@/services/stageEngine.service";
import { formatSize, formatPrice, getSizeLabel } from "@/utils/format.utils";
import { LivePulseDot } from "@/components/common/LivePulseDot";
import { applyOptimisticSwrPatch, applyOptimisticSwrRemove, usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import ListSkeleton from "@/components/common/ListSkeleton";

if (Platform.OS === 'android' && UIManager?.setLayoutAnimationEnabledExperimental) {
    try { UIManager.setLayoutAnimationEnabledExperimental(true); } catch (e) { }
}

const STAGE_COLORS_LIGHT: Record<string, string> = {
    open: "#6366F1",
    quote: "#8B5CF6",
    negotiation: "#F59E0B",
    booked: "#F97316",
    closed: "#10B981"
};

const STAGE_COLORS_DARK: Record<string, string> = {
    open: "#818CF8",
    quote: "#A78BFA",
    negotiation: "#FBBF24",
    booked: "#FB923C",
    closed: "#34D399"
};

function resolveName(field: unknown, getLookupValue?: (type: string, val: any) => string, findUser?: (id: string) => any): string {
    if (!field) return "—";

    // Handle Array of objects/IDs
    if (Array.isArray(field)) {
        return field.map(item => resolveName(item, getLookupValue, findUser)).filter(name => name && name !== "—").join(", ") || "—";
    }

    if (typeof field === "object" && field !== null) {
        const obj = field as any;
        if (obj.lookup_value) return obj.lookup_value;
        if (obj.fullName) return obj.fullName;
        if (obj.name) return obj.name;
        if (obj.firstName) return [obj.firstName, obj.lastName].filter(Boolean).join(" ");
        if (obj._id && getLookupValue) {
            const resolved = getLookupValue("Any", obj._id);
            if (resolved && resolved !== obj._id) return resolved;
        }
    }

    // If it's a string ID (24-char hex)
    const str = String(field).trim();
    if (/^[a-f0-9]{24}$/i.test(str)) {
        // 1. Try Lookups
        if (getLookupValue) {
            const resolved = getLookupValue("Any", str);
            if (resolved && resolved !== str && resolved !== "—") return resolved;
        }
        // 2. Try Users
        if (findUser) {
            const user = findUser(str);
            if (user) return user.fullName || user.name || str;
        }
        // If still a hex ID and not resolved, return placeholder for professional look
        return "—";
    }

    return str;
}

function getDealTitle(deal: Deal | null, getLookupValue?: (type: string, val: any) => string, findUser?: (id: string) => any): string {
    if (!deal) return "";
    const inv = typeof deal.inventoryId === 'object' ? deal.inventoryId : null;
    const project = deal.projectName || inv?.projectName || "Property";
    const block = deal.block || inv?.block;
    const unit = deal.unitNo || deal.unitNumber || inv?.unitNo || inv?.unitNumber;

    let titleParts = [project];
    if (block) titleParts.push(`Block ${block}`);
    if (unit) titleParts.push(unit);

    return titleParts.join(" - ") || deal.dealId || deal.name || deal.title || "Untitled Deal";
}

const DealScoreRing = memo(({ score, color = "#2563EB", size = 44 }: { score: number; color?: string; size?: number }) => {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const strokeWidth = 3;
    const radius = (size - strokeWidth) / 2;
    const animatedValue = useRef(new Animated.Value(0)).current;

    return (
        <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
            <View style={{
                width: size, height: size, borderRadius: size / 2,
                borderWidth: strokeWidth, borderColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(241, 245, 249, 1)',
                position: 'absolute'
            }} />
            <View style={{
                width: size, height: size, borderRadius: size / 2,
                borderWidth: strokeWidth,
                borderColor: color,
                borderLeftColor: score > 75 ? color : 'transparent',
                borderBottomColor: score > 50 ? color : 'transparent',
                borderRightColor: score > 25 ? color : 'transparent',
                borderTopColor: color,
                transform: [{ rotate: '-45deg' }]
            }} />
            <Text style={{ fontSize: 9, fontWeight: '800', color: theme.text, position: 'absolute' }}>{score}</Text>
        </View>
    );
});

const SHORT_NAMES: Record<string, string> = {
    open: "Open",
    quote: "Quote",
    negotiation: "Nego",
    booked: "Book",
    closed: "Closed"
};

const CLOSED_DEAL_STAGE_KEYWORDS = ["closed", "won", "lost", "unqualified", "cancelled", "sold out"];

const isClosedDealStage = (stageLabel?: string) => {
    const s = String(stageLabel || "").toLowerCase().trim();
    if (!s) return false;
    return CLOSED_DEAL_STAGE_KEYWORDS.some((kw) => s === kw || s.includes(kw));
};

const CLOSED_DEAL_SUB_STAGES = [
    { key: "closed", label: "All Closed" },
    { key: "Closed Won", label: "Won" },
    { key: "Closed Lost", label: "Lost" },
    { key: "Unqualified", label: "Unqualified" },
];

const STAGE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
    open: "flag-outline",
    quote: "calculator-outline",
    negotiation: "people-outline",
    booked: "bookmark-outline",
    closed: "checkmark-circle-outline",
};

const ChevronSegment = memo(({
    idx,
    label,
    count,
    percentage,
    color,
    isSelected,
    onPress
}: {
    idx: number;
    label: string;
    count: number;
    percentage: number;
    color: string;
    isSelected: boolean;
    onPress: () => void;
}) => {
    const shortLabel = SHORT_NAMES[label.toLowerCase()] || label;
    const iconName = STAGE_ICONS[label.toLowerCase()] || "ellipse-outline";
    const arrowBg = isSelected ? color : "rgba(255, 255, 255, 0.13)";
    const iconColor = isSelected ? "#FFFFFF" : color;
    const labelColor = isSelected ? "#FFFFFF" : "#E2E8F0";
    const metricColor = isSelected ? "rgba(255, 255, 255, 0.94)" : "#94A3B8";
    const stepHeight = 42 + Math.min(idx, 4) * 2;
    const halfHeight = stepHeight / 2;

    return (
        <TouchableOpacity
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            onPress={onPress}
            style={[
                styles.arrowTouchable,
                isSelected && {
                    shadowColor: color,
                    shadowOpacity: 0.55,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                    elevation: 4,
                },
            ]}
        >
            <View
                style={[
                    styles.arrowBody,
                    {
                        height: stepHeight,
                        backgroundColor: arrowBg,
                    },
                ]}
            >
                <View
                    pointerEvents="none"
                    style={[
                        styles.arrowBackNotch,
                        {
                            borderTopWidth: halfHeight,
                            borderBottomWidth: halfHeight,
                        },
                    ]}
                />
                <View style={styles.arrowTopLine}>
                    <Ionicons name={iconName} size={12} color={iconColor} />
                    <Text
                        style={[
                            styles.arrowLabel,
                            { color: labelColor, fontWeight: isSelected ? "800" : "700" },
                        ]}
                        numberOfLines={1}
                    >
                        {shortLabel}
                    </Text>
                    {isSelected && <View style={styles.arrowActiveDot} />}
                </View>
                <Text style={[styles.arrowMetric, { color: metricColor }]} numberOfLines={1}>
                    {count} · {percentage}%
                </Text>
            </View>
            <View
                style={[
                    styles.arrowTip,
                    {
                        borderTopWidth: halfHeight,
                        borderBottomWidth: halfHeight,
                        borderLeftColor: arrowBg,
                    },
                ]}
            />
        </TouchableOpacity>
    );
});

const DealPipelineHorizontal = memo(({
    stages,
    activeStage,
    onStagePress
}: {
    stages: any[];
    activeStage: string | null;
    onStagePress: (label: string | null) => void;
}) => {
    const totalCount = stages.reduce((sum, s) => sum + s.count, 0) || 1;

    return (
        <View style={styles.horizontalPipelineWrapper}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chevronScroll}
            >
                {stages.map((s, idx) => {
                    const selected = activeStage === s.label || (s.label === "closed" && Boolean(activeStage && isClosedDealStage(activeStage)));
                    return (
                        <ChevronSegment
                            key={s.label || idx}
                            idx={idx}
                            label={s.label}
                            count={s.count}
                            percentage={Math.round((s.count / totalCount) * 100)}
                            color={s.color}
                            isSelected={selected}
                            onPress={() => onStagePress(selected ? null : s.label)}
                        />
                    );
                })}
            </ScrollView>
        </View>
    );
});

function formatAmount(amount?: any): string {
    return formatPrice(amount);
}

const DealCard = memo(({
    deal,
    idx,
    onPress,
    onLongPress,
    onCall,
    onWhatsApp,
    onSMS,
    onEmail,
    onMenuPress,
    getLookupValue,
    findUser,
    liveScore,
    onSwipeWillOpen,
}: {
    deal: Deal;
    idx: number;
    onPress: (deal: Deal) => void;
    onLongPress: (deal: Deal) => void;
    onCall: (deal: Deal) => void;
    onWhatsApp: (deal: Deal) => void;
    onSMS: (deal: Deal) => void;
    onEmail: (deal: Deal) => void;
    onMenuPress: (deal: Deal) => void;
    getLookupValue: (type: string, id: any) => string;
    findUser?: (id: string) => any;
    liveScore?: { score: number; color: string; label: string };
    onSwipeWillOpen?: (ref: any) => void;
}) => {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const swipeableRef = useRef<any>(null);
    const stageStr = (resolveName(deal.stage, getLookupValue, findUser) || "open").toLowerCase();
    const stageColorMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
    const color = stageColorMap[stageStr] ?? (isDark ? "#94A3B8" : "#6366F1");
    const amount = deal.price || deal.amount || 0;
    const userName = resolveName(deal.assignedTo, getLookupValue, findUser);

    const isBooked = stageStr === 'booked';
    const isWon = stageStr === 'closed won' || stageStr === 'won';
    const isClosed = stageStr.includes('closed') || stageStr === 'won' || stageStr === 'lost';

    let cardBg = isDark ? theme.card : "#FFFFFF";
    if (isBooked) cardBg = isDark ? '#450a0a' : '#FEF2F2';
    if (isWon) cardBg = isDark ? '#831843' : '#FDF2F8';

    const isNonActionable = isBooked || isClosed;

    const renderRightActions = () => (
        <View style={styles.rightActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: theme.primary }]} onPress={() => { swipeableRef.current?.close(); onCall(deal); }}>
                <Ionicons name="call" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: theme.textSecondary }]} onPress={() => { swipeableRef.current?.close(); onSMS(deal); }}>
                <Ionicons name="chatbubble" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>SMS</Text>
            </TouchableOpacity>
        </View>
    );

    const renderLeftActions = () => (
        <View style={styles.leftActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: theme.success }]} onPress={() => { swipeableRef.current?.close(); onWhatsApp(deal); }}>
                <Ionicons name="logo-whatsapp" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity
                style={[styles.swipeAction, { backgroundColor: isDark ? '#818CF8' : '#6366F1' }]}
                onPress={() => {
                    swipeableRef.current?.close();
                    const contact = deal.associatedContact as any;
                    if (contact?.email) Linking.openURL(`mailto:${contact.email}`);
                }}
            >
                <Ionicons name="mail" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Email</Text>
            </TouchableOpacity>
        </View>
    );

    return (
        <Swipeable 
            key={deal._id}
            ref={swipeableRef} 
            renderRightActions={isNonActionable ? undefined : renderRightActions} 
            renderLeftActions={isNonActionable ? undefined : renderLeftActions} 
            friction={2}
            onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                unstable_pressDelay={50}
                onPress={() => onPress(deal)}
                onLongPress={() => onLongPress(deal)}
                style={({ pressed }) => [
                    styles.card,
                    {
                        backgroundColor: cardBg,
                        borderColor: theme.border,
                        opacity: isNonActionable ? 0.8 : pressed ? 0.9 : 1,
                        transform: pressed && !isNonActionable ? [{ scale: 0.988 }] : [],
                    },
                ]}
            >
                    <View style={styles.cardMain}>
                        <View style={styles.cardHeader}>
                            <View style={styles.headerLeftWrap}>
                                <View
                                    style={[
                                        styles.dealUnitBox,
                                        {
                                            backgroundColor: color + (isDark ? "24" : "15"),
                                            borderColor: color + (isDark ? "50" : "35"),
                                        },
                                    ]}
                                >
                                    <Text style={[styles.dealUnitBoxText, { color: theme.text }]} numberOfLines={1}>
                                        {deal.unitNo || deal.unitNumber || (typeof deal.inventoryId === 'object' ? (deal.inventoryId?.unitNo || deal.inventoryId?.unitNumber) : "") || "N/A"}
                                    </Text>
                                    {Boolean(deal.isPublished) ? (
                                        <LivePulseDot
                                            size={10}
                                            color="#10B981"
                                            borderColor={isDark ? (theme.card || "#181818") : "#FFFFFF"}
                                            style={styles.dealBadgeDot}
                                            testID={`deal-live-dot-${deal._id}`}
                                            accessibilityLabel={`Live on website for ${deal.unitNo || deal.unitNumber || 'deal'}`}
                                        />
                                    ) : (
                                        <View style={[styles.dealBadgeDot, { backgroundColor: color, borderColor: isDark ? (theme.card || "#181818") : "#FFFFFF" }]} />
                                    )}
                                </View>
                                <View style={[styles.typePill, { backgroundColor: color + (isDark ? '25' : '15'), flexShrink: 1 }]}>
                                    <Text style={[styles.typePillText, { color: color }]} numberOfLines={1}>
                                        {[
                                            getLookupValue("UnitType", deal.unitType || (typeof deal.inventoryId === 'object' ? deal.inventoryId?.unitType : "")),
                                            getLookupValue("SubCategory", deal.subCategory || (typeof deal.inventoryId === 'object' ? deal.inventoryId?.subCategory : ""))
                                        ].filter(t => t && t !== "—").join(' · ') || "Property"}
                                    </Text>
                                </View>
                            </View>

                            <View style={styles.headerRight}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <View style={[styles.stagePill, { backgroundColor: color + "16" }]}>
                                        <View style={[styles.stageDot, { backgroundColor: color }]} />
                                        <Text style={[styles.stageText, { color }]}>{resolveName(deal.stage, getLookupValue, findUser)}</Text>
                                    </View>
                                    {(() => {
                                        const scoreVal = liveScore ? liveScore.score : (deal.dealProbability || 0);
                                        const getFallbackColor = (score: number) => {
                                            if (score >= 80) return '#EF4444';
                                            if (score >= 60) return '#F59E0B';
                                            if (score >= 30) return '#3B82F6';
                                            return '#94A3B8';
                                        };
                                        const ringColor = liveScore?.color || getFallbackColor(Number(scoreVal));
                                        return <DealScoreRing score={Number(scoreVal)} color={ringColor} size={26} />;
                                    })()}
                                    <TouchableOpacity
                                        style={styles.menuTrigger}
                                        onPress={(e) => {
                                            e?.stopPropagation?.();
                                            onMenuPress(deal);
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Actions for ${deal.unitNo || deal.unitNumber || deal.dealId || 'deal'}`}
                                    >
                                        <Ionicons name="ellipsis-vertical" size={18} color={theme.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                                {(() => {
                                    const matched = (deal as any).matched || 0;
                                    if (matched > 0) {
                                        return (
                                            <View style={{ backgroundColor: '#EFF6FF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 }}>
                                                <Text style={{ fontSize: 9.5, color: '#2563EB', fontWeight: '800' }}>{matched} MATCHES</Text>
                                            </View>
                                        );
                                    }
                                    return null;
                                })()}
                            </View>
                        </View>

                        <View style={styles.cardIdentityFull}>
                            <View style={[styles.dealProjectContainer, { flexDirection: 'row', alignItems: 'center' }]}>
                                <Text style={[styles.dealProjectName, { color: theme.text, flexShrink: 1 }]} numberOfLines={1}>
                                    {deal.projectName || (deal.projectId && typeof deal.projectId === 'object' ? (deal.projectId as any).name : "") || "Unnamed Project"}
                                </Text>
                                <Text style={[styles.dealBlockName, { color: theme.textSecondary, flexShrink: 0 }]} numberOfLines={1}>
                                    {"\u00A0•\u00A0"}{deal.block || (typeof deal.inventoryId === 'object' ? deal.inventoryId?.block : "") || "No Block"}
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                {(() => {
                                    const intent = resolveName(deal.intent, getLookupValue);
                                    if (!intent || intent === "—") return null;

                                    const intentColor = intent.toLowerCase().includes('rent') ? '#F59E0B' :
                                                       intent.toLowerCase().includes('lease') ? '#8B5CF6' :
                                                       '#2563EB';

                                    return (
                                        <View key="intent-pill" style={{ backgroundColor: intentColor + '15', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5, borderWidth: 1, borderColor: intentColor + '30' }}>
                                            <Text style={{ fontSize: 9.5, color: intentColor, fontWeight: '800' }}>{intent.toUpperCase()}</Text>
                                        </View>
                                    );
                                })()}
                                {(() => {
                                    const intentTxt = resolveName(deal.intent, getLookupValue);
                                    const isRental = /rent|lease/i.test(String(intentTxt || ''));
                                    if (!isRental || !deal.floor) return null;
                                    return (
                                        <View style={{ backgroundColor: '#10B98115', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5, borderWidth: 1, borderColor: '#10B98140' }}>
                                            <Text style={{ fontSize: 9.5, color: '#047857', fontWeight: '800' }}>{String(deal.floor).toUpperCase()}</Text>
                                        </View>
                                    );
                                })()}

                                {(() => {
                                    const label = getSizeLabel(deal, getLookupValue);
                                    const hasSizeData = label && label !== "—";

                                    let finalLabel = hasSizeData ? label : null;
                                    if (!finalLabel || finalLabel === "—") {
                                        if (deal.sizeLabel && deal.sizeLabel !== "—") finalLabel = deal.sizeLabel;
                                        else if (deal.size || (deal as any).sizeUnit) finalLabel = `${(deal.size as any)?.value ?? deal.size ?? ""} ${(deal as any).sizeUnit ?? (deal.size as any)?.unit ?? ""}`.trim();
                                    }

                                    if (!finalLabel || finalLabel === "—" || finalLabel.includes("[object Object]")) return null;

                                    return (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}>
                                            <Ionicons name="expand-outline" size={10} color={theme.textSecondary} />
                                            <Text style={{ fontSize: 10.5, color: theme.textSecondary, fontWeight: '700' }} numberOfLines={1}>
                                                {finalLabel}
                                            </Text>
                                        </View>
                                    );
                                })()}
                                {(() => {
                                    const location = resolveName(deal.location, getLookupValue) || (deal as any).locArea || (deal as any).locCity;
                                    if (!location || location === "—") return null;
                                    return (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}>
                                            <Ionicons name="location-outline" size={10} color="#EF4444" />
                                            <Text style={{ fontSize: 10.5, color: theme.textSecondary, fontWeight: '700' }} numberOfLines={1}>
                                                {location}
                                            </Text>
                                        </View>
                                    );
                                })()}
                            </View>
                        </View>

                        {/* Latest Activity Snippet */}
                        {Boolean((deal as any).lastActivity) && (
                            <View style={{ paddingHorizontal: 8, paddingVertical: 4, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#EFF6FF', borderRadius: 8, marginTop: 5 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                    <Ionicons name="flash-outline" size={11} color="#2563EB" />
                                    <Text style={{ fontSize: 10.5, color: theme.textSecondary, fontWeight: '700' }} numberOfLines={1}>
                                        {(deal as any).lastActivity.type}: {(deal as any).lastActivity.content}
                                    </Text>
                                </View>
                            </View>
                        )}

                        <View
                            style={[
                                styles.cardFooter,
                                {
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                    borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                                },
                            ]}
                        >
                            {/* Owner/Associate Data */}
                            <View style={{ flex: 1, gap: 2, paddingRight: 8 }}>
                                <View style={styles.listMeta}>
                                    <Ionicons name="home-outline" size={12.5} color={theme.success || '#10B981'} />
                                    <Text style={[styles.listMetaText, { color: theme.textSecondary }]} numberOfLines={1}>
                                        {(() => {
                                            const owner = resolveName(deal.owner, getLookupValue, findUser);
                                            return owner && owner !== "—" ? `Owner: ${owner}` : "No Owner";
                                        })()}
                                    </Text>
                                </View>
                                <View style={styles.listMeta}>
                                    <Ionicons name="people-outline" size={12.5} color="#2563EB" />
                                    <Text style={[styles.listMetaText, { color: theme.textSecondary }]} numberOfLines={1}>
                                        {(() => {
                                            const associate = resolveName(deal.associatedContact, getLookupValue, findUser);
                                            return associate && associate !== "—" ? `Associate: ${associate}` : "No Associate";
                                        })()}
                                    </Text>
                                </View>
                            </View>

                            <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                <Text style={[styles.dealAmount, { color: isDark ? color : '#0B1E3D' }]}>{formatAmount(amount)}</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={{ color: '#2563EB', fontWeight: '700', fontSize: 11 }}>{userName}</Text>
                                    <Text style={{ color: '#64748B', fontSize: 10, fontWeight: '600' }}>{deal.createdAt ? new Date(deal.createdAt).toLocaleDateString("en-IN") : ""}</Text>
                                </View>
                            </View>
                        </View>
                    </View>
            </Pressable>
        </Swipeable>
    );
});

export default function DealsScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const { trackCall } = useCallTracking();
    const router = useRouter();
    const { getLookupValue } = useLookup();
    const isAuthenticated = useAuth().isAuthenticated;
    const userCtx = (useUsers() as any) || {};
    const users: any[] = userCtx.users || [];
    const teams: any[] = userCtx.teams || [];
    const findUser = userCtx.findUser;
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [showSortModal, setShowSortModal] = useState(false);
    const [sortBy, setSortBy] = useState("newest");
    const [filters, setFilters] = useState<DealFilters>(EMPTY_DEAL_FILTERS);
    const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
    const activeRowRef = useRef<any>(null);

    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    // Action Hub State
    const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const [showStagePicker, setShowStagePicker] = useState(false);
    const [showTagEditor, setShowTagEditor] = useState(false);
    // const [users, setUsers] = useState<any[]>([]);
    const [newTag, setNewTag] = useState("");
    const [transferNote, setTransferNote] = useState("");
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;

    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [bulkAssignVisible, setBulkAssignVisible] = useState(false);
    const [dealScores, setDealScores] = useState<Record<string, { score: number; color: string; label: string }>>({});
    const [contactPickerVisible, setContactPickerVisible] = useState(false);
    const [availableContacts, setAvailableContacts] = useState<any[]>([]);
    const [pendingAction, setPendingAction] = useState<{ type: string; deal: Deal } | null>(null);
    const [activePipelineStage, setActivePipelineStage] = useState<string | null>(null);
    const [densityStats, setDensityStats] = useState<Array<{ stage: string; count: number }>>([]);
    const [isPublishing, setIsPublishing] = useState(false);
    const [serverTotalCount, setServerTotalCount] = useState<number | null>(null);

    // Match Centre States
    const [matchesVisible, setMatchesVisible] = useState(false);
    const [matchingLeads, setMatchingLeads] = useState<any[]>([]);
    const [fetchingMatches, setFetchingMatches] = useState(false);
    const [matchesForDeal, setMatchesForDeal] = useState<Deal | null>(null);

    const lastFetchTime = useRef<number>(0);

    const {
        items: deals,
        setItems: setDeals,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        filtering,
        revalidating,
        refreshing,
        loadingMore,
        page,
        loadMore,
        refresh: onRefresh,
        reload: reloadDeals,
    } = usePaginatedSearch<Deal, { sortBy: string; filters: DealFilters; activePipelineStage: string | null }>({
        initialFilters: { sortBy: "newest", filters: EMPTY_DEAL_FILTERS, activePipelineStage: null },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@cache_deals_list_default_v3",
        enabled: isAuthenticated,
        isDefaultFilterFn: (f) =>
            f.sortBy === "newest" &&
            !f.activePipelineStage &&
            countActiveDealFilters(f.filters) === 0,
        fetcher: async (params, opts) => {
            const [res, densityRes] = await Promise.all([
                getDeals(params, opts),
                params.page === "1" && typeof getStageDensity === "function"
                    ? getStageDensity("deal").catch(() => null)
                    : Promise.resolve(null),
            ]);
            if (densityRes?.success && Array.isArray(densityRes?.density)) {
                setDensityStats(densityRes.density);
            }
            return res;
        },
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const sortField =
                f.sortBy === 'unit-seq'
                    ? 'unitNo'
                    : f.sortBy === 'newest' || f.sortBy === 'oldest'
                    ? 'createdAt'
                    : f.sortBy === 'amount-high' || f.sortBy === 'amount-low'
                    ? 'price'
                    : f.sortBy;
            const sortOrder = f.sortBy === 'unit-seq' || f.sortBy === 'oldest' || f.sortBy === 'amount-low' ? '1' : '-1';
            const apiFilters = buildDealApiParams(f.filters);
            const params: Record<string, any> = {
                ...apiFilters,
                page: String(pg),
                limit: String(lim),
                view: 'compact',
                sortBy: sortField,
                sortOrder,
            };
            if (q) params.search = q;
            if (f.activePipelineStage) {
                params.stage = f.activePipelineStage === "closed" ? "Closed" : f.activePipelineStage;
            }
            return params;
        },
        onResponse: (res, meta) => {
            if (meta.page === 1) {
                if (!meta.isSearch) lastFetchTime.current = Date.now();
                if (typeof res?.totalCount === 'number') setServerTotalCount(res.totalCount);
                else if (typeof res?.total === 'number') setServerTotalCount(res.total);
            }
            const visibleIds = extractList(res)
                .map((d: any) => String(d?._id || ""))
                .filter(Boolean);
            if (visibleIds.length > 0) {
                getDealScores(visibleIds)
                    .then((scores) => setDealScores((prev) => (meta.page === 1 ? scores : { ...prev, ...scores })))
                    .catch(() => {});
            } else if (meta.page === 1) {
                setDealScores({});
            }
        },
        onError: (err) => {
            if (deals.length === 0) {
                Alert.alert("Data Load Error", `Could not load deals:\n${err?.message || "Sync failed"}`, [
                    { text: "Retry", onPress: () => reloadDeals(1) }
                ]);
            }
        },
    });

    const pipelineStats = useMemo(() => {
        const stats: Record<string, number> = {};
        const stageColorMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;

        if (densityStats.length > 0) {
            densityStats.forEach(entry => {
                let stage = String(entry.stage || "open").toLowerCase();
                if (isClosedDealStage(stage)) stage = "closed";
                stats[stage] = (stats[stage] || 0) + (Number(entry.count) || 0);
            });
        } else {
            deals.forEach(d => {
                let stage = (resolveName(d.stage, getLookupValue) || "open").toLowerCase();
                if (isClosedDealStage(stage)) {
                    stage = 'closed';
                }
                stats[stage] = (stats[stage] || 0) + 1;
            });
        }

        const order = ['open', 'quote', 'negotiation', 'booked', 'closed'];
        return order.map(s => ({
            label: s,
            count: stats[s] || 0,
            color: stageColorMap[s] || "#64748B"
        }));
    }, [deals, densityStats, theme.background, isDark, getLookupValue]);

    const didMountDealsFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountDealsFiltersRef.current) {
            didMountDealsFiltersRef.current = true;
            return;
        }
        setHookFilters({ sortBy, filters, activePipelineStage });
    }, [sortBy, filters, activePipelineStage, setHookFilters]);

    const fetchDeals = useCallback(() => {
        reloadDeals(1);
    }, [reloadDeals]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (isAuthenticated && lastFetchTime.current > 0 && (now - lastFetchTime.current > 120000)) {
                reloadDeals(1);
            }
        }, [reloadDeals, isAuthenticated])
    );

    const filteredDeals = useMemo(() => {
        const hasExplicitClosedInFilters = Array.isArray(filters.stage) && filters.stage.some((s: string) => isClosedDealStage(s) || String(s).toLowerCase() === 'all');
        const seen = new Set<string>();
        return deals.filter((d: any) => {
            const id = d?._id || d?.id;
            if (!id || seen.has(id)) return false;
            seen.add(id);
            if (!activePipelineStage && !hasExplicitClosedInFilters) {
                const s = resolveName(d.stage, getLookupValue);
                if (isClosedDealStage(s)) return false;
            }
            return true;
        });
    }, [deals, activePipelineStage, filters.stage, getLookupValue]);

    const filtersCount = useMemo(() => countActiveDealFilters(filters), [filters]);

    const dealFilterChips = useMemo(
        () =>
            buildGenericFilterChips<DealFilters>(
                filters,
                EMPTY_DEAL_FILTERS,
                {
                    intent: 'Intent',
                    stage: 'Stage',
                    scoreBand: 'Score',
                    activityFilter: 'Activity',
                    hasLeads: 'Matched Leads',
                    negotiable: 'Pricing',
                    isPublished: 'Published',
                    verificationStatus: 'Authority',
                    assignedTo: 'Assigned',
                    team: 'Team',
                    category: 'Category',
                    subCategory: 'Sub-Category',
                    unitType: 'Unit Type',
                    builtupType: 'Built-up',
                    sizeType: 'Size',
                    minSize: 'Min Size',
                    maxSize: 'Max Size',
                    project: 'Project',
                    block: 'Block',
                    location: 'Area',
                    direction: 'Direction',
                    roadWidth: 'Road Width',
                    facing: 'Facing',
                    minPrice: 'Min Price',
                    maxPrice: 'Max Price',
                    minRate: 'Min Rate',
                    maxRate: 'Max Rate',
                    dealType: 'Deal Type',
                    transactionType: 'Txn Type',
                    source: 'Source',
                    tags: 'Tags',
                    mandateType: 'Mandate',
                    heartbeatStatus: 'Heartbeat',
                    tenantType: 'Tenant Type',
                    datePreset: 'Date',
                    createdFrom: 'From',
                    createdTo: 'To',
                },
                (key) => setFilters((prev) => ({ ...prev, [key]: EMPTY_DEAL_FILTERS[key] })),
                (key, val) => {
                    if (key === 'assignedTo' && Array.isArray(val)) {
                        return val.map((id) => findUser?.(id)?.fullName || id).join(', ');
                    }
                    return '';
                }
            ),
        [filters, findUser]
    );

    const handleSearch = (text: string) => {
        setSearch(text);
    };

    const renderHeader = () => (
        <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
            <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                <View style={styles.header}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => setActivePipelineStage(null)}
                        style={{ flex: 1 }}
                    >
                        <View style={styles.headerTitleLine}>
                            <Text style={styles.headerTitle}>Deals</Text>
                            <View style={styles.whiteCountBadge}>
                                <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{serverTotalCount ?? filteredDeals.length}</Text>
                            </View>
                        </View>
                        <Text style={styles.headerSubtitle}>{serverTotalCount ?? filteredDeals.length} active opportunities</Text>
                    </TouchableOpacity>

                    <View style={styles.headerRightBtns}>
                        <View style={styles.viewModeToggle}>
                            <TouchableOpacity
                                onPress={() => setViewMode('list')}
                                style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
                                accessibilityRole="button"
                                accessibilityLabel="List view"
                            >
                                <Ionicons name="list" size={16} color={viewMode === 'list' ? accents.heroBg : '#CBD5E1'} />
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => setViewMode('map')}
                                style={[styles.viewToggleBtn, viewMode === 'map' && styles.viewToggleBtnActive]}
                                accessibilityRole="button"
                                accessibilityLabel="Map view"
                            >
                                <Ionicons name="map" size={16} color={viewMode === 'map' ? accents.heroBg : '#CBD5E1'} />
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                            style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                            onPress={() => router.push("/add-deal")}
                            accessibilityRole="button"
                            accessibilityLabel="Add deal"
                        >
                            <HeaderAddIcon icon="wallet-outline" badgeBgColor={accents.primary} />
                        </TouchableOpacity>
                    </View>
                </View>

                <HeroSearchBar
                    containerStyle={styles.commandBar}
                    inputStyle={styles.commandInput}
                    placeholder="Search unit, project, block or location..."
                    value={search}
                    onChangeText={handleSearch}
                    onClear={() => handleSearch("")}
                    returnKeyType="search"
                    searchAccessibilityLabel="Search deals"
                    clearAccessibilityLabel="Clear deal search"
                    searching={Boolean(searching || filtering || revalidating || (loading && deals.length > 0))}
                    onPressSort={() => setShowSortModal(true)}
                    onPressFilter={() => setShowFilterModal(true)}
                    sortActive={sortBy !== 'newest'}
                    filterCount={filtersCount}
                    accentColor={accents.primary}
                    badgeTextColor={accents.heroBg}
                    sortAccessibilityLabel="Sort deals"
                    filterAccessibilityLabel="Filter deals"
                />

                {pipelineStats.length > 0 && (
                    <>
                        <DealPipelineHorizontal
                            stages={pipelineStats}
                            activeStage={activePipelineStage}
                            onStagePress={setActivePipelineStage}
                        />
                        {activePipelineStage && isClosedDealStage(activePipelineStage) && (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 2, gap: 8, flexDirection: "row", alignItems: "center" }}
                            >
                                {CLOSED_DEAL_SUB_STAGES.map((sub) => {
                                    const isSubActive = activePipelineStage.toLowerCase() === sub.key.toLowerCase();
                                    return (
                                        <TouchableOpacity
                                            key={sub.key}
                                            onPress={() => setActivePipelineStage(sub.key)}
                                            style={{
                                                paddingHorizontal: 10,
                                                paddingVertical: 4,
                                                borderRadius: 999,
                                                borderWidth: 1,
                                                borderColor: isSubActive ? "#10b981" : "rgba(255,255,255,0.22)",
                                                backgroundColor: isSubActive ? "#10b98133" : "rgba(255,255,255,0.08)",
                                            }}
                                        >
                                            <Text style={{ fontSize: 10, fontWeight: "800", color: isSubActive ? "#34d399" : "#E2E8F0" }}>
                                                {sub.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}
                    </>
                )}
            </SafeAreaView>
        </View>
    );

    const openHub = (deal: Deal) => {
        setSelectedDeal(deal);
        setHubVisible(true);
        setShowReassign(false);
        setShowStagePicker(false);
        setShowTagEditor(false);
        setTransferNote("");
        Animated.spring(slideAnim, {
            toValue: 0,
            useNativeDriver: true,
            tension: 50,
            friction: 8
        }).start();
    };

    const closeHub = () => {
        Animated.timing(slideAnim, {
            toValue: Dimensions.get('window').height,
            duration: 200,
            useNativeDriver: true
        }).start(() => {
            setHubVisible(false);
            setSelectedDeal(null);
        });
    };

    const handleRunMatch = async (deal: Deal) => {
        closeHub();
        setMatchesForDeal(deal);
        setMatchesVisible(true);
        setFetchingMatches(true);
        setMatchingLeads([]);

        const res = await safeApiCallSingle(() => getMatchingLeads(deal._id));
        if (!res.error && res.data) {
            const data = (res.data as any).matchingLeads || (Array.isArray((res.data as any)?.data) ? (res.data as any).data : (Array.isArray(res.data) ? res.data : []));
            setMatchingLeads(data);
        } else {
            Alert.alert("Match Failed", "Could not fetch matching leads.");
        }
        setFetchingMatches(false);
    };

    // Communication Logic with Multi-Contact Support for Deals
    const getContactsForDeal = (deal: Deal) => {
        const contacts: any[] = [];
        const seen = new Set();

        const addUnique = (name: string, phone: string | undefined, email: string | undefined, type: string) => {
            if (!phone && !email) return;
            const key = `${name}-${phone}-${email}`.toLowerCase();
            if (seen.has(key)) return;
            contacts.push({ name, phone, email, type });
            seen.add(key);
        };

        const extractFromObj = (obj: any, type: string) => {
            if (!obj || typeof obj !== 'object') return;
            const name = obj.name || obj.fullName || type;
            if (obj.phones && obj.phones.length > 0) {
                obj.phones.forEach((p: any) => addUnique(name, p.number || p.phone, obj.email, type));
            } else {
                addUnique(name, obj.phone || obj.mobile || obj.number, obj.email, type);
            }
        };

        // 1. Associated Contact (Main Client)
        extractFromObj(deal.associatedContact, 'Client');

        // 2. Owner Stakeholder
        extractFromObj(deal.owner, 'Owner');

        // 3. Party Structure (Buyer, Seller, etc.)
        if (deal.partyStructure) {
            const ps = deal.partyStructure;
            extractFromObj(ps.buyer, 'Buyer');
            extractFromObj(ps.owner, 'Seller');
            extractFromObj(ps.channelPartner, 'CP');
            extractFromObj(ps.internalRM, 'RM');
        }

        // 4. Fallback top-level fields
        addUnique((deal as any).clientName || "Client", (deal as any).clientPhone, (deal as any).clientEmail, 'Client');
        addUnique((deal as any).ownerName || "Owner", (deal as any).ownerPhone, (deal as any).ownerEmail, 'Owner');

        return contacts;
    };

    const handleCommunicationAction = (deal: Deal, actionType: string) => {
        const contacts = getContactsForDeal(deal);

        if (contacts.length === 0) {
            Alert.alert("No Contact", "No phone number or email linked to this deal.");
            return;
        }

        if (contacts.length === 1) {
            executeAction(contacts[0], actionType, deal);
        } else {
            setAvailableContacts(contacts);
            setPendingAction({ type: actionType, deal });
            setContactPickerVisible(true);
        }
    };

    const executeAction = (contact: any, type: string, deal: Deal) => {
        const rawPhone = contact.phone || "";
        const phone = rawPhone.replace(/[^0-9]/g, "");
        const email = contact.email || "";

        console.log(`[Deal Action] Type: ${type}`);

        switch (type) {
            case 'CALL':
                if (!phone || phone.trim().length < 10) {
                    Alert.alert("Error", "No valid phone number for this contact.");
                    return;
                }
                trackCall(phone, deal._id, "Deal", getDealTitle(deal, getLookupValue, findUser));
                break;
            case 'WHATSAPP':
                if (!phone || phone.trim().length < 10) {
                    Alert.alert("Error", "Invalid phone number for WhatsApp.");
                    return;
                }
                const waUrl = `whatsapp://send?phone=${phone.length === 10 ? "91" + phone : phone}`;
                Linking.openURL(waUrl).catch(() => {
                    Linking.openURL(`https://wa.me/${phone.length === 10 ? "91" + phone : phone}`).catch(() => Alert.alert("Error", "Could not open WhatsApp."));
                });
                break;
            case 'SMS':
                if (!phone || phone.trim() === "") {
                    Alert.alert("Error", "No mobile number available for SMS.");
                    return;
                }
                Linking.openURL(`sms:${phone}`).catch(() => Alert.alert("Error", "Could not open SMS app."));
                break;
            case 'EMAIL':
                if (!email || email.trim() === "") {
                    Alert.alert("No Email", "No email linked to this contact.");
                    return;
                }
                Linking.openURL(`mailto:${email}`).catch(() => Alert.alert("Error", "Could not open Email app."));
                break;
        }
    };

    const handleCall = useCallback((deal: Deal) => handleCommunicationAction(deal, 'CALL'), [handleCommunicationAction]);
    const handleWhatsApp = useCallback((deal: Deal) => handleCommunicationAction(deal, 'WHATSAPP'), [handleCommunicationAction]);
    const handleSMS = useCallback((deal: Deal) => handleCommunicationAction(deal, 'SMS'), [handleCommunicationAction]);
    const handleEmail = useCallback((deal: Deal) => handleCommunicationAction(deal, 'EMAIL'), [handleCommunicationAction]);

    const handleDealPress = useCallback((item: Deal) => {
        if (activeRowRef.current) {
            activeRowRef.current.close();
            activeRowRef.current = null;
            return;
        }
        const unitNo = item.unitNo || item.unitNumber || (typeof item.inventoryId === 'object' ? (item.inventoryId?.unitNo || item.inventoryId?.unitNumber) : "") || "N/A";
        const projectName = item.projectName || (item.projectId && typeof item.projectId === 'object' ? (item.projectId as any).name : "") || "Unnamed Project";
        const stage = resolveName(item.stage, getLookupValue, findUser);
        const amount = item.price || item.amount || 0;
        const associate = resolveName(item.associatedContact, getLookupValue, findUser);

        seedDetailEntity("deal", item._id, item);
        router.push({
            pathname: "/deal-detail",
            params: {
                id: item._id,
                ghost_unitNo: unitNo,
                ghost_projectName: projectName,
                ghost_stage: stage,
                ghost_amount: amount.toString(),
                ghost_associate: associate
            }
        });
    }, [getLookupValue, findUser, router]);

    const handleDealMenuPress = useCallback((item: Deal) => {
        openHub(item);
    }, []);

    const renderDealItem = useCallback(({ item, index }: { item: Deal; index: number }) => (
        <DealCard
            deal={item}
            idx={index}
            onPress={handleDealPress}
            onLongPress={handleDealMenuPress}
            onCall={handleCall}
            onWhatsApp={handleWhatsApp}
            onSMS={handleSMS}
            onEmail={handleEmail}
            onMenuPress={handleDealMenuPress}
            getLookupValue={getLookupValue}
            findUser={findUser}
            liveScore={dealScores[item._id]}
            onSwipeWillOpen={onSwipeableWillOpen}
        />
    ), [handleDealPress, handleDealMenuPress, handleCall, handleWhatsApp, handleSMS, handleEmail, getLookupValue, findUser, dealScores, onSwipeableWillOpen]);

    // Action Grid Handlers
    const handleReassign = async (userId: string) => {
        if (!selectedDeal) return;
        
        // 🚀 OPTIMISTIC UI (list + SWR cache + detail cache)
        const previousDeals = [...deals];
        const previousSelected = { ...selectedDeal };
        const updatedDeal = { ...selectedDeal, assignedTo: userId };
        
        setDeals(prev => prev.map(d => d._id === selectedDeal._id ? updatedDeal : d));
        const rollbackSwr = applyOptimisticSwrPatch("@cache_deals_list_default_v1", selectedDeal._id, { assignedTo: userId });
        const rollbackDetail = patchDetailSnapshot("deal", selectedDeal._id, { assignedTo: userId });
        setSelectedDeal(updatedDeal);
        closeHub();

        const res = await safeApiCallSingle(() => updateDeal(selectedDeal._id, { assignedTo: userId }));
        if (!res.error) {
            Vibration.vibrate(50);
        } else {
            const isDup = res.backendCode === 'DUPLICATE_DEAL' || res.httpStatus === 409;
            Alert.alert(isDup ? "Duplicate Deal" : "Update Failed", isDup ? (res.backendMessage || res.error || "An active deal already exists.") : "Reverting reassignment.");
            rollbackSwr();
            rollbackDetail();
            setDeals(previousDeals);
            setSelectedDeal(previousSelected);
        }
    };

    const handleStageUpdate = async (stage: string) => {
        if (!selectedDeal) return;
        
        // 🚀 OPTIMISTIC UI (list + SWR cache + detail cache)
        const previousDeals = [...deals];
        const previousSelected = { ...selectedDeal };
        const updatedDeal = { ...selectedDeal, stage };
        
        setDeals(prev => prev.map(d => d._id === selectedDeal._id ? updatedDeal : d));
        const rollbackSwr = applyOptimisticSwrPatch("@cache_deals_list_default_v1", selectedDeal._id, { stage });
        const rollbackDetail = patchDetailSnapshot("deal", selectedDeal._id, { stage });
        setSelectedDeal(updatedDeal);
        closeHub();

        const res = await safeApiCallSingle(() => updateDeal(selectedDeal._id, { stage }));
        if (!res.error) {
            Vibration.vibrate(50);
        } else {
            const isDup = res.backendCode === 'DUPLICATE_DEAL' || res.httpStatus === 409;
            Alert.alert(isDup ? "Duplicate Deal" : "Update Failed", isDup ? (res.backendMessage || res.error || "An active deal already exists.") : "Reverting stage change.");
            rollbackSwr();
            rollbackDetail();
            setDeals(previousDeals);
            setSelectedDeal(previousSelected);
        }
    };

    const handleQuickDormant = async () => {
        if (!selectedDeal) return;

        // 🚀 OPTIMISTIC UI (list + SWR cache + detail cache)
        const previousDeals = [...deals];
        const previousSelected = { ...selectedDeal };
        const updatedDeal = { ...selectedDeal, status: "Dormant" };
        
        setDeals(prev => prev.map(d => d._id === selectedDeal._id ? updatedDeal : d));
        const rollbackSwr = applyOptimisticSwrPatch("@cache_deals_list_default_v1", selectedDeal._id, { status: "Dormant" });
        const rollbackDetail = patchDetailSnapshot("deal", selectedDeal._id, { status: "Dormant" });
        setSelectedDeal(updatedDeal);
        closeHub();

        const res = await safeApiCallSingle(() => updateDeal(selectedDeal._id, { status: "Dormant" }));
        if (!res.error) {
            Vibration.vibrate(50);
        } else {
            const isDup = res.backendCode === 'DUPLICATE_DEAL' || res.httpStatus === 409;
            Alert.alert(isDup ? "Duplicate Deal" : "Update Failed", isDup ? (res.backendMessage || res.error || "An active deal already exists.") : "Reverting status.");
            rollbackSwr();
            rollbackDetail();
            setDeals(previousDeals);
            setSelectedDeal(previousSelected);
        }
    };

    const handleDeleteDeal = () => {
        if (!selectedDeal || !selectedDeal._id) return;
        const targetId = selectedDeal._id;
        
        Vibration.vibrate([0, 50, 20, 50]); // Distinguishable double pulse
        Alert.alert(
            "Delete Deal Permanently?",
            `Are you sure? This will remove the deal and all associated history. This action cannot be reversed.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete Now",
                    style: "destructive",
                    onPress: async () => {
                        const previousDeals = [...deals];
                        const rollbackSwr = applyOptimisticSwrRemove("@cache_deals_list_default_v1", targetId);
                        setDeals(prev => prev.filter(d => d._id !== targetId));
                        closeHub();
                        try {
                            const res = await api.delete(`/deals/${targetId}`);
                            
                            if (res.status >= 200 && res.status < 300) {
                                Vibration.vibrate(100);
                                await deleteDetailSnapshot("deal", targetId);
                                Alert.alert("Deleted Successfully", "The deal has been permanently removed.");
                            } else {
                                throw new Error(res.data?.message || "Server rejected the request");
                            }
                        } catch (err: any) {
                            rollbackSwr();
                            setDeals(previousDeals);
                            console.error("[ACTION-DELETE-DEAL] Failed:", err);
                            const msg = err.response?.data?.message || err.message || "Network error";
                            Alert.alert("Delete Failed", msg);
                        }
                    }
                }
            ]
        );
    };

    const submitPublishData = async (dealToPublish: Deal, isPublished: boolean, shareUnitNumber: boolean, shareLocation: boolean) => {
        setIsPublishing(true);
        const payload = {
            isPublished,
            publishedAt: isPublished ? new Date().toISOString() : null,
            websiteMetadata: {
                ...(dealToPublish.websiteMetadata || {}),
                shareUnitNumber,
                shareLocation
            }
        };
        const res = await safeApiCallSingle(() => updateDeal(dealToPublish._id, payload));
        if (!res.error) {
            setDeals(prev => prev.map(d => d._id === dealToPublish._id ? { ...d, ...payload } : d));
            Alert.alert("Success", isPublished ? "Listing published to Website!" : "Listing removed from Website");
        }
        setIsPublishing(false);
    };

    const askLocationShare = (dealToActOn: Deal, shareUnit: boolean) => {
        setTimeout(() => {
            if (Platform.OS === 'web') {
                 const shareLoc = window.confirm("Share the exact House/Plot Number and Street publicly?\n\nOK for Yes, Cancel for No");
                 submitPublishData(dealToActOn, true, shareUnit, shareLoc);
            } else {
                Alert.alert(
                    "Location Privacy",
                    "Share the exact House/Plot Number and Street publicly?",
                    [
                        { text: "No, Keep Confidential", onPress: () => submitPublishData(dealToActOn, true, shareUnit, false) },
                        { text: "Yes, Share", onPress: () => submitPublishData(dealToActOn, true, shareUnit, true) }
                    ],
                    { cancelable: true }
                );
            }
        }, 300);
    };

    const handleTogglePublish = () => {
        if (!selectedDeal) return;
        
        const dealToActOn = selectedDeal;
        const newStatus = !dealToActOn.isPublished;
        
        closeHub();

        setTimeout(() => {
            if (Platform.OS === 'web') {
                if (newStatus) {
                    const shareUnit = window.confirm("Share the Unit Number publicly on the website?\n\nOK for Yes, Cancel for No");
                    askLocationShare(dealToActOn, shareUnit);
                } else {
                    const confirmUnpublish = window.confirm("Remove this deal from the website?");
                    if (confirmUnpublish) submitPublishData(dealToActOn, false, false, false);
                }
            } else {
                if (newStatus) {
                    Alert.alert(
                        "Unit Privacy",
                        "Share the Unit Number publicly on the website?",
                        [
                            { text: "No, Keep Confidential", onPress: () => askLocationShare(dealToActOn, false) },
                            { text: "Yes, Share Unit No", onPress: () => askLocationShare(dealToActOn, true) }
                        ],
                        { cancelable: true }
                    );
                } else {
                    Alert.alert(
                        "Unpublish",
                        "Remove this deal from the website?",
                        [
                            { text: "Cancel", style: "cancel" },
                            { text: "Unpublish", style: "destructive", onPress: () => submitPublishData(dealToActOn, false, false, false) }
                        ]
                    );
                }
            }
        }, 300); // Wait for modal to close
    };

    const handleRemoveTag = async (tag: string) => {
        if (!selectedDeal) return;
        const tags = (selectedDeal.tags || []).filter((t: string) => t !== tag);
        const res = await safeApiCallSingle(() => updateDeal(selectedDeal._id, { tags }));
        if (!res.error) {
            const updated = { ...selectedDeal, tags };
            setSelectedDeal(updated);
            setDeals(deals.map(d => d._id === selectedDeal._id ? updated : d));
        }
    };

    const handleAddTag = async () => {
        if (!selectedDeal || !newTag.trim()) return;
        const tags = [...(selectedDeal.tags || []), newTag.trim()];
        const res = await safeApiCallSingle(() => updateDeal(selectedDeal._id, { tags }));
        if (!res.error) {
            const updated = { ...selectedDeal, tags };
            setSelectedDeal(updated);
            setDeals(deals.map(d => d._id === selectedDeal._id ? updated : d));
            setNewTag("");
        }
    };

    const totalValue = deals.reduce((sum: number, d: Deal) => sum + (Number(d.price) || Number(d.amount) || 0), 0);

    const isDarkLayout = Boolean(isDark);

    return (
        <GestureHandlerRootView style={[styles.container, { backgroundColor: isDarkLayout ? theme.background : '#F8FAFC' }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />
            <View style={{ flex: 1 }}>
                {renderHeader()}
                <ActiveFilterChipsBar chips={dealFilterChips} onClearAll={() => setFilters(EMPTY_DEAL_FILTERS)} />
                <SkeletonHandoff
                    loading={(loading || filtering) && deals.length === 0}
                    skeleton={<ListSkeleton count={6} variant="card" />}
                >
                    {viewMode === 'map' ? (
                        <DealsMapView
                            deals={filteredDeals}
                            theme={theme}
                            isDark={isDark}
                            accentColor={accents.primary}
                            resolveLabel={(val) => resolveName(val, getLookupValue, findUser)}
                            onSwitchToList={() => setViewMode('list')}
                            onOpenDeal={(deal, entry) => {
                                router.push({
                                    pathname: "/deal-detail",
                                    params: {
                                        id: deal._id,
                                        ghost_unitNo: entry.unitNo,
                                        ghost_projectName: entry.projectName,
                                        ghost_stage: entry.stage,
                                        ghost_amount: (deal.price || deal.amount || 0).toString(),
                                        ghost_associate: resolveName(deal.associatedContact, getLookupValue, findUser),
                                    },
                                });
                            }}
                        />
                    ) : (
                        <FlashList
                            data={filteredDeals}
                            extraData={dealScores}
                            keyExtractor={(item: any) => item._id}
                            onScrollBeginDrag={() => {
                                if (activeRowRef.current) {
                                    activeRowRef.current.close();
                                    activeRowRef.current = null;
                                }
                            }}
                            renderItem={renderDealItem}
                            contentContainerStyle={styles.list}
                            onEndReached={loadMore}
                            onEndReachedThreshold={0.5}
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />}
                            ListFooterComponent={loadingMore ? <ActivityIndicator color={accents.primary} style={{ marginVertical: 20 }} /> : null}
                            ListEmptyComponent={
                                loading ? (
                                    <ListSkeleton count={6} variant="card" />
                                ) : (
                                    <View style={styles.empty}>
                                        <Ionicons name="briefcase-outline" size={64} color="#CBD5E1" />
                                        <Text style={[styles.emptyText, { color: theme.textLight }]}>{search ? "No matches found" : "Your pipeline is empty"}</Text>
                                    </View>
                                )
                            }
                        />
                    )}
                </SkeletonHandoff>
            </View>

            {/* Contact Picker Modal */}
            <Modal transparent visible={contactPickerVisible} animationType="fade" onRequestClose={() => setContactPickerVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setContactPickerVisible(false)}>
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                                width: '100%',
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Select Contact"
                            subtitle={`Choose who to ${pendingAction?.type.toLowerCase() || 'contact'}`}
                            accentColor={accents.primary}
                            icon="people"
                            onClose={() => setContactPickerVisible(false)}
                            accessibilityLabel="Close contact picker"
                        />

                        <View style={{ padding: 18 }}>
                            {availableContacts.map((contact, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={[styles.contactItem, { borderBottomColor: theme.border }]}
                                    onPress={() => {
                                        executeAction(contact, pendingAction!.type, pendingAction!.deal);
                                        setContactPickerVisible(false);
                                    }}
                                >
                                    <View style={styles.contactInfo}>
                                        <View style={[styles.contactAvatar, { backgroundColor: '#6366F120' }]}>
                                            <Ionicons
                                                name={contact.type === 'Internal RM' ? "business" : "person"}
                                                size={18}
                                                color="#6366F1"
                                            />
                                        </View>
                                        <View>
                                            <Text style={[styles.contactName, { color: theme.text }]}>{contact.name}</Text>
                                            <Text style={[styles.contactRole, { color: theme.textLight }]}>{contact.type} • {contact.phone || contact.email || "No Details"}</Text>
                                        </View>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Sort Modal */}
            <Modal transparent visible={showSortModal} animationType="fade" onRequestClose={() => setShowSortModal(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setShowSortModal(false)}>
                    <OriginAwareSheet visible={showSortModal} origin="top-right">
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                                width: '100%',
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Deals"
                            subtitle="Arrange by specific metric"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setShowSortModal(false)}
                            accessibilityLabel="Close sort modal"
                        />

                        <View style={{ padding: 18, gap: 8 }}>
                            {[
                                { id: 'unit-seq', label: 'Unit Sequence', icon: 'grid-outline' },
                                { id: 'newest', label: 'Newest First', icon: 'time' },
                                { id: 'oldest', label: 'Oldest First', icon: 'hourglass' },
                                { id: 'amount-high', label: 'Amount: High to Low', icon: 'trending-up' },
                                { id: 'amount-low', label: 'Amount: Low to High', icon: 'trending-down' },
                                { id: 'stage', label: 'By Current Stage', icon: 'layers' },
                            ].map(option => {
                                const selected = sortBy === option.id;
                                const activeColor = accents.primary;
                                return (
                                    <TouchableOpacity
                                        key={option.id}
                                        style={[
                                            styles.sortItem,
                                            {
                                                backgroundColor: selected ? accents.primaryTint : (isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC'),
                                                borderColor: selected ? activeColor : theme.border,
                                            },
                                        ]}
                                        onPress={() => { setSortBy(option.id); setShowSortModal(false); }}
                                    >
                                        <Ionicons name={option.icon as any} size={20} color={selected ? activeColor : theme.textLight} />
                                        <Text style={{ fontSize: 14, fontWeight: selected ? '800' : '600', color: selected ? activeColor : theme.text, marginLeft: 12 }}>{option.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color={activeColor} style={{ marginLeft: 'auto' }} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                    </OriginAwareSheet>
                </Pressable>
            </Modal>

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={closeHub}>
                    {(() => {
                        const dealStageStr = (resolveName(selectedDeal?.stage, getLookupValue, findUser) || "open").toLowerCase();
                        const dealStageMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
                        const selectedDealColor = dealStageMap[dealStageStr] || "#6366F1";

                        return (
                        <Animated.View
                            style={[
                                actionSheetStyles.sheetContainer,
                                {
                                    backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                    borderColor: theme.border,
                                    borderTopWidth: isDark ? 1 : 0,
                                    transform: [{ translateY: slideAnim }],
                                },
                            ]}
                        >
                        <Pressable onPress={() => {}}>
                        <ActionSheetHeader
                            title={selectedDeal ? getDealTitle(selectedDeal) : "Deal Actions"}
                            subtitle={selectedDeal?.dealId || "Quick Actions"}
                            accentColor={selectedDealColor}
                            icon="trending-up"
                            onClose={closeHub}
                            accessibilityLabel="Close deal actions"
                        />
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={[actionSheetStyles.sheetBody, { paddingBottom: 40 }]}
                        >
                            <View style={actionSheetStyles.actionGrid}>
                                <ActionGridTile
                                    icon="create"
                                    label="Edit"
                                    color="#2563EB"
                                    onPress={() => { router.push(`/add-deal?id=${selectedDeal?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="business"
                                    label="Builtup"
                                    color="#F59E0B"
                                    onPress={() => {
                                        if (selectedDeal) router.push(`/add-builtup-details?id=${selectedDeal._id}&type=Deal`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="git-compare"
                                    label="Match"
                                    color="#DB2777"
                                    onPress={() => selectedDeal && handleRunMatch(selectedDeal)}
                                />
                                <ActionGridTile
                                    icon="handshake-outline"
                                    label="Offer"
                                    color="#F59E0B"
                                    onPress={() => { router.push(`/add-offer?dealId=${selectedDeal?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="calculator"
                                    label="Quote"
                                    color="#10B981"
                                    onPress={() => { router.push(`/add-quote?dealId=${selectedDeal?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="document-attach"
                                    label="Doc"
                                    color="#0EA5E9"
                                    onPress={() => { router.push(`/documents?dealId=${selectedDeal?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="calendar"
                                    label="Book"
                                    color="#DC2626"
                                    onPress={() => { router.push(`/add-booking?dealId=${selectedDeal?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="cloud-upload"
                                    label="Upload"
                                    color="#16A34A"
                                    onPress={() => {
                                        const invId = (selectedDeal?.inventoryId as any)?._id || selectedDeal?.inventoryId;
                                        if (!invId || invId === "undefined") {
                                            Alert.alert("Missing Connection", "This deal is not linked to any inventory item. Media cannot be uploaded.");
                                            return;
                                        }
                                        router.push(`/upload-media?id=${invId}`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="add-circle"
                                    label="Activity"
                                    color="#EA580C"
                                    onPress={() => { router.push(`/add-activity?id=${selectedDeal?._id}&type=Deal`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="git-network"
                                    label="Stage"
                                    color="#DB2777"
                                    active={showStagePicker}
                                    onPress={() => { setShowStagePicker(!showStagePicker); setShowReassign(false); }}
                                />
                                <ActionGridTile
                                    icon="person-add"
                                    label="Assign"
                                    color="#7C3AED"
                                    active={showReassign}
                                    onPress={() => { setShowReassign(!showReassign); setShowStagePicker(false); }}
                                />
                                <ActionGridTile
                                    icon="pricetags"
                                    label="Tag"
                                    color="#4F46E5"
                                    active={showTagEditor}
                                    onPress={() => { setShowTagEditor(!showTagEditor); setShowStagePicker(false); setShowReassign(false); }}
                                />
                                <ActionGridTile
                                    icon={selectedDeal?.isPublished ? "globe" : "globe-outline"}
                                    label={selectedDeal?.isPublished ? "Unpub." : "Publish"}
                                    color={selectedDeal?.isPublished ? "#10B981" : "#0EA5E9"}
                                    loading={isPublishing}
                                    disabled={isPublishing}
                                    onPress={handleTogglePublish}
                                />
                            </View>

                            <View style={styles.dangerZone}>
                                <TouchableOpacity 
                                    style={[styles.dangerBtn, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.1)' : "#FEF2F2" }]} 
                                    onPress={handleDeleteDeal}
                                >
                                    <Ionicons name="trash-outline" size={20} color="#EF4444" />
                                    <Text style={styles.dangerBtnText}>Delete Deal</Text>
                                </TouchableOpacity>
                            </View>

                            {showStagePicker && (
                                <View style={[styles.pickerView, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F8FAFC' }]}>
                                    <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>Change Stage</Text>
                                    <View style={styles.chipList}>
                                        {['open', 'quote', 'negotiation', 'booked', 'closed won', 'closed lost', 'cancelled', 'dormant'].map((s) => {
                                            const stageColorMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
                                            const color = stageColorMap[s] || "#64748B";
                                            return (
                                                <TouchableOpacity
                                                    key={s}
                                                    style={[styles.actionChip, { borderColor: isDark ? 'rgba(255,255,255,0.1)' : color, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#fff' }]}
                                                    onPress={() => handleStageUpdate(s)}
                                                >
                                                    <Text style={[styles.actionChipText, { color: color }]}>{s.toUpperCase()}</Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                </View>
                            )}

                            {showReassign && (
                                <View style={[styles.pickerView, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F8FAFC' }]}>
                                    <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>Reassign Deal</Text>
                                    
                                    <TextInput
                                        style={[styles.tagInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border, marginBottom: 16, height: 80, textAlignVertical: 'top' }]}
                                        placeholder="Add transfer notes..."
                                        placeholderTextColor={theme.textMuted}
                                        multiline
                                        value={transferNote}
                                        onChangeText={setTransferNote}
                                    />

                                    <View style={styles.chipList}>
                                        {users.map((u) => {
                                            const isAssigned = selectedDeal?.assignedTo === u._id || selectedDeal?.owner === u._id;
                                            return (
                                                <TouchableOpacity
                                                    key={u._id}
                                                    style={[
                                                        styles.actionChip, 
                                                        { 
                                                            borderColor: isAssigned ? '#7C3AED' : theme.border, 
                                                            backgroundColor: isAssigned ? '#7C3AED10' : theme.card 
                                                        }
                                                    ]}
                                                    onPress={async () => {
                                                        const res = await safeApiCallSingle(() => updateDeal(selectedDeal!._id, { 
                                                            assignedTo: u._id, 
                                                            owner: u._id,
                                                            assignmentNote: transferNote.trim() || 'Direct transfer' 
                                                        } as any));
                                                        if (!res.error) {
                                                            setTransferNote("");
                                                            fetchDeals();
                                                            closeHub();
                                                            Vibration.vibrate(20);
                                                            Alert.alert("Success", "Deal reassigned professionally.");
                                                        }
                                                    }}
                                                >
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: theme.primary + '15', justifyContent: 'center', alignItems: 'center' }}>
                                                            <Text style={{ fontSize: 10, fontWeight: '800', color: theme.primary }}>{(u.fullName || u.name || "?")[0].toUpperCase()}</Text>
                                                        </View>
                                                        <Text style={[styles.actionChipText, { color: isAssigned ? '#7C3AED' : theme.text }]}>{u.fullName || u.name}</Text>
                                                        {isAssigned && <Ionicons name="checkmark-circle" size={16} color="#7C3AED" />}
                                                    </View>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                </View>
                            )}

                            {showTagEditor && (
                                <View style={[styles.pickerView, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F8FAFC' }]}>
                                    <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>Deal Tagging</Text>
                                    <View style={styles.tagInputRow}>
                                        <TextInput
                                            style={[styles.tagInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]}
                                            placeholder="Add descriptive tag..."
                                            placeholderTextColor={theme.textMuted}
                                            value={newTag}
                                            onChangeText={setNewTag}
                                            onSubmitEditing={handleAddTag}
                                        />
                                        <TouchableOpacity style={[styles.addTagBtn, { backgroundColor: theme.primary }]} onPress={handleAddTag}>
                                            <Ionicons name="add" size={20} color="#fff" />
                                        </TouchableOpacity>
                                    </View>
                                    <View style={styles.chipList}>
                                        {(selectedDeal?.tags || []).map((t: string, idx: number) => (
                                            <View key={idx} style={[styles.tagChip, { backgroundColor: theme.primary + '10', borderColor: theme.primary + '20' }]}>
                                                <Text style={[styles.tagChipText, { color: theme.primary }]}>{t}</Text>
                                                <TouchableOpacity onPress={() => handleRemoveTag(t)} style={{ marginLeft: 4 }}>
                                                    <Ionicons name="close-circle" size={16} color={theme.primary + '80'} />
                                                </TouchableOpacity>
                                            </View>
                                        ))}
                                    </View>
                                </View>
                            )}
                        </ScrollView>
                    </Pressable>
                </Animated.View>
                        );
                    })()}
            </Pressable>
            </Modal>

            {/* Contact Picker Modal */}
            <Modal transparent visible={contactPickerVisible} animationType="fade" onRequestClose={() => setContactPickerVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setContactPickerVisible(false)}>
                    <View style={[styles.contactPickerSheet, { backgroundColor: theme.card }]}>
                        <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
                        <Text style={[styles.sheetTitle, { color: theme.text }]}>Select Contact</Text>
                        <Text style={[styles.sheetSub, { color: theme.textLight }]}>Choose recipient for {pendingAction?.type.toLowerCase()}</Text>

                        <View style={{ marginTop: 10 }}>
                            {availableContacts.map((contact, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={styles.contactItem}
                                    onPress={() => {
                                        executeAction(contact, pendingAction!.type, pendingAction!.deal);
                                        setContactPickerVisible(false);
                                    }}
                                >
                                    <View style={styles.contactInfo}>
                                        <View style={[styles.contactAvatar, { backgroundColor: (contact.type === 'Owner' || contact.type === 'Seller') ? theme.danger + '20' : theme.primary + '20' }]}>
                                            <Ionicons
                                                name={(contact.type === 'Owner' || contact.type === 'Seller') ? "person" : "people"}
                                                size={18}
                                                color={(contact.type === 'Owner' || contact.type === 'Seller') ? theme.danger : theme.primary}
                                            />
                                        </View>
                                        <View>
                                            <Text style={[styles.contactName, { color: theme.text }]}>{contact.name}</Text>
                                            <Text style={[styles.contactRole, { color: theme.textLight }]}>{contact.type} • {contact.phone || contact.email}</Text>
                                        </View>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color="#CBD5E1" />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Matches Modal */}
            <Modal transparent visible={matchesVisible} animationType="slide" onRequestClose={() => setMatchesVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setMatchesVisible(false)}>
                    <View style={[styles.contactPickerSheet, { backgroundColor: theme.card, maxHeight: '80%' }]}>
                        <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
                        <Text style={[styles.sheetTitle, { color: theme.text }]}>Matched Leads</Text>
                        <Text style={[styles.sheetSub, { color: theme.textLight }]}>{getDealTitle(matchesForDeal as Deal, getLookupValue, findUser)}</Text>

                        {fetchingMatches ? (
                            <View style={{ padding: 40, alignItems: 'center' }}>
                                <ActivityIndicator size="large" color="#DB2777" />
                                <Text style={{ marginTop: 12, color: theme.textLight }}>Finding best matches...</Text>
                            </View>
                        ) : (
                            <ScrollView style={{ marginTop: 16 }} showsVerticalScrollIndicator={false}>
                                {matchingLeads.length === 0 ? (
                                    <View style={{ padding: 40, alignItems: 'center' }}>
                                        <Ionicons name="sad-outline" size={48} color={theme.border} />
                                        <Text style={{ marginTop: 12, color: theme.textLight, fontSize: 16, fontWeight: '600' }}>No perfect matches found</Text>
                                    </View>
                                ) : (
                                    matchingLeads.map((lead, idx) => (
                                        <TouchableOpacity
                                            key={idx}
                                            style={[styles.contactItem, { borderColor: theme.border }]}
                                            onPress={() => {
                                                setMatchesVisible(false);
                                                router.push(`/lead-detail?id=${lead._id}`);
                                            }}
                                        >
                                            <View style={styles.contactInfo}>
                                                <View style={[styles.contactAvatar, { backgroundColor: '#DB277720' }]}>
                                                    <Ionicons name="person" size={18} color="#DB2777" />
                                                </View>
                                                <View>
                                                    <Text style={[styles.contactName, { color: theme.text }]}>{lead.firstName} {lead.lastName}</Text>
                                                    <Text style={[styles.contactRole, { color: theme.textLight }]}>{resolveName(lead.location, getLookupValue)} • {resolveName(lead.intent, getLookupValue)}</Text>
                                                </View>
                                            </View>
                                            <View style={{ alignItems: 'flex-end' }}>
                                                {lead.matchScore && (
                                                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#DB2777' }}>{lead.matchScore}% Match</Text>
                                                )}
                                                <Ionicons name="chevron-forward" size={18} color="#CBD5E1" style={{ marginTop: 4 }} />
                                            </View>
                                        </TouchableOpacity>
                                    ))
                                )}
                            </ScrollView>
                        )}
                    </View>
                </Pressable>
            </Modal>

            <TouchableOpacity style={styles.fab} onPress={() => router.push("/add-deal")}>
                <Ionicons name="add" size={32} color="#fff" />
            </TouchableOpacity>

            <DealFilterModal
                visible={showFilterModal}
                filters={filters}
                users={users}
                teams={teams}
                onApply={(next) => {
                    setFilters(next);
                    setShowFilterModal(false);
                }}
                onReset={() => {
                    setFilters(EMPTY_DEAL_FILTERS);
                    setShowFilterModal(false);
                }}
                onClose={() => setShowFilterModal(false)}
            />
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    safeArea: { backgroundColor: 'transparent' },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },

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
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    headerTitle: { fontSize: 22, fontWeight: "800", color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    headerSubtitle: { fontSize: 12, color: '#94A3B8', fontWeight: "600", marginTop: 2 },
    headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    heroIconBtn: {
        width: 34, height: 34, borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center', justifyContent: 'center', position: 'relative'
    },
    viewModeToggle: {
        flexDirection: 'row', backgroundColor: 'rgba(255, 255, 255, 0.10)',
        borderRadius: 10, padding: 2, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.14)'
    },
    viewToggleBtn: { paddingVertical: 5, paddingHorizontal: 8, borderRadius: 8 },
    viewToggleBtnActive: { backgroundColor: '#FFFFFF' },

    headerCard: {
        marginHorizontal: 20, marginBottom: 16, borderRadius: 24,
        padding: 20, flexDirection: 'row', alignItems: 'center',
        shadowOpacity: 0.2, shadowRadius: 15, shadowOffset: { width: 0, height: 10 }
    },
    summaryLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 1, marginBottom: 4 },
    summaryValue: { color: "#fff", fontSize: 24, fontWeight: "900" },
    summaryDivider: { width: 1, height: 40, backgroundColor: "rgba(255,255,255,0.1)", marginHorizontal: 20 },
    summaryStats: { flex: 1 },
    statItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    statLabel: { fontSize: 9, fontWeight: "900" },
    statValue: { fontSize: 13, fontWeight: "800" },

    commandBar: {
        flexDirection: "row", alignItems: "center",
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.15)',
        paddingLeft: 12, paddingRight: 7, height: 42, borderRadius: 12
    },
    commandInput: { flex: 1, minWidth: 0, marginLeft: 9, fontSize: 14, color: '#FFFFFF', fontWeight: "500" },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110 },

    card: {
        marginBottom: 6, borderRadius: 14, overflow: "hidden", borderWidth: 1,
    },
    cardMain: { width: '100%', paddingHorizontal: 11, paddingVertical: 9 },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    headerLeftWrap: {
        flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingRight: 6,
    },
    dealUnitBox: {
        minWidth: 60, maxWidth: 136, minHeight: 26,
        paddingHorizontal: 8, paddingVertical: 3,
        borderRadius: 8, borderWidth: 1,
        justifyContent: 'center', alignItems: 'center', position: 'relative',
    },
    dealUnitBoxText: { fontSize: 12.5, fontWeight: "800", letterSpacing: -0.2 },
    dealBadgeDot: {
        position: 'absolute', bottom: -3, right: -3, width: 9, height: 9,
        borderRadius: 4.5, borderWidth: 2, borderColor: '#FFFFFF'
    },
    cardIdentityFull: { marginTop: 5 },
    typePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
    typePillText: { fontSize: 9, fontWeight: "800", textTransform: 'uppercase' },
    dealProjectContainer: { marginTop: 0 },
    dealProjectName: { fontSize: 13.5, fontWeight: "800" },
    dealBlockName: { fontSize: 12, fontWeight: "600" },
    dealAmount: { fontSize: 15, fontWeight: "900" },

    stagePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 7, gap: 4 },
    stageDot: { width: 5.5, height: 5.5, borderRadius: 3 },
    stageText: { fontSize: 10, fontWeight: "800", textTransform: 'uppercase' },

    headerRight: { alignItems: 'flex-end', gap: 3 },
    menuTrigger: { padding: 3, marginRight: -4 },

    cardFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 6,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1,
    },
    listMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    listMetaText: { fontSize: 11.5, fontWeight: "600" },
    dateText: { fontSize: 10, fontWeight: "700", opacity: 0.5 },

    pipelineWrapper: { marginBottom: 12 },
    pipelineScroll: { paddingHorizontal: 20, gap: 8 },
    pipelineChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
    pipelineChipActive: { },
    pipelineChipText: { fontSize: 11, fontWeight: '800' },
    pipelineChipTextActive: { },
    horizontalPipelineWrapper: {
        marginTop: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.10)',
        paddingVertical: 8,
    },
    chevronScroll: {
        paddingHorizontal: 10,
        alignItems: 'center',
    },
    arrowTouchable: {
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: -5,
    },
    arrowBody: {
        paddingLeft: 17,
        paddingRight: 8,
        justifyContent: 'center',
        minWidth: 84,
        position: 'relative',
        overflow: 'hidden',
    },
    arrowBackNotch: {
        position: 'absolute',
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        borderStyle: 'solid',
        borderLeftWidth: 10,
        borderLeftColor: '#0B1E3D',
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
    },
    arrowTopLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    arrowLabel: {
        fontSize: 11,
    },
    arrowActiveDot: {
        width: 5,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: '#FFFFFF',
        marginLeft: 2,
    },
    arrowMetric: {
        fontSize: 9.5,
        fontWeight: '600',
        marginTop: 1,
        paddingLeft: 17,
    },
    arrowTip: {
        width: 0,
        height: 0,
        borderStyle: 'solid',
        borderLeftWidth: 10,
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
    },
    compactSubRow: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 8,
        marginTop: 8
    },
    subStageChip: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12
    },
    subStageText: {
        fontSize: 10,
        fontWeight: '800'
    },

    locationGroup: { flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 },
    locationText: { fontSize: 12, fontWeight: "600" },


    rightActions: { flexDirection: 'row', paddingLeft: 10 },
    leftActions: { flexDirection: 'row', paddingRight: 10 },
    swipeAction: { width: 70, justifyContent: 'center', alignItems: 'center', height: '100%' },
    swipeLabel: { color: '#fff', fontSize: 10, fontWeight: '800', marginTop: 4 },

    modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.4)", justifyContent: "flex-end" },
    sheetContainer: { 
        borderTopLeftRadius: 32, 
        borderTopRightRadius: 32, 
        paddingHorizontal: 20, 
        maxHeight: '85%',
        minHeight: 400 
    },
    sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 20 },
    sheetHeader: { marginBottom: 24, alignItems: 'center' },
    sheetTitle: { fontSize: 20, fontWeight: "900" },
    sheetSub: { fontSize: 12, fontWeight: "700", textTransform: 'uppercase', marginTop: 4 },

    actionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: 'center', gap: 12 },
    actionItem: { width: "22%", alignItems: "center", marginBottom: 16 },
    actionIcon: { width: 56, height: 56, borderRadius: 20, justifyContent: "center", alignItems: "center", marginBottom: 8, shadowOpacity: 0.05, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
    actionLabel: { fontSize: 10, fontWeight: "800", textAlign: "center" },

    pickerView: { marginTop: 10, padding: 20, borderRadius: 20 },
    sectionTitle: { fontSize: 12, fontWeight: "900", textTransform: "uppercase", marginBottom: 16 },
    chipList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    actionChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
    actionChipText: { fontSize: 12, fontWeight: "800" },

    tagInputRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16 },
    tagInput: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 14, fontWeight: "600" },
    addTagBtn: { width: 40, height: 40, borderRadius: 12, justifyContent: "center", alignItems: "center" },
    tagChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
    tagChipText: { fontSize: 12, fontWeight: "800" },

    empty: { alignItems: "center", marginTop: 100 },
    emptyText: { marginTop: 16, fontSize: 15, fontWeight: "700" },
    filterBtn: { padding: 8, marginLeft: 8 },
    filterBadge: { position: 'absolute', top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
    filterBadgeText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },
    fab: {
        position: "absolute", bottom: 30, right: 20, width: 54, height: 54,
        borderRadius: 16, backgroundColor: "#0B1E3D", justifyContent: "center",
        alignItems: "center", elevation: 4,
        shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }
    },

    contactPickerSheet: { borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingBottom: 60, width: '100%' },
    sortItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 16, borderWidth: 1, borderColor: 'transparent', gap: 12 },
    contactItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1 },
    contactInfo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    contactAvatar: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    contactName: { fontSize: 15, fontWeight: '800' },
    contactRole: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    dangerZone: {
        marginTop: 24,
        paddingTop: 24,
        borderTopWidth: 1,
        borderTopColor: 'rgba(0,0,0,0.05)',
        alignItems: 'center',
        paddingBottom: 40
    },
    dangerBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        height: 52,
        borderRadius: 14,
        width: '100%'
    },
    dangerBtnText: {
        fontSize: 14,
        fontWeight: "700",
        color: "#EF4444"
    },
});
