import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
    AIIntelligenceStats,
    DashboardStats,
    MarketPulseData,
    RentalOperationsDashboardPayload,
    TeamLeaderboardEntry,
} from "@/services/dashboard.service";

interface PaletteProps {
    isDark: boolean;
    cardBg: string;
    cardBorder: string;
    subBoxBg: string;
    primaryText: string;
    secondaryText: string;
    mutedText: string;
    accentBlue: string;
}

/**
 * Collapsible SaaS chapter header that groups related dashboard cards under
 * a clean visual hierarchy with optional count/status badge.
 */
export function DashboardChapter({
    eyebrow,
    title,
    subtitle,
    icon,
    badgeText,
    palette,
    defaultExpanded = true,
    children,
}: {
    eyebrow: string;
    title: string;
    subtitle?: string;
    icon: string;
    badgeText?: string;
    palette: PaletteProps;
    defaultExpanded?: boolean;
    children: React.ReactNode;
}) {
    const [expanded, setExpanded] = useState(defaultExpanded);
    const { cardBg, cardBorder, primaryText, mutedText, accentBlue, isDark } = palette;

    return (
        <View style={styles.chapterWrap}>
            <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setExpanded((prev) => !prev)}
                style={styles.chapterHeader}
                accessibilityRole="button"
                accessibilityLabel={`${expanded ? "Collapse" : "Expand"} ${title}`}
            >
                <View style={styles.chapterLeft}>
                    <View
                        style={[
                            styles.chapterIconBadge,
                            {
                                backgroundColor: isDark ? "rgba(59,130,246,0.16)" : "#EFF6FF",
                                borderColor: isDark ? "rgba(96,165,250,0.28)" : "#DBEAFE",
                            },
                        ]}
                    >
                        <Ionicons name={icon as any} size={15} color={accentBlue} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.chapterEyebrow, { color: mutedText }]}>{eyebrow}</Text>
                        <Text style={[styles.chapterTitle, { color: primaryText }]} numberOfLines={1}>
                            {title}
                        </Text>
                        {subtitle ? (
                            <Text style={[styles.chapterSub, { color: mutedText }]} numberOfLines={1}>
                                {subtitle}
                            </Text>
                        ) : null}
                    </View>
                </View>

                <View style={styles.chapterRight}>
                    {badgeText ? (
                        <View
                            style={[
                                styles.chapterBadge,
                                { backgroundColor: cardBg, borderColor: cardBorder },
                            ]}
                        >
                            <Text style={[styles.chapterBadgeText, { color: primaryText }]}>
                                {badgeText}
                            </Text>
                        </View>
                    ) : null}
                    <View
                        style={[
                            styles.chapterToggleBtn,
                            { backgroundColor: cardBg, borderColor: cardBorder },
                        ]}
                    >
                        <Ionicons
                            name={expanded ? "chevron-up" : "chevron-down"}
                            size={14}
                            color={mutedText}
                        />
                    </View>
                </View>
            </TouchableOpacity>

            {expanded ? <View style={styles.chapterBody}>{children}</View> : null}
        </View>
    );
}

function fmtCompactMoney(raw: any): string {
    const v = Number(raw || 0);
    if (!Number.isFinite(v) || v <= 0) return "₹0";
    if (v >= 10000000) return `₹${(v / 10000000).toFixed(2).replace(/\.00$/, "")}Cr`;
    if (v >= 100000) return `₹${(v / 100000).toFixed(1).replace(/\.0$/, "")}L`;
    if (v >= 1000) return `₹${Math.round(v / 1000)}K`;
    return `₹${Math.round(v)}`;
}

const AREA_UNIT_SUFFIX: Record<string, string> = {
    PER_SQ_FT: "/Sq.Ft.",
    PER_SQ_YD: "/Sq.Yd.",
    PER_KANAL: "/Kanal",
    PER_ACRE: "/Acre",
    PER_MARLA: "/Marla",
};

function resolveProjectText(project: any): string {
    if (!project) return "Property Deal";
    if (typeof project === "string") return project;
    return project.name || project.projectName || project.title || "Property Deal";
}

/**
 * Real SLA Compliance card: surfaces live NFA untouched leads and overdue tasks
 * with direct navigation instead of Web CRM's synthetic subtraction mock.
 */
