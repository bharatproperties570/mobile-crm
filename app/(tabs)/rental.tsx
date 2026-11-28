import React, { useCallback, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    RefreshControl,
    ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { usePermissions } from "@/hooks/usePermissions";
import { getMobileFieldSummary, flushPendingFieldActions } from "@/services/rentalField.service";
import { getOutboxItems } from "@/utils/offlineFieldQueue";
import { useAuth } from "@/context/AuthContext";

export default function RentalFieldTabScreen() {
    const router = useRouter();
    const { user, refreshCapabilities } = useAuth();
    const { isAdmin, canRentalField } = usePermissions();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [summary, setSummary] = useState<any>(null);
    const [outboxCount, setOutboxCount] = useState(0);
    const [error, setError] = useState("");

    const loadAll = useCallback(async () => {
        setError("");
        try {
            const [queue, data] = await Promise.all([
                getOutboxItems(),
                canRentalField("view") ? getMobileFieldSummary() : Promise.resolve(null),
            ]);
            setOutboxCount(queue.length);
            setSummary(data);
        } catch (err: any) {
            setError(err?.response?.data?.message || err?.message || "Could not load field summary");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [canRentalField]);

    useFocusEffect(
        useCallback(() => {
            refreshCapabilities().catch(() => {});
            loadAll();
        }, [loadAll, refreshCapabilities])
    );

    const handleQuickFlush = async () => {
        await flushPendingFieldActions().catch(() => {});
        await loadAll();
    };

    if (!canRentalField("view")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.lockedBox}>
                    <Ionicons name="lock-closed-outline" size={44} color="#64748B" />
                    <Text style={styles.lockedTitle}>Rental Field Module Not Assigned</Text>
                    <Text style={styles.lockedSub}>
                        Your User Management role currently restricts Rental Field access. Contact Admin to grant Rental Field permissions.
                    </Text>
                </View>
            </SafeAreaView>
        );
    }

    const pendingInspections = summary?.pendingInspections || [];
    const mandates = summary?.mandatesForConsentAndHeartbeat || [];
    const batches = summary?.todayVisitBatches || [];
    const handovers = summary?.pendingHandovers || [];
    const wallet = summary?.incentiveWallet || {};

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scroll}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={() => {
                            setRefreshing(true);
                            loadAll();
                        }}
                    />
                }
            >
                <View style={styles.header}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.kicker}>FIELD COMMAND</Text>
                        <Text style={styles.title}>Rental & Leasing</Text>
                        <Text style={styles.subtitle}>
                            {user?.fullName || "Field Executive"} ·{" "}
                            {isAdmin ? "Admin (Full Access)" : user?.role?.name || "Role Gated"}
                        </Text>
                    </View>
                    <TouchableOpacity
                        style={[styles.outboxBtn, outboxCount > 0 && styles.outboxBtnActive]}
                        onPress={() => router.push("/rental-outbox" as any)}
                    >
                        <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
                        <Text style={styles.outboxTxt}>Sync ({outboxCount})</Text>
                    </TouchableOpacity>
                </View>

                {outboxCount > 0 && (
                    <TouchableOpacity style={styles.flushBanner} onPress={handleQuickFlush}>
                        <Ionicons name="sync-circle" size={18} color="#93C5FD" />
                        <Text style={styles.flushText}>
                            {outboxCount} offline field submission(s) waiting · Tap to sync now
                        </Text>
                    </TouchableOpacity>
                )}

                {error ? <Text style={styles.errorTxt}>{error}</Text> : null}
                {loading && !summary ? <ActivityIndicator color="#38BDF8" style={{ marginTop: 24 }} /> : null}

                {/* Role-gated quick grid */}
                <View style={styles.grid}>
                    {canRentalField("inspections") && (
                        <FeatureTile
                            icon="clipboard-outline"
                            color="#6366F1"
                            title="35-Pt Inspections"
                            count={`${pendingInspections.length} Pending`}
                            onPress={() =>
                                router.push({
                                    pathname: "/rental-inspection" as any,
                                    params: pendingInspections[0]?._id ? { id: pendingInspections[0]._id } : {},
                                })
                            }
                        />
                    )}
                    {canRentalField("mandatesConsent") && (
                        <FeatureTile
                            icon="document-text-outline"
                            color="#8B5CF6"
                            title="Mandate & Heartbeat"
                            count={`${mandates.length} Mandates`}
                            onPress={() =>
                                router.push({
                                    pathname: "/rental-mandate-consent" as any,
                                    params: mandates[0]?._id ? { mandateId: mandates[0]._id, dealId: mandates[0].dealId?._id || mandates[0].dealId || "" } : {},
                                })
                            }
                        />
                    )}
                    {canRentalField("visitTours") && (
                        <FeatureTile
                            icon="map-outline"
                            color="#10B981"
                            title="Visit Tours"
                            count={`${batches.length} Batches`}
                            onPress={() =>
                                router.push({
                                    pathname: "/rental-tour" as any,
                                    params: batches[0]?._id ? { batchId: batches[0]._id } : {},
                                })
                            }
                        />
                    )}
                    {canRentalField("handovers") && (
                        <FeatureTile
                            icon="key-outline"
                            color="#0EA5E9"
                            title="Move-In / Out"
                            count={`${handovers.length} Queue`}
                            onPress={() =>
                                router.push({
                                    pathname: "/rental-handover" as any,
                                    params: handovers[0]?._id ? { tenancyId: handovers[0]._id } : {},
                                })
                            }
                        />
                    )}
                    {canRentalField("incentives") && (
                        <FeatureTile
                            icon="wallet-outline"
                            color="#F59E0B"
                            title="My Incentives"
                            count={`₹${Number(wallet.approvedOrDisbursed || 0).toLocaleString("en-IN")}`}
                            onPress={() => router.push("/rental-incentives" as any)}
                        />
                    )}
                </View>

                {/* Active Queues Preview */}
                {canRentalField("inspections") && pendingInspections.length > 0 && (
                    <View style={styles.section}>
                        <Text style={styles.secTitle}>Pending Inspections</Text>
                        {pendingInspections.slice(0, 5).map((item: any) => (
                            <TouchableOpacity
                                key={item._id}
                                style={styles.rowCard}
                                onPress={() =>
                                    router.push({ pathname: "/rental-inspection" as any, params: { id: item._id } })
                                }
                            >
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.rowTitle}>
                                        {item.propertyId?.projectName || "Property"} {item.propertyId?.unitNo || ""}
                                    </Text>
                                    <Text style={styles.rowSub}>Status: {item.status}</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                            </TouchableOpacity>
                        ))}
                    </View>
                )}

                {canRentalField("visitTours") && batches.length > 0 && (
                    <View style={styles.section}>
                        <Text style={styles.secTitle}>Scheduled Client Visit Batches</Text>
                        {batches.slice(0, 5).map((b: any) => (
                            <TouchableOpacity
                                key={b._id}
                                style={styles.rowCard}
                                onPress={() =>
                                    router.push({ pathname: "/rental-tour" as any, params: { batchId: b._id } })
                                }
                            >
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.rowTitle}>
                                        {b.batchNumber || "Visit Batch"} · {b.tenantLeadId?.firstName || "Tenant"}
                                    </Text>
                                    <Text style={styles.rowSub}>
                                        {b.visits?.length || 0} stops · {b.status}
                                    </Text>
                                </View>
                                <Ionicons name="navigate-outline" size={18} color="#10B981" />
                            </TouchableOpacity>
                        ))}
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

function FeatureTile({ icon, color, title, count, onPress }: any) {
    return (
        <TouchableOpacity style={[styles.tile, { borderColor: color + "50" }]} onPress={onPress}>
            <View style={[styles.tileIcon, { backgroundColor: color + "22" }]}>
                <Ionicons name={icon} size={22} color={color} />
            </View>
            <Text style={styles.tileTitle}>{title}</Text>
            <Text style={[styles.tileCount, { color }]}>{count}</Text>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#0F172A" },
    scroll: { padding: 16, paddingBottom: 110 },
    header: { flexDirection: "row", alignItems: "center", marginBottom: 14, gap: 10 },
    kicker: { color: "#38BDF8", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
    title: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
    subtitle: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
    outboxBtn: {
        backgroundColor: "#1E293B",
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderWidth: 1,
        borderColor: "#334155",
    },
    outboxBtnActive: { backgroundColor: "#1D4ED8", borderColor: "#60A5FA" },
    outboxTxt: { color: "#fff", fontWeight: "800", fontSize: 12 },
    flushBanner: {
        backgroundColor: "#1E3A8A",
        borderRadius: 12,
        padding: 10,
        marginBottom: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    flushText: { color: "#DBEAFE", fontSize: 12, fontWeight: "700", flex: 1 },
    errorTxt: { color: "#FCA5A5", marginBottom: 10, fontSize: 13 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 18 },
    tile: {
        width: "48%",
        backgroundColor: "#1E293B",
        borderRadius: 16,
        padding: 14,
        borderWidth: 1,
    },
    tileIcon: { width: 38, height: 38, borderRadius: 12, justifyContent: "center", alignItems: "center", marginBottom: 8 },
    tileTitle: { color: "#F8FAFC", fontWeight: "800", fontSize: 14 },
    tileCount: { fontWeight: "800", fontSize: 12, marginTop: 3 },
    section: { marginBottom: 18 },
    secTitle: { color: "#CBD5E1", fontSize: 13, fontWeight: "800", marginBottom: 8, textTransform: "uppercase" },
    rowCard: {
        backgroundColor: "#1E293B",
        borderRadius: 14,
        padding: 14,
        marginBottom: 8,
        flexDirection: "row",
        alignItems: "center",
        borderWidth: 1,
        borderColor: "#334155",
    },
    rowTitle: { color: "#F8FAFC", fontWeight: "800", fontSize: 14 },
    rowSub: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
    lockedBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 28 },
    lockedTitle: { color: "#F8FAFC", fontSize: 18, fontWeight: "800", marginTop: 12 },
    lockedSub: { color: "#94A3B8", textAlign: "center", marginTop: 6, fontSize: 13 },
});
