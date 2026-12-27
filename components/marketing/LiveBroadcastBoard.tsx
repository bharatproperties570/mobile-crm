import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { marketingService } from "@/services/marketing.service";

interface LiveBroadcastBoardProps {
    dealId?: string;
    projectId?: string;
    title?: string;
}

const STATUS_BADGE: Record<string, { bg: string; text: string; label: string }> = {
    running: { bg: "#10B98118", text: "#059669", label: "RUNNING" },
    queued: { bg: "#3B82F618", text: "#2563EB", label: "QUEUED" },
    paused: { bg: "#F59E0B18", text: "#D97706", label: "PAUSED" },
    completed: { bg: "#64748B18", text: "#475569", label: "COMPLETED" },
    cancelled: { bg: "#EF444418", text: "#DC2626", label: "CANCELLED" },
    failed: { bg: "#EF444418", text: "#DC2626", label: "FAILED" },
};

export default function LiveBroadcastBoard({ dealId, projectId, title = "Live Broadcast Board" }: LiveBroadcastBoardProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";
    const [campaigns, setCampaigns] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const res = await marketingService.getLiveBroadcasts({
                ...(dealId ? { dealId } : {}),
                ...(projectId ? { projectId } : {}),
                limit: 8,
            });
            const list = Array.isArray(res?.data) ? res.data : Array.isArray(res?.campaigns) ? res.campaigns : [];
            setCampaigns(list);
        } catch {
            // Keep prior state
        } finally {
            setLoading(false);
        }
    }, [dealId, projectId]);

    useEffect(() => {
        load(false);
    }, [load]);

    useEffect(() => {
        const hasActive = campaigns.some((c) => {
            const s = String(c?.status || "").toLowerCase();
            return s === "running" || s === "queued" || s === "processing";
        });
        if (!hasActive) return;
        const timer = setInterval(() => load(true), 8000);
        return () => clearInterval(timer);
    }, [campaigns, load]);

    const handleControl = async (campaignId: string, action: "pause" | "resume" | "cancel" | "retry-failed") => {
        setBusyId(`${campaignId}:${action}`);
        try {
            const res = await marketingService.controlBroadcast(campaignId, action);
            if (res?.success === false) {
                Alert.alert("Action Failed", res?.error || "Could not update broadcast.");
            } else {
                await load(true);
            }
        } catch (err: any) {
            Alert.alert("Action Failed", err?.response?.data?.error || err?.message || "Unable to control broadcast.");
        } finally {
            setBusyId(null);
        }
    };

    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: theme.card,
                    borderColor: isDark ? "rgba(255,255,255,0.10)" : "#E2E8F0",
                },
            ]}
        >
            <View style={styles.header}>
                <View style={styles.headerLeft}>
                    <View style={[styles.iconBox, { backgroundColor: "#10B98115" }]}>
                        <Ionicons name="radio-outline" size={16} color="#10B981" />
                    </View>
                    <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
                    <View style={styles.countBadge}>
                        <Text style={styles.countText}>{campaigns.length}</Text>
                    </View>
                </View>
                <TouchableOpacity onPress={() => load(false)} style={styles.refreshBtn} activeOpacity={0.75}>
                    <Ionicons name="refresh-outline" size={15} color="#2563EB" />
                </TouchableOpacity>
            </View>

            {loading ? (
                <View style={styles.centerBox}>
                    <ActivityIndicator size="small" color="#2563EB" />
                </View>
            ) : campaigns.length === 0 ? (
                <View style={[styles.emptyBox, { borderColor: theme.border }]}>
                    <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                        No active or recent broadcasts for this record.
                    </Text>
                </View>
            ) : (
                <View style={{ gap: 10 }}>
                    {campaigns.map((camp, idx) => {
                        const cId = String(camp.campaignId || camp._id || idx);
                        const statusKey = String(camp.status || "queued").toLowerCase();
                        const badge = STATUS_BADGE[statusKey] || STATUS_BADGE.queued;
                        const total = Number(camp.totalRecipients || camp.dispatchCount || camp.progress?.total || 0);
                        const sent = Number(camp.sentCount || camp.progress?.sent || 0);
                        const failed = Number(camp.failedCount || camp.progress?.failed || 0);
                        const pct = total > 0 ? Math.min(100, Math.round(((sent + failed) / total) * 100)) : 0;
                        const channelsList = Array.isArray(camp.channels) ? camp.channels : [];

                        return (
                            <View
                                key={cId}
                                style={[
                                    styles.campCard,
                                    {
                                        backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <View style={styles.campTop}>
                                    <Text style={[styles.campName, { color: theme.text }]} numberOfLines={1}>
                                        {(() => {
                                            const raw = String(camp.name || camp.title || "").trim();
                                            if (!raw || /:\s*undefined$/i.test(raw) || /^undefined$/i.test(raw)) {
                                                return camp.dealTitle || "Omnichannel Broadcast";
                                            }
                                            return raw;
                                        })()}
                                    </Text>
                                    <View style={[styles.statusPill, { backgroundColor: badge.bg }]}>
                                        <Text style={[styles.statusText, { color: badge.text }]}>{badge.label}</Text>
                                    </View>
                                </View>

                                <View style={styles.metricsRow}>
                                    <Text style={[styles.metricText, { color: theme.textSecondary }]}>
                                        Total: <Text style={{ fontWeight: "800", color: theme.text }}>{total}</Text>
                                    </Text>
                                    <Text style={[styles.metricText, { color: "#059669" }]}>
                                        Sent: <Text style={{ fontWeight: "800" }}>{sent}</Text>
                                    </Text>
                                    {failed > 0 && (
                                        <Text style={[styles.metricText, { color: "#DC2626" }]}>
                                            Failed: <Text style={{ fontWeight: "800" }}>{failed}</Text>
                                        </Text>
                                    )}
                                    {channelsList.length > 0 && (
                                        <Text style={[styles.metricText, { color: "#2563EB", marginLeft: "auto" }]}>
                                            {channelsList.map((c: string) => c.toUpperCase()).join(" · ")}
                                        </Text>
                                    )}
                                </View>

                                {total > 0 && (
                                    <View style={[styles.progressTrack, { backgroundColor: isDark ? "#1E293B" : "#E2E8F0" }]}>
                                        <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: badge.text }]} />
                                    </View>
                                )}

                                {(statusKey === "running" || statusKey === "queued" || statusKey === "paused" || failed > 0) && (
                                    <View style={styles.actionsRow}>
                                        {(statusKey === "running" || statusKey === "queued") && (
                                            <TouchableOpacity
                                                onPress={() => handleControl(cId, "pause")}
                                                disabled={busyId === `${cId}:pause`}
                                                style={[styles.ctrlBtn, { backgroundColor: "#F59E0B18" }]}
                                            >
                                                <Ionicons name="pause" size={12} color="#D97706" />
                                                <Text style={[styles.ctrlText, { color: "#D97706" }]}>Pause</Text>
                                            </TouchableOpacity>
                                        )}
                                        {statusKey === "paused" && (
                                            <TouchableOpacity
                                                onPress={() => handleControl(cId, "resume")}
                                                disabled={busyId === `${cId}:resume`}
                                                style={[styles.ctrlBtn, { backgroundColor: "#10B98118" }]}
                                            >
                                                <Ionicons name="play" size={12} color="#059669" />
                                                <Text style={[styles.ctrlText, { color: "#059669" }]}>Resume</Text>
                                            </TouchableOpacity>
                                        )}
                                        {failed > 0 && (
                                            <TouchableOpacity
                                                onPress={() => handleControl(cId, "retry-failed")}
                                                disabled={busyId === `${cId}:retry-failed`}
                                                style={[styles.ctrlBtn, { backgroundColor: "#2563EB18" }]}
                                            >
                                                <Ionicons name="refresh" size={12} color="#2563EB" />
                                                <Text style={[styles.ctrlText, { color: "#2563EB" }]}>Retry Failed</Text>
                                            </TouchableOpacity>
                                        )}
                                        {(statusKey === "running" || statusKey === "queued" || statusKey === "paused") && (
                                            <TouchableOpacity
                                                onPress={() => handleControl(cId, "cancel")}
                                                disabled={busyId === `${cId}:cancel`}
                                                style={[styles.ctrlBtn, { backgroundColor: "#EF444418" }]}
                                            >
                                                <Ionicons name="close" size={12} color="#DC2626" />
                                                <Text style={[styles.ctrlText, { color: "#DC2626" }]}>Cancel</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                )}
                            </View>
                        );
                    })}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 16,
        marginBottom: 14,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 12,
    },
    headerLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    iconBox: {
        width: 28,
        height: 28,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    title: {
        fontSize: 15,
        fontWeight: "800",
    },
    countBadge: {
        backgroundColor: "#10B98115",
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 10,
    },
    countText: {
        fontSize: 11,
        fontWeight: "800",
        color: "#059669",
    },
    refreshBtn: {
        padding: 6,
        borderRadius: 8,
        backgroundColor: "#2563EB12",
    },
    centerBox: {
        paddingVertical: 18,
        alignItems: "center",
    },
    emptyBox: {
        padding: 14,
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: "dashed",
        alignItems: "center",
    },
    emptyText: {
        fontSize: 12,
        fontWeight: "600",
    },
    campCard: {
        borderRadius: 12,
        borderWidth: 1,
        padding: 12,
        gap: 8,
    },
    campTop: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
    },
    campName: {
        flex: 1,
        fontSize: 13,
        fontWeight: "800",
    },
    statusPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    statusText: {
        fontSize: 10,
        fontWeight: "800",
    },
    metricsRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        flexWrap: "wrap",
    },
    metricText: {
        fontSize: 11,
        fontWeight: "600",
    },
    progressTrack: {
        height: 5,
        borderRadius: 99,
        overflow: "hidden",
    },
    progressFill: {
        height: "100%",
        borderRadius: 99,
    },
    actionsRow: {
        flexDirection: "row",
        gap: 8,
        flexWrap: "wrap",
        marginTop: 2,
    },
    ctrlBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    ctrlText: {
        fontSize: 11,
        fontWeight: "800",
    },
});