export function SLAComplianceCard({
    nfaCount,
    overdueCount,
    palette,
    onPressUntouched,
    onPressOverdue,
}: {
    nfaCount: number;
    overdueCount: number;
    palette: PaletteProps;
    onPressUntouched: () => void;
    onPressOverdue: () => void;
}) {
    const { isDark, cardBg, primaryText, mutedText } = palette;
    if (nfaCount <= 0 && overdueCount <= 0) return null;

    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: cardBg,
                    borderColor: isDark ? "rgba(239,68,68,0.35)" : "#FECACA",
                    borderLeftWidth: 4,
                    borderLeftColor: "#EF4444",
                },
            ]}
        >
            <View style={styles.headerRow}>
                <View>
                    <Text style={[styles.sectionTitle, { color: primaryText }]}>SLA Compliance</Text>
                    <Text style={[styles.sectionSub, { color: "#EF4444" }]}>
                        LIVE LEADS & TASKS AT RISK
                    </Text>
                </View>
                <View style={styles.alertBadge}>
                    <Ionicons name="warning" size={14} color="#FFFFFF" />
                </View>
            </View>

            <View style={styles.twoColGrid}>
                <TouchableOpacity
                    style={[
                        styles.metricTile,
                        {
                            backgroundColor: isDark ? "rgba(239,68,68,0.12)" : "#FEF2F2",
                            borderColor: isDark ? "rgba(239,68,68,0.3)" : "#FECACA",
                        },
                    ]}
                    onPress={onPressUntouched}
                    accessibilityRole="button"
                    accessibilityLabel="Inspect untouched leads"
                >
                    <Text style={[styles.metricTileVal, { color: "#EF4444" }]}>{nfaCount}</Text>
                    <Text style={[styles.metricTileLabel, { color: primaryText }]}>Untouched Leads</Text>
                    <Text style={[styles.metricTileHint, { color: mutedText }]}>Tap to review NFA</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[
                        styles.metricTile,
                        {
                            backgroundColor: isDark ? "rgba(245,158,11,0.12)" : "#FFFBEB",
                            borderColor: isDark ? "rgba(245,158,11,0.3)" : "#FDE68A",
                        },
                    ]}
                    onPress={onPressOverdue}
                    accessibilityRole="button"
                    accessibilityLabel="Inspect overdue tasks"
                >
                    <Text style={[styles.metricTileVal, { color: "#D97706" }]}>{overdueCount}</Text>
                    <Text style={[styles.metricTileLabel, { color: primaryText }]}>Overdue Tasks</Text>
                    <Text style={[styles.metricTileHint, { color: mutedText }]}>Tap to clear backlog</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}

/**
 * Standalone 6-Month Lead Intake bar chart so Lead Pipeline and intake trends
 * stay unified inside one cohesive section.
 */
