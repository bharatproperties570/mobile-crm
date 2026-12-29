import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { LiveBlinkingPill } from "@/components/common/LivePulseDot";
import { GlidingTabIndicator, TabLayoutRect, TactilePressable } from "@/components/common/MotionPrimitives";
import { triggerHaptic } from "@/utils/haptics";

export interface HeroActionItem {
    key: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    onPress: () => void;
}

export interface DetailHeroHeaderProps {
    title: string;
    onBack: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
    name: string;
    nameTag?: string;
    code?: string;
    badgeLabel?: string;
    badgeColor?: string;
    scoreValue?: number;
    scoreColor?: string;
    isLive?: boolean;
    stageLabel?: string;
    stageDotColor?: string;
    onStagePress?: () => void;
    phonesText?: string;
    onPhonePress?: () => void;
    emailsText?: string;
    onEmailPress?: () => void;
    addressText?: string;
    headerMiddleContent?: React.ReactNode;
    actions: HeroActionItem[];
    lastActivityText?: string;
    tabs: string[];
    activeTab: number;
    onTabPress: (index: number) => void;
    tabScrollViewRef?: React.RefObject<ScrollView | null>;
}

export function formatHeroDateTime(raw?: string): string {
    if (!raw) return "No activity recorded yet";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return "No activity recorded yet";
    const datePart = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
    const timePart = d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    });
    return `Last activity: ${datePart}, ${timePart}`;
}

