import React, { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";

export interface JourneyMilestoneDef {
    id: string;
    label: string;
    subStages: string[];
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
}

export interface ComputedJourneyStage {
    id: string;
    label: string;
    shortLabel: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    isCurrent: boolean;
    isCompleted: boolean;
    days: number;
    activities: any[];
}

export interface SelectedStageIntelPayload {
    id: string;
    label: string;
    color: string;
    activities: any[];
    days: number;
}

export function buildJourneyStages(
    milestones: JourneyMilestoneDef[],
    resolvedStage: string,
    activities: any[],
    stageHistory: any[]
): ComputedJourneyStage[] {
    const currentStageLabel = String(resolvedStage || "").toLowerCase();
    const safeActivities = Array.isArray(activities) ? activities : [];
    const safeHistory = Array.isArray(stageHistory) ? stageHistory : [];

    const currentIdx = milestones.findIndex((ms) =>
        ms.subStages.some(
            (ss) => ss.toLowerCase() === currentStageLabel || currentStageLabel.includes(ss.toLowerCase())
        )
    );

    return milestones.map((ms, idx) => {
        const isCurrent = idx === currentIdx;
        const histItem = safeHistory.find((h) =>
            ms.subStages.some((ss) => ss.toLowerCase() === String(h?.stage || "").toLowerCase())
        );
        const isCompleted = !isCurrent && (Boolean(histItem?.exitedAt) || (currentIdx > idx && idx >= 0));

        let dynamicColor = ms.color;
        let displayLabel = ms.label;
        if (ms.id === "closed" && isCurrent) {
            if (currentStageLabel.includes("won")) dynamicColor = "#10B981";
            else if (currentStageLabel.includes("lost") || currentStageLabel.includes("stalled"))
                dynamicColor = "#EF4444";
            else if (currentStageLabel.includes("unqualified")) dynamicColor = "#64748B";
            displayLabel = `Closed (${resolvedStage})`;
        }

        const stageActivities = histItem
            ? safeActivities.filter((a) => {
                  const t = new Date(a?.timestamp || a?.createdAt);
                  return (
                      new Date(histItem.enteredAt) <= t &&
                      (!histItem.exitedAt || t <= new Date(histItem.exitedAt))
                  );
              })
            : [];

        const days = histItem
            ? Math.ceil(
                  Math.abs(
                      (histItem.exitedAt ? new Date(histItem.exitedAt).getTime() : Date.now()) -
                          new Date(histItem.enteredAt).getTime()
                  ) /
                      (1000 * 60 * 60 * 24)
              )
            : 0;

        return {
            id: ms.id,
            label: displayLabel,
            shortLabel: ms.label,
            icon: ms.icon,
            color: dynamicColor,
            isCurrent,
            isCompleted,
            days,
            activities: stageActivities,
        };
    });
}

interface JourneyIntelProps {
    milestones: JourneyMilestoneDef[];
    resolvedStage: string;
    activities: any[];
    stageHistory: any[];
    variant: "hero" | "card";
    onSelectStage: (stage: SelectedStageIntelPayload) => void;
}

export default function JourneyIntel({
    milestones,
    resolvedStage,
    activities,
    stageHistory,
    variant,
    onSelectStage,
}: JourneyIntelProps) {
    const { theme, isDarkMode } = useTheme();

    const stages = useMemo(
        () => buildJourneyStages(milestones, resolvedStage, activities, stageHistory),
        [milestones, resolvedStage, activities, stageHistory]
    );

    const activeStage = stages.find((s) => s.isCurrent);

    if (variant === "hero") {
        return (
            <View style={styles.heroBox}>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.heroScroll}
                >
                    {stages.map((st, idx) => {
                        const arrowBg = st.isCurrent
                            ? st.color
                            : st.isCompleted
                            ? "rgba(16, 185, 129, 0.28)"
                            : "rgba(255, 255, 255, 0.13)";
                        const iconColor = st.isCurrent
                            ? "#FFFFFF"
                            : st.isCompleted
                            ? "#6EE7B7"
                            : "#94A3B8";
                        const labelColor = st.isCurrent
                            ? "#FFFFFF"
                            : st.isCompleted
                            ? "#ECFDF5"
                            : "#CBD5E1";
                        const metricColor = st.isCurrent
                            ? "rgba(255, 255, 255, 0.94)"
                            : st.isCompleted
                            ? "#A7F3D0"
                            : "#94A3B8";
                        // Even-integer ascending step heights keep back notch and front tip pixel-exact
                        const stepHeight = 42 + Math.min(idx, 4) * 2;
                        const halfHeight = stepHeight / 2;

                        return (
                            <TouchableOpacity
                                key={st.id}
                                activeOpacity={0.8}
                                accessibilityRole="button"
                                accessibilityState={{ selected: st.isCurrent }}
                                onPress={() =>
                                    onSelectStage({
                                        id: st.id,
                                        label: st.label,
                                        color: st.color,
                                        activities: st.activities,
                                        days: st.days,
                                    })
                                }
                                style={[
                                    styles.arrowTouchable,
                                    st.isCurrent && {
                                        shadowColor: st.color,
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
                                    {/* Carved Back Tail Notch (chevron entry on left edge) */}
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
                                        <Ionicons
                                            name={st.isCompleted ? "checkmark-circle" : st.icon}
                                            size={12}
                                            color={iconColor}
                                        />
                                        <Text
                                            style={[
                                                styles.arrowLabel,
                                                {
                                                    color: labelColor,
                                                    fontWeight: st.isCurrent ? "800" : "700",
                                                },
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {st.shortLabel}
                                        </Text>
                                        {st.isCurrent && <View style={styles.activeWhiteDot} />}
                                    </View>
                                    <Text style={[styles.arrowMetric, { color: metricColor }]} numberOfLines={1}>
                                        {st.days}d · {st.activities.length} acts
                                    </Text>
                                </View>

                                {/* Pointed Front Arrowhead */}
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
                    })}
                </ScrollView>
            </View>
        );
    }

    return (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {/* Header matching latest Lead/Contact Detail theme */}
            <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleGroup}>
                    <View style={styles.cardIconWrap}>
                        <Ionicons name="compass-outline" size={16} color="#2563EB" />
                    </View>
                    <Text style={[styles.cardTitle, { color: theme.text }]}>Journey Intel</Text>
                </View>

                {!!activeStage && (
                    <View style={[styles.activeStagePill, { backgroundColor: "#0B1E3D" }]}>
                        <View style={[styles.heroMiniDot, { backgroundColor: activeStage.color }]} />
                        <Text style={styles.activeStagePillText} numberOfLines={1}>
                            {activeStage.label}
                        </Text>
                    </View>
                )}
            </View>

            {/* Stepper Progress Track */}
            <View style={styles.progressTrack}>
                {stages.map((st, idx) => {
                    const isLast = idx === stages.length - 1;
                    const nodeColor = st.isCurrent ? st.color : st.isCompleted ? "#10B981" : "#94A3B8";
                    return (
                        <React.Fragment key={`track-${st.id}`}>
                            <View
                                style={[
                                    styles.trackNode,
                                    {
                                        backgroundColor:
                                            st.isCurrent || st.isCompleted
                                                ? nodeColor
                                                : isDarkMode
                                                ? "rgba(255,255,255,0.12)"
                                                : "#E2E8F0",
                                        borderColor: st.isCurrent ? st.color + "45" : "transparent",
                                        borderWidth: st.isCurrent ? 3 : 0,
                                    },
                                ]}
                            />
                            {!isLast && (
                                <View
                                    style={[
                                        styles.trackBar,
                                        {
                                            backgroundColor: st.isCompleted
                                                ? "#10B981"
                                                : isDarkMode
                                                ? "rgba(255,255,255,0.10)"
                                                : "#E2E8F0",
                                        },
                                    ]}
                                />
                            )}
                        </React.Fragment>
                    );
                })}
            </View>

            {/* Horizontal Interactive Stage Tiles */}
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.cardScroll}
            >
                {stages.map((st) => {
                    const accent = st.isCurrent ? st.color : st.isCompleted ? "#10B981" : "#64748B";
                    return (
                        <TouchableOpacity
                            key={st.id}
                            activeOpacity={0.75}
                            onPress={() =>
                                onSelectStage({
                                    id: st.id,
                                    label: st.label,
                                    color: st.color,
                                    activities: st.activities,
                                    days: st.days,
                                })
                            }
                            style={[
                                styles.stageTile,
                                {
                                    backgroundColor: st.isCurrent
                                        ? isDarkMode
                                            ? "#0B1E3D"
                                            : "#EFF6FF"
                                        : isDarkMode
                                        ? "rgba(255,255,255,0.03)"
                                        : "#F8FAFC",
                                    borderColor: st.isCurrent ? accent : theme.border,
                                    borderWidth: st.isCurrent ? 1.5 : 1,
                                },
                            ]}
                        >
                            <View style={styles.tileTopRow}>
                                <View style={[styles.tileIconBadge, { backgroundColor: accent + "18" }]}>
                                    <Ionicons
                                        name={st.isCompleted ? "checkmark-circle" : st.icon}
                                        size={14}
                                        color={accent}
                                    />
                                </View>
                                {st.isCurrent ? (
                                    <View style={[styles.currentChip, { backgroundColor: accent }]}>
                                        <Text style={styles.currentChipText}>Active</Text>
                                    </View>
                                ) : st.isCompleted ? (
                                    <Text style={styles.doneLabel}>Done</Text>
                                ) : null}
                            </View>

                            <Text
                                style={[
                                    styles.tileLabel,
                                    { color: st.isCurrent ? (isDarkMode ? "#FFFFFF" : "#0B1E3D") : theme.text },
                                ]}
                                numberOfLines={2}
                            >
                                {st.label}
                            </Text>

                            <View style={styles.tileMetricsRow}>
                                <View
                                    style={[
                                        styles.metricChip,
                                        {
                                            backgroundColor: isDarkMode
                                                ? "rgba(255,255,255,0.07)"
                                                : "#FFFFFF",
                                        },
                                    ]}
                                >
                                    <Ionicons name="time-outline" size={11} color="#3B82F6" />
                                    <Text style={[styles.metricText, { color: theme.textSecondary }]}>
                                        {st.days}d
                                    </Text>
                                </View>
                                <View
                                    style={[
                                        styles.metricChip,
                                        {
                                            backgroundColor: isDarkMode
                                                ? "rgba(255,255,255,0.07)"
                                                : "#FFFFFF",
                                        },
                                    ]}
                                >
                                    <Ionicons name="flash-outline" size={11} color="#8B5CF6" />
                                    <Text style={[styles.metricText, { color: theme.textSecondary }]}>
                                        {st.activities.length} acts
                                    </Text>
                                </View>
                            </View>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    /* Hero Header Variant (increasing arrow pipeline inside deep navy #0B1E3D) */
    heroBox: {
        marginBottom: 10,
    },
    heroMiniDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    heroScroll: {
        alignItems: "center",
        gap: 6,
        paddingVertical: 2,
    },
    arrowTouchable: {
        flexDirection: "row",
        alignItems: "center",
    },
    arrowBody: {
        paddingLeft: 18,
        paddingRight: 8,
        justifyContent: "center",
        minWidth: 96,
        position: "relative",
        overflow: "hidden",
    },
    arrowBackNotch: {
        position: "absolute",
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        borderStyle: "solid",
        borderLeftWidth: 10,
        borderLeftColor: "#0B1E3D",
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
    },
    arrowTopLine: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
    },
    arrowLabel: {
        fontSize: 11,
    },
    activeWhiteDot: {
        width: 5,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: "#FFFFFF",
        marginLeft: 2,
    },
    arrowMetric: {
        fontSize: 9.5,
        fontWeight: "600",
        marginTop: 1,
        paddingLeft: 17,
    },
    arrowTip: {
        width: 0,
        height: 0,
        borderStyle: "solid",
        borderLeftWidth: 10,
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
    },

    /* Details Section Card Variant */
    card: {
        borderRadius: 18,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
    },
    cardHeaderRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 12,
        gap: 8,
    },
    cardTitleGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    cardIconWrap: {
        width: 28,
        height: 28,
        borderRadius: 8,
        backgroundColor: "#2563EB15",
        alignItems: "center",
        justifyContent: "center",
    },
    cardTitle: {
        fontSize: 15,
        fontWeight: "800",
    },
    activeStagePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 10,
        maxWidth: "52%",
    },
    activeStagePillText: {
        color: "#FFFFFF",
        fontSize: 11,
        fontWeight: "700",
    },
    progressTrack: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 4,
        marginBottom: 14,
    },
    trackNode: {
        width: 11,
        height: 11,
        borderRadius: 6,
    },
    trackBar: {
        flex: 1,
        height: 2,
        marginHorizontal: 4,
        borderRadius: 1,
    },
    cardScroll: {
        gap: 10,
    },
    stageTile: {
        width: 138,
        padding: 11,
        borderRadius: 14,
        justifyContent: "space-between",
        gap: 8,
    },
    tileTopRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    tileIconBadge: {
        width: 26,
        height: 26,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    currentChip: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
    },
    currentChipText: {
        color: "#FFFFFF",
        fontSize: 9.5,
        fontWeight: "800",
        textTransform: "uppercase",
    },
    doneLabel: {
        fontSize: 10,
        fontWeight: "700",
        color: "#10B981",
    },
    tileLabel: {
        fontSize: 12.5,
        fontWeight: "800",
        lineHeight: 16,
    },
    tileMetricsRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    metricChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 6,
    },
    metricText: {
        fontSize: 10,
        fontWeight: "700",
    },
});