export function LeadIntakeTrendBlock({
    leadTrend,
    palette,
}: {
    leadTrend?: DashboardStats["leadTrend"];
    palette: PaletteProps;
}) {
    const trendCounts = Array.isArray(leadTrend?.series?.[0]?.data) ? leadTrend.series[0].data : [];
    const trendLabels = Array.isArray(leadTrend?.categories) ? leadTrend.categories : [];
    if (trendCounts.length === 0) return null;

    const { cardBorder, subBoxBg, primaryText, mutedText, accentBlue } = palette;
    const maxTrend = Math.max(1, ...trendCounts.map((n) => Number(n) || 0));

    return (
        <View style={[styles.trendWrap, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
            <Text style={[styles.miniBlockTitle, { color: mutedText }]}>6-MONTH LEAD INTAKE</Text>
            <View style={styles.barsRow}>
                {trendCounts.slice(-6).map((val, idx) => {
                    const label = trendLabels.slice(-6)[idx] || "";
                    const pct = Math.max(12, Math.round(((Number(val) || 0) / maxTrend) * 100));
                    return (
                        <View key={`${label}-${idx}`} style={styles.barCol}>
                            <Text style={[styles.barTopVal, { color: primaryText }]}>{val}</Text>
                            <View style={styles.barTrack}>
                                <View
                                    style={[
                                        styles.barFill,
                                        { height: `${pct}%`, backgroundColor: accentBlue },
                                    ]}
                                />
                            </View>
                            <Text style={[styles.barBottomLab, { color: mutedText }]} numberOfLines={1}>
                                {label.split(" ")[0]}
                            </Text>
                        </View>
                    );
                })}
            </View>
        </View>
    );
}

/**
 * Surfaces Web CRM Acquisition & Revenue Telemetry already delivered by /dashboard/stats:
 * Pipeline Value, Pending Commission, Avg Response Time, Lead Velocity, 6m Lead Trend & Recent Deals.
 */
export function AcquisitionRevenuePanel({
    dashboardData,
    palette,
    onOpenDeals,
    showLeadIntake = true,
    dealPipelineNode,
    marketPulse,
}: {
    dashboardData: DashboardStats | null;
    palette: PaletteProps;
    onOpenDeals: () => void;
    showLeadIntake?: boolean;
    dealPipelineNode?: React.ReactNode;
    marketPulse?: {
        pulse: MarketPulseData | null;
        priceTrendDeals?: any[];
    };
}) {
    const perf = dashboardData?.performance;
    const leadTrend = dashboardData?.leadTrend;
    const recentDeals = Array.isArray(dashboardData?.recentDeals) ? dashboardData.recentDeals : [];

    const hasPulseData =
        Boolean(marketPulse?.pulse) &&
        ((marketPulse?.pulse?.hotMarkets?.length || 0) > 0 ||
            (marketPulse?.pulse?.stableMarkets?.length || 0) > 0 ||
            (marketPulse?.pulse?.downMarkets?.length || 0) > 0);
    const hasPriceTrend = (marketPulse?.priceTrendDeals?.length || 0) > 0;

    const hasAnyTelemetry =
        Boolean(dealPipelineNode) ||
        Boolean(perf?.pipelineValue) ||
        Boolean(perf?.pendingCommission) ||
        Boolean(perf?.avgResponseTime && perf.avgResponseTime !== "N/A") ||
        (showLeadIntake && (leadTrend?.categories?.length || 0) > 0) ||
        hasPulseData ||
        hasPriceTrend ||
        recentDeals.length > 0;

    if (!hasAnyTelemetry) return null;

    const { cardBg, cardBorder, subBoxBg, primaryText, mutedText, accentBlue, isDark } = palette;

    return (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.headerRow}>
                <View>
                    <Text style={[styles.sectionTitle, { color: primaryText }]}>
                        Acquisition & Revenue Telemetry
                    </Text>
                    <Text style={[styles.sectionSub, { color: mutedText }]}>
                        LIVE PIPELINE, VELOCITY & COMMISSION
                    </Text>
                </View>
                <TouchableOpacity onPress={onOpenDeals}>
                    <Text style={[styles.linkAction, { color: accentBlue }]}>Deals</Text>
                </TouchableOpacity>
            </View>

            {dealPipelineNode ? (
                <View style={[styles.embeddedTopBlock, { borderBottomColor: cardBorder }]}>
                    {dealPipelineNode}
                </View>
            ) : null}

            <View style={styles.twoColGrid}>
                <View style={[styles.statBox, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                    <Text style={[styles.statLabel, { color: mutedText }]}>PIPELINE VALUE</Text>
                    <Text style={[styles.statVal, { color: primaryText }]}>
                        {fmtCompactMoney(perf?.pipelineValue)}
                    </Text>
                </View>
                <View style={[styles.statBox, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                    <Text style={[styles.statLabel, { color: mutedText }]}>PENDING COMM.</Text>
                    <Text style={[styles.statVal, { color: isDark ? "#34D399" : "#059669" }]}>
                        {fmtCompactMoney(perf?.pendingCommission)}
                    </Text>
                </View>
                <View style={[styles.statBox, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                    <Text style={[styles.statLabel, { color: mutedText }]}>AVG RESPONSE</Text>
                    <Text style={[styles.statVal, { color: accentBlue }]}>
                        {perf?.avgResponseTime || "N/A"}
                    </Text>
                </View>
                <View style={[styles.statBox, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                    <Text style={[styles.statLabel, { color: mutedText }]}>LEAD VELOCITY</Text>
                    <Text style={[styles.statVal, { color: "#8B5CF6" }]}>
                        {perf?.leadVelocity || "Stable"}
                    </Text>
                </View>
            </View>

            {showLeadIntake ? <LeadIntakeTrendBlock leadTrend={leadTrend} palette={palette} /> : null}

            {marketPulse && (hasPulseData || hasPriceTrend) ? (
                <View style={[styles.embeddedSectionDivider, { borderTopColor: cardBorder }]}>
                    <MarketPulseContent
                        pulse={marketPulse.pulse}
                        priceTrendDeals={marketPulse.priceTrendDeals}
                        palette={palette}
                    />
                </View>
            ) : null}

            {recentDeals.length > 0 && (
                <View style={[styles.embeddedSectionDivider, { borderTopColor: cardBorder }]}>
                    <Text style={[styles.miniBlockTitle, { color: mutedText }]}>RECENT PIPELINE FLOW</Text>
                    {recentDeals.slice(0, 4).map((d, idx) => (
                        <View
                            key={`${d.unitNo || "deal"}-${idx}`}
                            style={[styles.dealRow, { borderBottomColor: cardBorder }]}
                        >
                            <View style={{ flex: 1, paddingRight: 8 }}>
                                <Text style={[styles.dealTitle, { color: primaryText }]} numberOfLines={1}>
                                    {resolveProjectText(d.project)}
                                </Text>
                                <Text style={[styles.dealMeta, { color: mutedText }]}>
                                    {d.unitNo || "Unit"} • {d.stage || "Open"}
                                </Text>
                            </View>
                            <Text style={[styles.dealVal, { color: isDark ? "#34D399" : "#059669" }]}>
                                {fmtCompactMoney(d.value)}
                            </Text>
                        </View>
                    ))}
                </View>
            )}
        </View>
    );
}

/**
 * Live AI Intelligence & Portfolio ROI Card (/api/dashboard/ai-intelligence).
 */
export function AIIntelligenceROICard({
    stats,
    palette,
}: {
    stats: AIIntelligenceStats | null;
    palette: PaletteProps;
}) {
    if (!stats) return null;
    const { isDark, cardBorder } = palette;
    const signals = Array.isArray(stats.roiSignals) ? stats.roiSignals : [];

    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: isDark ? "#0F172A" : "#0B1E3D",
                    borderColor: isDark ? cardBorder : "#1E3A8A",
                },
            ]}
        >
            <View style={styles.headerRow}>
                <View>
                    <Text style={[styles.sectionTitle, { color: "#FFFFFF" }]}>
                        AI Intelligence & Portfolio ROI
                    </Text>
                    <Text style={[styles.sectionSub, { color: "#93C5FD" }]}>
                        LIVE PROFILING & PORTFOLIO VIEWS
                    </Text>
                </View>
                <View style={styles.aiPill}>
                    <Ionicons name="sparkles" size={11} color="#C4B5FD" />
                    <Text style={styles.aiPillText}>ACTIVE HUB</Text>
                </View>
            </View>

            <View style={styles.threeColRow}>
                {(signals.length > 0
                    ? signals.slice(0, 3)
                    : [
                          {
                              label: "Enriched Leads",
                              value: stats.aiAdoption?.count ?? 0,
                              detail: "AI profiled",
                          },
                          {
                              label: "Portfolios",
                              value: stats.portfolios?.total ?? 0,
                              detail: `${stats.portfolios?.engagementRate ?? 0}% eng.`,
                          },
                          {
                              label: "Auto Matches",
                              value: stats.discovery?.newMatchesMTD ?? 0,
                              detail: "This month",
                          },
                      ]
                ).map((sig, idx) => (
                    <View key={idx} style={styles.darkMetricCell}>
                        <Text style={styles.darkMetricLabel} numberOfLines={1}>
                            {sig.label}
                        </Text>
                        <Text style={styles.darkMetricVal}>{String(sig.value)}</Text>
                        <Text style={styles.darkMetricHint} numberOfLines={1}>
                            {sig.detail}
                        </Text>
                    </View>
                ))}
            </View>
        </View>
    );
}

function MarketPulseContent({
    pulse,
    priceTrendDeals,
    palette,
}: {
    pulse: MarketPulseData | null;
    priceTrendDeals?: any[];
    palette: PaletteProps;
}) {
    const [activeTab, setActiveTab] = useState<"hot" | "stable" | "down">("hot");
    const { cardBorder, subBoxBg, primaryText, mutedText, accentBlue, isDark } = palette;

    const sectorSummary = useMemo(() => {
        const list = Array.isArray(priceTrendDeals) ? priceTrendDeals : [];
        if (list.length === 0) return [];
        const groups = new Map<string, { count: number; totalPrice: number }>();
        list.forEach((d) => {
            const loc = String(d.locationName || d.location || "Kurukshetra").trim();
            const price = Number(d.closedPrice || d.price || 0);
            if (!Number.isFinite(price) || price <= 0) return;
            const prev = groups.get(loc) || { count: 0, totalPrice: 0 };
            groups.set(loc, { count: prev.count + 1, totalPrice: prev.totalPrice + price });
        });
        return Array.from(groups.entries())
            .map(([location, g]) => ({
                location,
                count: g.count,
                avgPrice: Math.round(g.totalPrice / g.count),
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 4);
    }, [priceTrendDeals]);

    const hasPulse =
        Boolean(pulse) &&
        ((pulse?.hotMarkets?.length || 0) > 0 ||
            (pulse?.stableMarkets?.length || 0) > 0 ||
            (pulse?.downMarkets?.length || 0) > 0);

    if (!hasPulse && sectorSummary.length === 0) return null;

    const tabData =
        activeTab === "hot"
            ? pulse?.hotMarkets || []
            : activeTab === "stable"
              ? pulse?.stableMarkets || []
              : pulse?.downMarkets || [];

    return (
        <View>
            <View style={styles.headerRow}>
                <View>
                    <Text style={[styles.sectionTitle, { color: primaryText }]}>Market Pulse & Price Index</Text>
                    <Text style={[styles.sectionSub, { color: mutedText }]}>
                        LIVE MICRO-MARKET TRENDS BY LOCATION
                    </Text>
                </View>
            </View>

            {hasPulse && (
                <>
                    <View style={[styles.segmentBar, { backgroundColor: subBoxBg, borderColor: cardBorder }]}>
                        {(
                            [
                                { key: "hot", label: "Hot", color: "#16A34A" },
                                { key: "stable", label: "Stable", color: "#D97706" },
                                { key: "down", label: "Declining", color: "#DC2626" },
                            ] as const
                        ).map((t) => {
                            const active = activeTab === t.key;
                            return (
                                <TouchableOpacity
                                    key={t.key}
                                    onPress={() => setActiveTab(t.key)}
                                    style={[
                                        styles.segmentBtn,
                                        active && { backgroundColor: t.color },
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Market Pulse ${t.label}`}
                                >
                                    <Text
                                        style={[
                                            styles.segmentText,
                                            { color: active ? "#FFFFFF" : mutedText },
                                        ]}
                                    >
                                        {t.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {tabData.length === 0 ? (
                        <Text style={[styles.emptyHint, { color: mutedText }]}>
                            No {activeTab} benchmarks met minimum closed-deal threshold yet.
                        </Text>
                    ) : (
                        tabData.slice(0, 4).map((m, idx) => {
                            const pct = m.trendPct;
                            const pctColor =
                                activeTab === "hot"
                                    ? "#16A34A"
                                    : activeTab === "down"
                                      ? "#DC2626"
                                      : "#D97706";
                            return (
                                <View
                                    key={`${m.location}-${idx}`}
                                    style={[styles.dealRow, { borderBottomColor: cardBorder }]}
                                >
                                    <View style={{ flex: 1, paddingRight: 8 }}>
                                        <Text style={[styles.dealTitle, { color: primaryText }]} numberOfLines={1}>
                                            {m.location}
                                        </Text>
                                        <Text style={[styles.dealMeta, { color: mutedText }]}>
                                            {m.subCategory || "Mixed"} • {m.dealCount || 0} closed deals
                                        </Text>
                                    </View>
                                    <View style={{ alignItems: "flex-end" }}>
                                        {!!m.avgClosedRPU && (
                                            <Text style={[styles.dealTitle, { color: primaryText }]}>
                                                {fmtCompactMoney(m.avgClosedRPU)}
                                                {AREA_UNIT_SUFFIX[m.areaUnit || ""] || ""}
                                            </Text>
                                        )}
                                        {pct !== null && pct !== undefined && (
                                            <Text style={{ fontSize: 11, fontWeight: "800", color: pctColor }}>
                                                {pct >= 0 ? "+" : ""}
                                                {Number(pct).toFixed(1)}%
                                            </Text>
                                        )}
                                    </View>
                                </View>
                            );
                        })
                    )}
                </>
            )}

            {sectorSummary.length > 0 && (
                <View style={{ marginTop: hasPulse ? 12 : 4 }}>
                    <Text style={[styles.miniBlockTitle, { color: mutedText }]}>
                        ACTIVE DEAL PRICE INDEX BY SECTOR
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {sectorSummary.map((sec) => (
                            <View
                                key={sec.location}
                                style={[
                                    styles.sectorChipCard,
                                    {
                                        backgroundColor: subBoxBg,
                                        borderColor: cardBorder,
                                    },
                                ]}
                            >
                                <Text style={[styles.sectorChipLoc, { color: primaryText }]} numberOfLines={1}>
                                    {sec.location}
                                </Text>
                                <Text style={[styles.sectorChipVal, { color: isDark ? "#60A5FA" : accentBlue }]}>
                                    {fmtCompactMoney(sec.avgPrice)} avg
                                </Text>
                                <Text style={[styles.sectorChipSub, { color: mutedText }]}>
                                    {sec.count} deal{sec.count > 1 ? "s" : ""}
                                </Text>
                            </View>
                        ))}
                    </ScrollView>
                </View>
            )}
        </View>
    );
}

/**
 * Live Market Pulse (/api/pricing/market-pulse) + fallback sector pricing from priceTrendDeals.
 */
export function MarketPulseAndPriceCard({
    pulse,
    priceTrendDeals,
    palette,
}: {
    pulse: MarketPulseData | null;
    priceTrendDeals?: any[];
    palette: PaletteProps;
}) {
    const hasPulse =
        Boolean(pulse) &&
        ((pulse?.hotMarkets?.length || 0) > 0 ||
            (pulse?.stableMarkets?.length || 0) > 0 ||
            (pulse?.downMarkets?.length || 0) > 0);
    const hasPriceTrend = Array.isArray(priceTrendDeals) && priceTrendDeals.length > 0;
    if (!hasPulse && !hasPriceTrend) return null;

    const { cardBg, cardBorder } = palette;
    return (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <MarketPulseContent pulse={pulse} priceTrendDeals={priceTrendDeals} palette={palette} />
        </View>
    );
}

/**
 * Live Web-CRM Rental Command Port (/rental/analytics/operations-dashboard & /performance).
 */
export function RentalCommandDashboard({
    rentalDashboard,
    rentalPerf,
    periodKey,
    palette,
    onOpenRentalHub,
    onOpenDeals,
    onOpenBookings,
}: {
    rentalDashboard: RentalOperationsDashboardPayload | null;
    rentalPerf: { monthlyCollectionRatePercent?: number } | null;
    periodKey: string;
    palette: PaletteProps;
    onOpenRentalHub: () => void;
    onOpenDeals: () => void;
    onOpenBookings: () => void;
}) {
    const k = rentalDashboard?.kpis || {};
    const rows = Array.isArray(rentalDashboard?.propertyPerformance)
        ? rentalDashboard.propertyPerformance
        : [];
    const { cardBg, cardBorder, subBoxBg, primaryText, mutedText, accentBlue } = palette;

    const kpiTiles = [
        { label: "Active Tenancies", val: String(k.activeTenanciesCount ?? 0), color: "#0F766E" },
        { label: "Vacant Live Units", val: String(k.vacantRentalInventoryCount ?? 0), color: accentBlue },
        { label: `Rent Due (${periodKey})`, val: fmtCompactMoney(k.rentDueThisMonth), color: "#4F46E5" },
        { label: "Rent Collected", val: fmtCompactMoney(k.rentCollectedThisMonth), color: "#15803D" },
        {
            label: "Collection Rate",
            val: `${Number(rentalPerf?.monthlyCollectionRatePercent || 0).toFixed(1)}%`,
            color: "#16A34A",
        },
        { label: `Overdue (${k.overdueCount ?? 0})`, val: fmtCompactMoney(k.overdueRentAmount), color: "#DC2626" },
        { label: "Owner Payable", val: fmtCompactMoney(k.ownerPayableBalances), color: "#7C3AED" },
        { label: "Expiries <=60d", val: String(k.upcomingExpiriesCount ?? 0), color: "#D97706" },
    ];

    return (
        <View style={{ gap: 14 }}>
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <View style={styles.headerRow}>
                    <View>
                        <Text style={[styles.sectionTitle, { color: primaryText }]}>
                            Enterprise Rental Command
                        </Text>
                        <Text style={[styles.sectionSub, { color: "#0F766E" }]}>
                            PORTFOLIO, COLLECTIONS & RENEWALS ({rentalDashboard?.periodKey || periodKey})
                        </Text>
                    </View>
                </View>

                <View style={styles.twoColGrid}>
                    {kpiTiles.map((tile) => (
                        <View
                            key={tile.label}
                            style={[styles.statBox, { backgroundColor: subBoxBg, borderColor: cardBorder }]}
                        >
                            <Text style={[styles.statLabel, { color: mutedText }]} numberOfLines={1}>
                                {tile.label}
                            </Text>
                            <Text style={[styles.statVal, { color: tile.color }]}>{tile.val}</Text>
                        </View>
                    ))}
                </View>

                <View style={styles.quickBtnRow}>
                    <TouchableOpacity
                        style={[styles.quickBtn, { backgroundColor: "#0F766E" }]}
                        onPress={onOpenRentalHub}
                    >
                        <Text style={styles.quickBtnText}>Field Ops Hub</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.quickBtn, { backgroundColor: accentBlue }]}
                        onPress={onOpenDeals}
                    >
                        <Text style={styles.quickBtnText}>Deals</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.quickBtn, { backgroundColor: "#1E293B" }]}
                        onPress={onOpenBookings}
                    >
                        <Text style={styles.quickBtnText}>Bookings</Text>
                    </TouchableOpacity>
                </View>
            </View>

            <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                <Text style={[styles.sectionTitle, { color: primaryText, marginBottom: 8 }]}>
                    Property-Wise Rental Performance
                </Text>
                {rows.length === 0 ? (
                    <Text style={[styles.emptyHint, { color: mutedText }]}>
                        No active rental tenancies recorded for period {periodKey}.
                    </Text>
                ) : (
                    rows.slice(0, 6).map((p) => (
                        <View
                            key={p.tenancyId}
                            style={[styles.dealRow, { borderBottomColor: cardBorder }]}
                        >
                            <View style={{ flex: 1, paddingRight: 8 }}>
                                <Text style={[styles.dealTitle, { color: primaryText }]} numberOfLines={1}>
                                    {p.property?.projectName || "Property"} #{p.property?.unitNo || "—"}
                                </Text>
                                <Text style={[styles.dealMeta, { color: mutedText }]} numberOfLines={1}>
                                    {p.tenancyNumber} • {p.rm?.fullName || "RM"} • {p.renewalStatus || "Active"}
                                </Text>
                            </View>
                            <View style={{ alignItems: "flex-end" }}>
                                <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#16A34A" }}>
                                    {fmtCompactMoney(p.totalCollected)}
                                </Text>
                                <Text
                                    style={{
                                        fontSize: 10.5,
                                        fontWeight: "700",
                                        color: (p.overdueBalance || 0) > 0 ? "#DC2626" : mutedText,
                                    }}
                                >
                                    Due: {fmtCompactMoney(p.overdueBalance)}
                                </Text>
                            </View>
                        </View>
                    ))
                )}
            </View>
        </View>
    );
}

/**
 * Live Team Leaderboard (/api/dashboard/leaderboard) ranked by real deals, visits, and calls.
 */
export function TeamLeaderboardCard({
    entries,
    palette,
}: {
    entries: TeamLeaderboardEntry[];
    palette: PaletteProps;
}) {
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const { cardBg, cardBorder, subBoxBg, primaryText, mutedText, isDark } = palette;
    const rankColors = ["#F59E0B", "#94A3B8", "#B45309"];

    return (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.headerRow}>
                <View>
                    <Text style={[styles.sectionTitle, { color: primaryText }]}>Team Leaderboard</Text>
                    <Text style={[styles.sectionSub, { color: mutedText }]}>
                        LIVE TOP PERFORMERS (LAST 7 DAYS)
                    </Text>
                </View>
                <Ionicons name="trophy" size={18} color="#F59E0B" />
            </View>

            <View style={{ gap: 8 }}>
                {entries.slice(0, 5).map((entry, idx) => (
                    <View
                        key={entry.id || idx}
                        style={[
                            styles.leaderRow,
                            { backgroundColor: subBoxBg, borderColor: cardBorder },
                        ]}
                    >
                        <View
                            style={[
                                styles.leaderRank,
                                { backgroundColor: rankColors[idx] || "#334155" },
                            ]}
                        >
                            <Text style={styles.leaderRankText}>{idx + 1}</Text>
                        </View>
                        <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={[styles.dealTitle, { color: primaryText }]} numberOfLines={1}>
                                {entry.name}
                            </Text>
                            <Text style={[styles.dealMeta, { color: mutedText }]}>
                                {entry.siteVisits} Visits • {entry.callsCompleted} Calls • {entry.dealsClosed} Deals
                            </Text>
                        </View>
                        <View style={{ alignItems: "flex-end" }}>
                            <Text style={{ fontSize: 14, fontWeight: "900", color: isDark ? "#34D399" : "#10B981" }}>
                                {entry.score}
                            </Text>
                            <Text style={{ fontSize: 9.5, fontWeight: "800", color: mutedText }}>PTS</Text>
                        </View>
                    </View>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    chapterWrap: {
        width: "100%",
        marginBottom: 16,
    },
    chapterHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 10,
        paddingHorizontal: 2,
    },
    chapterLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        flex: 1,
        paddingRight: 8,
    },
    chapterIconBadge: {
        width: 32,
        height: 32,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    chapterEyebrow: {
        fontSize: 9.5,
        fontWeight: "800",
        letterSpacing: 0.7,
        textTransform: "uppercase",
    },
    chapterTitle: {
        fontSize: 15,
        fontWeight: "800",
        letterSpacing: -0.2,
    },
    chapterSub: {
        fontSize: 11,
        fontWeight: "500",
        marginTop: 1,
    },
    chapterRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    chapterBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 999,
        borderWidth: 1,
    },
    chapterBadgeText: {
        fontSize: 10.5,
        fontWeight: "800",
    },
    chapterToggleBtn: {
        width: 26,
        height: 26,
        borderRadius: 8,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    chapterBody: {
        width: "100%",
    },
    card: {
        width: "100%",
        borderRadius: 16,
        borderWidth: 1,
        padding: 15,
        marginBottom: 12,
        shadowColor: "#0B1E3D",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    headerRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 12,
    },
    sectionTitle: { fontSize: 15, fontWeight: "800" },
    sectionSub: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4, marginTop: 2 },
    linkAction: { fontSize: 12.5, fontWeight: "800" },
    alertBadge: {
        width: 28,
        height: 28,
        borderRadius: 8,
        backgroundColor: "#EF4444",
        alignItems: "center",
        justifyContent: "center",
    },
    twoColGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    metricTile: {
        flex: 1,
        minWidth: "46%",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    metricTileVal: { fontSize: 22, fontWeight: "900" },
    metricTileLabel: { fontSize: 12.5, fontWeight: "700", marginTop: 2 },
    metricTileHint: { fontSize: 10.5, fontWeight: "600", marginTop: 2 },
    statBox: {
        flex: 1,
        minWidth: "46%",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    statLabel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.3 },
    statVal: { fontSize: 16, fontWeight: "900", marginTop: 4 },
    trendWrap: {
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    embeddedTopBlock: {
        paddingBottom: 14,
        marginBottom: 14,
        borderBottomWidth: 1,
    },
    embeddedSectionDivider: {
        marginTop: 14,
        paddingTop: 14,
        borderTopWidth: 1,
    },
    miniBlockTitle: {
        fontSize: 10,
        fontWeight: "800",
        letterSpacing: 0.4,
        marginBottom: 8,
    },
    barsRow: {
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
        height: 92,
        gap: 6,
    },
    barCol: { flex: 1, alignItems: "center", height: "100%", justifyContent: "flex-end" },
    barTopVal: { fontSize: 10, fontWeight: "800", marginBottom: 4 },
    barTrack: {
        width: "65%",
        height: 54,
        justifyContent: "flex-end",
        borderRadius: 6,
        overflow: "hidden",
    },
    barFill: { width: "100%", borderRadius: 6 },
    barBottomLab: { fontSize: 10, fontWeight: "700", marginTop: 4 },
    dealRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 10,
        borderBottomWidth: 1,
    },
    dealTitle: { fontSize: 13, fontWeight: "700" },
    dealMeta: { fontSize: 11, fontWeight: "500", marginTop: 2 },
    dealVal: { fontSize: 13.5, fontWeight: "900" },
    aiPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "rgba(139, 92, 246, 0.22)",
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 999,
    },
    aiPillText: { color: "#DDD6FE", fontSize: 10, fontWeight: "800" },
    threeColRow: { flexDirection: "row", gap: 8 },
    darkMetricCell: {
        flex: 1,
        backgroundColor: "rgba(255,255,255,0.07)",
        borderRadius: 12,
        padding: 10,
    },
    darkMetricLabel: { color: "#94A3B8", fontSize: 10, fontWeight: "700" },
    darkMetricVal: { color: "#FFFFFF", fontSize: 16, fontWeight: "900", marginTop: 3 },
    darkMetricHint: { color: "#CBD5E1", fontSize: 10, marginTop: 2 },
    segmentBar: {
        flexDirection: "row",
        padding: 4,
        borderRadius: 10,
        borderWidth: 1,
        gap: 4,
        marginBottom: 8,
    },
    segmentBtn: {
        flex: 1,
        paddingVertical: 6,
        borderRadius: 8,
        alignItems: "center",
    },
    segmentText: { fontSize: 11.5, fontWeight: "800" },
    emptyHint: { fontSize: 12, fontWeight: "600", paddingVertical: 10 },
    sectorChipCard: {
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        minWidth: 132,
    },
    sectorChipLoc: { fontSize: 12, fontWeight: "800" },
    sectorChipVal: { fontSize: 13.5, fontWeight: "900", marginTop: 3 },
    sectorChipSub: { fontSize: 10.5, fontWeight: "600", marginTop: 1 },
    quickBtnRow: { flexDirection: "row", gap: 8, marginTop: 12 },
    quickBtn: {
        flex: 1,
        paddingVertical: 9,
        borderRadius: 10,
        alignItems: "center",
    },
    quickBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
    leaderRow: {
        flexDirection: "row",
        alignItems: "center",
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        gap: 10,
    },
    leaderRank: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: "center",
        justifyContent: "center",
    },
    leaderRankText: { color: "#FFFFFF", fontSize: 11.5, fontWeight: "900" },
});