export default function DetailHeroHeader({
    title,
    onBack,
    onEdit,
    onDelete,
    name,
    nameTag,
    code,
    badgeLabel,
    badgeColor = "#DC2626",
    scoreValue,
    scoreColor,
    isLive = false,
    stageLabel,
    stageDotColor = "#94A3B8",
    onStagePress,
    phonesText,
    onPhonePress,
    emailsText,
    onEmailPress,
    addressText,
    headerMiddleContent,
    actions,
    lastActivityText,
    tabs,
    activeTab,
    onTabPress,
    tabScrollViewRef,
}: DetailHeroHeaderProps) {
    const themeCtx = useTheme();
    const { theme, isDarkMode } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const heroBg = accents.heroBg;
    const heroGlow = accents.heroGlow;
    const heroBadgeBg = accents.heroBadgeBg;
    const heroBadgeBorder = accents.heroBadgeBorder;
    const heroBadgeText = accents.heroBadgeText;

    const internalTabScrollRef = useRef<ScrollView>(null);
    const effectiveTabScrollRef = tabScrollViewRef || internalTabScrollRef;
    const tabBarWidthRef = useRef(0);
    const tabLayoutsRef = useRef<Record<number, { x: number; width: number }>>({});
    const [tabLayouts, setTabLayouts] = useState<Record<number, TabLayoutRect>>({});

    useEffect(() => {
        const layout = tabLayoutsRef.current[activeTab];
        const scroller = effectiveTabScrollRef.current as any;
        if (!layout || !scroller || typeof scroller.scrollTo !== "function") return;
        const containerW = tabBarWidthRef.current;
        const targetX = containerW > 0
            ? Math.max(0, layout.x - Math.max(0, (containerW - layout.width) / 2))
            : Math.max(0, layout.x - 24);
        scroller.scrollTo({ x: targetX, animated: true });
    }, [activeTab, effectiveTabScrollRef]);
    const tabSurfaceBg = isDarkMode ? theme.card : "#FFFFFF";
    const activeTabColor = accents.primaryTint;
    const inactiveTabColor = isDarkMode ? theme.textSecondary : "#475569";

    const displayBadgeText = (() => {
        if (badgeLabel && scoreValue !== undefined) return `${badgeLabel} • ${scoreValue}`;
        if (badgeLabel) return badgeLabel;
        if (scoreValue !== undefined) return `${scoreValue}`;
        return "";
    })();

    const pillTextColor = badgeLabel ? badgeColor : scoreColor || accents.primary;

    return (
        <View style={[styles.wrapper, { backgroundColor: heroBg }]}>
            <SafeAreaView style={[styles.navyHero, { backgroundColor: heroBg }]} edges={["top", "left", "right"]}>
                {/* Subtle depth accent layer */}
                <View style={[styles.heroGlow, { backgroundColor: heroGlow }]} pointerEvents="none" />

                {/* Top Navigation Bar */}
                <View style={styles.navRow}>
                    <TouchableOpacity
                        onPress={onBack}
                        style={styles.navLeft}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Go back"
                    >
                        <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
                        <Text style={styles.navTitle}>{title}</Text>
                    </TouchableOpacity>

                    <View style={styles.navRight}>
                        {onEdit && (
                            <TactilePressable
                                onPress={onEdit}
                                style={styles.navIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Edit record"
                                scaleTo={0.92}
                            >
                                <Ionicons name="create-outline" size={19} color="#E2E8F0" />
                            </TactilePressable>
                        )}
                        {onDelete && (
                            <TactilePressable
                                onPress={onDelete}
                                style={styles.navIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Delete record"
                                scaleTo={0.92}
                            >
                                <Ionicons name="trash-outline" size={18} color="#FCA5A5" />
                            </TactilePressable>
                        )}
                    </View>
                </View>

                {/* Name + Unit Type + ID + Hot/Score Pill + Live Pill */}
                <View style={styles.identityRow}>
                    <View style={styles.nameGroup}>
                        <Text style={styles.heroName} numberOfLines={2}>
                            {name}
                        </Text>
                        {!!nameTag && (
                            <View style={[styles.nameTagPill, { backgroundColor: heroBadgeBg, borderColor: heroBadgeBorder }]}>
                                <Text style={[styles.nameTagText, { color: heroBadgeText }]}>{nameTag}</Text>
                            </View>
                        )}
                        {!!code && <Text style={styles.heroCode}>{code}</Text>}
                    </View>

                    {(!!displayBadgeText || isLive) && (
                        <View style={styles.identityRightCol}>
                            {!!displayBadgeText && (
                                <View style={styles.whiteTempBadge}>
                                    <Text style={[styles.whiteTempBadgeText, { color: pillTextColor }]}>
                                        {displayBadgeText}
                                    </Text>
                                </View>
                            )}
                            {isLive && <LiveBlinkingPill testID="hero-live-pill" />}
                        </View>
                    )}
                </View>

                {/* Stage / Relation Pill */}
                {!!stageLabel && (
                    <TouchableOpacity
                        activeOpacity={onStagePress ? 0.7 : 1}
                        disabled={!onStagePress}
                        onPress={onStagePress}
                        style={styles.stagePill}
                    >
                        <View style={[styles.stageDot, { backgroundColor: stageDotColor }]} />
                        <Text style={styles.stagePillText} numberOfLines={1}>
                            {stageLabel}
                        </Text>
                        {onStagePress && (
                            <Ionicons name="chevron-forward" size={12} color="#CBD5E1" style={{ marginLeft: 2 }} />
                        )}
                    </TouchableOpacity>
                )}

                {/* Contact Info Rows */}
                <View style={styles.metaStack}>
                    {!!phonesText && (
                        <TouchableOpacity
                            style={styles.metaRow}
                            onPress={onPhonePress}
                            disabled={!onPhonePress}
                            activeOpacity={0.75}
                        >
                            <Ionicons name="call-outline" size={14} color="#22C55E" />
                            <Text style={styles.metaText} numberOfLines={1}>
                                {phonesText}
                            </Text>
                        </TouchableOpacity>
                    )}

                    {!!emailsText && (
                        <TouchableOpacity
                            style={styles.metaRow}
                            onPress={onEmailPress}
                            disabled={!onEmailPress}
                            activeOpacity={0.75}
                        >
                            <Ionicons name="mail-outline" size={14} color="#38BDF8" />
                            <Text style={styles.metaText} numberOfLines={1}>
                                {emailsText}
                            </Text>
                        </TouchableOpacity>
                    )}

                    {!!addressText && (
                        <View style={styles.metaRow}>
                            <Ionicons name="location-outline" size={14} color="#EF4444" style={{ marginTop: 1 }} />
                            <Text style={styles.metaText} numberOfLines={2}>
                                {addressText}
                            </Text>
                        </View>
                    )}
                </View>

                {/* Optional Header Middle Content (e.g. Journey Intel strip below name & mobile) */}
                {headerMiddleContent}

                {/* Labeled Action Row */}
                <View style={styles.actionRow}>
                    {actions.map((action) => (
                        <TactilePressable
                            key={action.key}
                            style={styles.actionItem}
                            onPress={action.onPress}
                            scaleTo={0.92}
                        >
                            <Ionicons name={action.icon} size={20} color={action.color} />
                            <Text style={[styles.actionLabel, { color: action.color }]} numberOfLines={1}>
                                {action.label}
                            </Text>
                        </TactilePressable>
                    ))}
                </View>

                {/* Last Activity Footer */}
                <View style={styles.lastActivityRow}>
                    <View
                        style={[
                            styles.lastActivityDot,
                            {
                                backgroundColor:
                                    lastActivityText && !lastActivityText.startsWith("No activity")
                                        ? "#10B981"
                                        : "#64748B",
                            },
                        ]}
                    />
                    <Text style={styles.lastActivityText} numberOfLines={1}>
                        {lastActivityText || "No activity recorded yet"}
                    </Text>
                </View>
            </SafeAreaView>

            {/* Underline Tabs Bar */}
            <View
                style={[
                    styles.tabsSurface,
                    { backgroundColor: tabSurfaceBg, borderBottomColor: theme.borderStrong || theme.border },
                ]}
            >
                <ScrollView
                    ref={effectiveTabScrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.tabsScroll}
                    onLayout={(e) => {
                        tabBarWidthRef.current = e.nativeEvent.layout.width;
                    }}
                >
                    {tabs.map((tab, i) => {
                        const isActive = activeTab === i;
                        const hasMeasuredIndicator = Boolean(tabLayouts[activeTab]);
                        return (
                            <TouchableOpacity
                                key={tab}
                                onPress={() => {
                                    triggerHaptic("selection");
                                    onTabPress(i);
                                }}
                                onLayout={(e) => {
                                    const rect = {
                                        x: e.nativeEvent.layout.x,
                                        width: e.nativeEvent.layout.width,
                                    };
                                    tabLayoutsRef.current[i] = rect;
                                    setTabLayouts((prev) => {
                                        const cur = prev[i];
                                        if (cur && cur.x === rect.x && cur.width === rect.width) return prev;
                                        return { ...prev, [i]: rect };
                                    });
                                }}
                                style={[
                                    styles.tabItem,
                                    isActive && !hasMeasuredIndicator && { borderBottomColor: activeTabColor },
                                ]}
                                activeOpacity={0.75}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: isActive }}
                            >
                                <Text
                                    style={[
                                        styles.tabLabel,
                                        { color: isActive ? activeTabColor : inactiveTabColor },
                                        isActive && styles.tabLabelActive,
                                    ]}
                                >
                                    {tab}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                    <GlidingTabIndicator activeLayout={tabLayouts[activeTab]} color={activeTabColor} height={2.5} />
                </ScrollView>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        backgroundColor: "#0B1E3D",
    },
    navyHero: {
        backgroundColor: "#0B1E3D",
        paddingHorizontal: 12,
        paddingTop: 6,
        paddingBottom: 14,
        position: "relative",
        overflow: "hidden",
    },
    heroGlow: {
        position: "absolute",
        top: -40,
        right: -30,
        width: 190,
        height: 190,
        borderRadius: 95,
        backgroundColor: "rgba(59, 130, 246, 0.10)",
    },
    navRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 14,
    },
    navLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 4,
    },
    navTitle: {
        fontSize: 18,
        fontWeight: "700",
        color: "#FFFFFF",
        letterSpacing: -0.2,
    },
    navRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    navIconBtn: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: "rgba(255, 255, 255, 0.08)",
        alignItems: "center",
        justifyContent: "center",
    },
    identityRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 8,
    },
    nameGroup: {
        flex: 1,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "baseline",
        gap: 8,
    },
    heroName: {
        fontSize: 21,
        fontWeight: "800",
        color: "#FFFFFF",
        letterSpacing: -0.3,
    },
    nameTagPill: {
        backgroundColor: "rgba(96, 165, 250, 0.22)",
        borderWidth: 1,
        borderColor: "rgba(147, 197, 253, 0.35)",
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
    },
    nameTagText: {
        fontSize: 11,
        fontWeight: "700",
        color: "#DBEAFE",
    },
    heroCode: {
        fontSize: 13,
        fontWeight: "600",
        color: "#94A3B8",
    },
    identityRightCol: {
        alignItems: "flex-end",
        gap: 5,
    },
    whiteTempBadge: {
        backgroundColor: "#FFFFFF",
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 7,
        alignSelf: "flex-end",
    },
    whiteTempBadgeText: {
        fontSize: 12,
        fontWeight: "800",
    },
    stagePill: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 6,
        backgroundColor: "rgba(255, 255, 255, 0.14)",
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
        marginBottom: 12,
    },
    stageDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    stagePillText: {
        fontSize: 11.5,
        fontWeight: "600",
        color: "#E2E8F0",
    },
    metaStack: {
        gap: 6,
        marginBottom: 14,
    },
    metaRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 9,
    },
    metaText: {
        flex: 1,
        fontSize: 13,
        fontWeight: "500",
        color: "#E2E8F0",
        lineHeight: 18,
    },
    actionRow: {
        flexDirection: "row",
        justifyContent: "space-around",
        alignItems: "center",
        paddingVertical: 6,
        marginBottom: 8,
    },
    actionItem: {
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        minWidth: 52,
        paddingVertical: 4,
    },
    actionLabel: {
        fontSize: 11,
        fontWeight: "600",
    },
    lastActivityRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        marginTop: 2,
    },
    lastActivityDot: {
        width: 7,
        height: 7,
        borderRadius: 3.5,
    },
    lastActivityText: {
        fontSize: 12,
        fontWeight: "500",
        color: "#CBD5E1",
    },
    tabsSurface: {
        borderBottomWidth: 1,
    },
    tabsScroll: {
        paddingHorizontal: 14,
        gap: 20,
        position: "relative",
    },
    tabItem: {
        paddingVertical: 13,
        borderBottomWidth: 2.5,
        borderBottomColor: "transparent",
    },
    tabLabel: {
        fontSize: 13.5,
        fontWeight: "600",
    },
    tabLabelActive: {
        fontWeight: "700",
    },
});
