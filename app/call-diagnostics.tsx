import React, { useCallback, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    PermissionsAndroid,
    Platform,
    RefreshControl,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, useFormTheme } from "@/components/form/FormPrimitives";
import api from "@/services/api";
import { storage } from "@/services/storage";
import CallSyncService, {
    buildCallSyncCursorKey,
} from "@/services/CallSyncService";
import CallerOverlayService, { OverlayStatusSnapshot } from "@/services/CallerOverlayService";
import {
    disconnectFolder,
    getAuthorizedFolder,
    inspectRecordingFolder,
    RecordingFolderInspection,
    requestFolderPermission,
} from "@/services/storage.service";

interface DiagnosticsPayload {
    drive: {
        configured: boolean;
        serviceAccountReady: boolean;
        oauthFallbackReady: boolean;
    };
    stats: {
        syncedCallsTotal: number;
        callsWithRecording: number;
        callsWithAiSummary: number;
        callIntelligenceTotal: number;
    };
    recentCalls: Array<{
        _id: string;
        subject?: string;
        timestamp?: string;
        participantName?: string;
        phone?: string;
        duration?: number;
        direction?: string;
        isMatched?: boolean;
        hasRecording?: boolean;
        hasAiSummary?: boolean;
        aiSentiment?: string | null;
        aiIntentScore?: number | null;
    }>;
}

function StatusPill({ ok, labelOk, labelFail }: { ok: boolean; labelOk: string; labelFail: string }) {
    return (
        <View
            style={[
                styles.pill,
                {
                    backgroundColor: ok ? "rgba(16,185,129,0.14)" : "rgba(239,68,68,0.12)",
                    borderColor: ok ? "rgba(16,185,129,0.35)" : "rgba(239,68,68,0.3)",
                },
            ]}
        >
            <View style={[styles.pillDot, { backgroundColor: ok ? "#10B981" : "#EF4444" }]} />
            <Text style={[styles.pillText, { color: ok ? "#059669" : "#DC2626" }]}>
                {ok ? labelOk : labelFail}
            </Text>
        </View>
    );
}

function formatReadableFolder(uri: string | null): string {
    if (!uri) return "Not configured";
    try {
        const decoded = decodeURIComponent(uri);
        const tail = decoded.split(":").pop() || decoded.split("/").pop() || decoded;
        return tail;
    } catch {
        return uri;
    }
}

export default function CallDiagnosticsScreen() {
    const router = useRouter();
    const ft = useFormTheme();

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [folderUri, setFolderUri] = useState<string | null>(null);
    const [folderStats, setFolderStats] = useState<RecordingFolderInspection>({
        totalAudioCount: 0,
        recent24hCount: 0,
        recent3hCount: 0,
        sampleFileNames: [],
        safReadable: true,
    });
    const [callLogGranted, setCallLogGranted] = useState(Platform.OS !== "android");
    const [phoneStateGranted, setPhoneStateGranted] = useState(Platform.OS !== "android");
    const [overlayStatus, setOverlayStatus] = useState<OverlayStatusSnapshot | null>(null);
    const [cursorTs, setCursorTs] = useState<string | null>(null);
    const [syncUserId, setSyncUserId] = useState<string | null>(null);
    const [lastSyncMsg, setLastSyncMsg] = useState<string | null>(null);
    const [diagnostics, setDiagnostics] = useState<DiagnosticsPayload | null>(null);
    const [backendError, setBackendError] = useState<string | null>(null);

    const loadAll = useCallback(async (isPullRefresh = false, silentReload = false) => {
        if (isPullRefresh) setRefreshing(true);
        else if (!silentReload) setLoading(true);

        try {
            if (Platform.OS === "android") {
                const [cl, ps] = await Promise.all([
                    PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG),
                    PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE),
                ]);
                setCallLogGranted(Boolean(cl));
                setPhoneStateGranted(Boolean(ps));
            }

            const [folder, overlay, uid, diagRes] = await Promise.all([
                getAuthorizedFolder().catch(() => null),
                CallerOverlayService.getStatus().catch(() => null),
                CallSyncService.resolveAuthenticatedUserId().catch(() => null),
                api
                    .get("/activities/mobile-sync-diagnostics", {
                        timeout: 12000,
                        "axios-retry": { retries: 0 },
                    } as any)
                    .then((res) => ({ ok: true as const, data: res.data }))
                    .catch((err) => ({
                        ok: false as const,
                        error: err?.response?.data?.error || err?.response?.data?.message || err?.message || "Diagnostics unavailable",
                    })),
            ]);

            setFolderUri(folder);
            setOverlayStatus(overlay);
            setSyncUserId(uid);

            if (uid) {
                const rawCursor = await storage.getItem(buildCallSyncCursorKey(uid)).catch(() => null);
                setCursorTs(rawCursor);
            } else {
                setCursorTs(null);
            }

            if (folder) {
                const inspected = await inspectRecordingFolder().catch(() => ({
                    totalAudioCount: 0,
                    recent24hCount: 0,
                    recent3hCount: 0,
                    sampleFileNames: [],
                    safReadable: false,
                }));
                setFolderStats(inspected);
            } else {
                setFolderStats({ totalAudioCount: 0, recent24hCount: 0, recent3hCount: 0, sampleFileNames: [], safReadable: false });
            }

            if (diagRes.ok && diagRes.data?.success) {
                setDiagnostics(diagRes.data);
                setBackendError(null);
            } else {
                setBackendError((diagRes as any).error || "Failed to load CRM telemetry");
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            loadAll(false);
        }, [loadAll])
    );

    const handleSyncNow = async () => {
        setSyncing(true);
        setLastSyncMsg(null);
        try {
            const res = await CallSyncService.syncLogs();
            if (res?.success) {
                const synced = Number(res.count || 0);
                setLastSyncMsg(`Synced ${synced} call(s) & queued audio matching.`);
            } else {
                setLastSyncMsg(`Sync skipped/failed: ${res?.error || "Check permissions"}`);
            }
            await loadAll(false, true);
        } catch (err: any) {
            setLastSyncMsg(err?.message || "Sync failed");
        } finally {
            setSyncing(false);
        }
    };

    const handleGrantPermissions = async () => {
        const granted = await CallSyncService.requestPermissions(true);
        if (!granted) {
            Alert.alert("Permissions Needed", "Please allow Call Log and Phone State access in Android Settings.");
        }
        await loadAll(false, true);
    };

    const handleSelectFolder = async () => {
        const uri = await requestFolderPermission();
        if (uri) {
            const res = await CallSyncService.syncLogs().catch(() => null);
            Alert.alert(
                "Folder Connected",
                res?.success
                    ? "OEM call recordings folder configured and background audio sync started."
                    : "OEM call recordings folder configured."
            );
        }
        await loadAll(false, true);
    };

    const handleDisconnectFolder = async () => {
        await disconnectFolder();
        await loadAll(false, true);
    };

    const cursorDisplay = cursorTs && !Number.isNaN(Number(cursorTs))
        ? new Date(Number(cursorTs)).toLocaleString()
        : "Not synced yet on this user";

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Call Sync Diagnostics"
                subtitle="Permissions · OEM Recordings · Drive & AI"
                badgeLabel="SYSTEM HEALTH"
                badgeColor="#6366F1"
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
            />

            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll(true)} />}
                showsVerticalScrollIndicator={false}
            >
                <FormCard>
                    <FormSectionHeader title="Manual Sync & Backfill" icon="sync-outline" color="#2563EB" />
                    <Text style={[styles.helperText, { color: ft.secondaryText }]}>
                        Syncs new device call logs, matches recent OEM recordings, uploads them to Google Drive, and queues AI summaries.
                    </Text>
                    <TouchableOpacity
                        testID="sync-calls-now-btn"
                        style={[styles.primaryBtn, { backgroundColor: "#2563EB", opacity: syncing ? 0.7 : 1 }]}
                        onPress={handleSyncNow}
                        disabled={syncing}
                        activeOpacity={0.8}
                    >
                        {syncing ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                            <Ionicons name="cloud-upload-outline" size={18} color="#FFFFFF" />
                        )}
                        <Text style={styles.primaryBtnText}>
                            {syncing ? "Syncing Calls & Recordings..." : "Sync Calls & Recordings Now"}
                        </Text>
                    </TouchableOpacity>
                    {lastSyncMsg ? (
                        <Text style={[styles.statusNotice, { color: ft.accentBlue }]}>{lastSyncMsg}</Text>
                    ) : null}
                    <View style={[styles.metaLine, { borderTopColor: ft.cardBorder }]}>
                        <Text style={[styles.metaLabel, { color: ft.mutedText }]}>User Cursor ({syncUserId || "Guest"})</Text>
                        <Text style={[styles.metaVal, { color: ft.primaryText }]}>{cursorDisplay}</Text>
                    </View>
                </FormCard>

                <FormCard>
                    <FormSectionHeader title="Android Call Permissions" icon="shield-checkmark-outline" color="#10B981" />
                    <View style={styles.rowBetween}>
                        <Text style={[styles.rowLabel, { color: ft.primaryText }]}>Read Call Log</Text>
                        <StatusPill ok={callLogGranted} labelOk="Granted" labelFail="Missing" />
                    </View>
                    <View style={styles.rowBetween}>
                        <Text style={[styles.rowLabel, { color: ft.primaryText }]}>Phone State Listener</Text>
                        <StatusPill ok={phoneStateGranted} labelOk="Granted" labelFail="Missing" />
                    </View>
                    <View style={styles.rowBetween}>
                        <Text style={[styles.rowLabel, { color: ft.primaryText }]}>Caller-ID Overlay</Text>
                        <StatusPill
                            ok={Boolean(overlayStatus?.permissionGranted)}
                            labelOk="Granted"
                            labelFail={overlayStatus?.nativeAvailable ? "Not Allowed" : "APK Only"}
                        />
                    </View>

                    {(!callLogGranted || !phoneStateGranted || (overlayStatus?.nativeAvailable && !overlayStatus?.permissionGranted)) && (
                        <View style={styles.btnRow}>
                            {(!callLogGranted || !phoneStateGranted) && (
                                <TouchableOpacity
                                    testID="grant-call-permissions-btn"
                                    style={[styles.secondaryBtn, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                                    onPress={handleGrantPermissions}
                                >
                                    <Text style={[styles.secondaryBtnText, { color: ft.accentBlue }]}>Grant Call Permissions</Text>
                                </TouchableOpacity>
                            )}
                            {overlayStatus?.nativeAvailable && !overlayStatus?.permissionGranted && (
                                <TouchableOpacity
                                    style={[styles.secondaryBtn, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                                    onPress={() => CallerOverlayService.setOverlayEnabled(true).then(() => loadAll(false, true))}
                                >
                                    <Text style={[styles.secondaryBtnText, { color: "#0EA5E9" }]}>Allow Overlay</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}
                </FormCard>

                <FormCard>
                    <FormSectionHeader title="OEM Recording Folder (SAF)" icon="folder-open-outline" color="#F59E0B" />
                    <View style={styles.rowBetween}>
                        <Text style={[styles.rowLabel, { color: ft.primaryText }]}>Folder Status</Text>
                        <StatusPill
                            ok={Boolean(folderUri && folderStats.safReadable !== false)}
                            labelOk="Connected"
                            labelFail={folderUri ? "Re-grant Needed" : "Not Set"}
                        />
                    </View>
                    <Text style={[styles.helperText, { color: ft.secondaryText }]} numberOfLines={2}>
                        Path: {formatReadableFolder(folderUri)}
                    </Text>
                    {folderUri ? (
                        folderStats.safReadable === false ? (
                            <Text style={[styles.helperText, { color: "#D97706" }]}>
                                Folder read access expired (happens after APK reinstall). Tap Re-grant Access below and select {formatReadableFolder(folderUri)}.
                            </Text>
                        ) : (
                            <View style={{ marginBottom: 10, gap: 2 }}>
                                <Text style={[styles.helperText, { color: ft.mutedText, marginBottom: 0 }]}>
                                    Audio files in folder: {folderStats.totalAudioCount} ({folderStats.recent24hCount} in last 24h)
                                </Text>
                                {folderStats.sampleFileNames.length > 0 ? (
                                    <Text style={[styles.helperText, { color: ft.secondaryText, marginBottom: 0 }]} numberOfLines={1}>
                                        Latest: {folderStats.sampleFileNames[0]}
                                    </Text>
                                ) : null}
                            </View>
                        )
                    ) : (
                        <Text style={[styles.helperText, { color: "#D97706" }]}>
                            Select your dialer recording folder (e.g. Recordings/Call or MIUI/sound_recorder/call_rec) for auto-upload.
                        </Text>
                    )}
                    <View style={styles.btnRow}>
                        <TouchableOpacity
                            testID="select-recording-folder-btn"
                            style={[styles.secondaryBtn, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                            onPress={handleSelectFolder}
                        >
                            <Text style={[styles.secondaryBtnText, { color: ft.accentBlue }]}>
                                {folderUri ? (folderStats.safReadable === false ? "Re-grant Access" : "Change Folder") : "Select Recording Folder"}
                            </Text>
                        </TouchableOpacity>
                        {folderUri ? (
                            <TouchableOpacity
                                style={[styles.secondaryBtn, { borderColor: "rgba(239,68,68,0.3)", backgroundColor: "rgba(239,68,68,0.08)" }]}
                                onPress={handleDisconnectFolder}
                            >
                                <Text style={[styles.secondaryBtnText, { color: "#DC2626" }]}>Disconnect</Text>
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </FormCard>

                <FormCard>
                    <FormSectionHeader title="CRM Cloud & AI Telemetry" icon="analytics-outline" color="#6366F1" />
                    {loading && !diagnostics ? (
                        <ActivityIndicator size="small" color={ft.accentBlue} style={{ marginVertical: 12 }} />
                    ) : backendError ? (
                        <Text style={{ color: "#DC2626", fontSize: 12, fontWeight: "600" }}>{backendError}</Text>
                    ) : diagnostics ? (
                        <View style={{ gap: 10 }}>
                            <View style={styles.rowBetween}>
                                <Text style={[styles.rowLabel, { color: ft.primaryText }]}>Google Drive Storage</Text>
                                <StatusPill
                                    ok={Boolean(diagnostics.drive?.configured)}
                                    labelOk="Ready"
                                    labelFail="Offline"
                                />
                            </View>
                            <View style={styles.statsGrid}>
                                <View style={[styles.statBox, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                                    <Text style={[styles.statVal, { color: ft.primaryText }]}>
                                        {diagnostics.stats?.syncedCallsTotal ?? 0}
                                    </Text>
                                    <Text style={[styles.statLbl, { color: ft.mutedText }]}>Synced Calls</Text>
                                </View>
                                <View style={[styles.statBox, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                                    <Text style={[styles.statVal, { color: "#2563EB" }]}>
                                        {diagnostics.stats?.callsWithRecording ?? 0}
                                    </Text>
                                    <Text style={[styles.statLbl, { color: ft.mutedText }]}>With Audio</Text>
                                </View>
                                <View style={[styles.statBox, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                                    <Text style={[styles.statVal, { color: "#6366F1" }]}>
                                        {diagnostics.stats?.callsWithAiSummary ?? 0}
                                    </Text>
                                    <Text style={[styles.statLbl, { color: ft.mutedText }]}>AI Insights</Text>
                                </View>
                            </View>

                            {Array.isArray(diagnostics.recentCalls) && diagnostics.recentCalls.length > 0 ? (
                                <View style={{ gap: 6, marginTop: 4 }}>
                                    <Text style={[styles.metaLabel, { color: ft.mutedText }]}>Recent Synced Calls</Text>
                                    {diagnostics.recentCalls.map((c) => (
                                        <TouchableOpacity
                                            key={c._id}
                                            style={[styles.recentItem, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}
                                            onPress={() => router.push(`/activity/${encodeURIComponent(c._id)}` as any)}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.recentName, { color: ft.primaryText }]} numberOfLines={1}>
                                                    {c.participantName || "Unknown"} · {c.duration || 0}s
                                                </Text>
                                                <Text style={[styles.recentSub, { color: ft.mutedText }]} numberOfLines={1}>
                                                    {c.phone || "No number"} · {c.direction || "Call"}
                                                </Text>
                                            </View>
                                            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                                                {c.hasRecording ? (
                                                    <Ionicons name="musical-notes" size={14} color="#2563EB" />
                                                ) : null}
                                                {c.hasAiSummary ? (
                                                    <Ionicons name="sparkles" size={14} color="#6366F1" />
                                                ) : null}
                                                <Ionicons name="chevron-forward" size={14} color={ft.mutedText} />
                                            </View>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            ) : null}
                        </View>
                    ) : null}
                </FormCard>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 40, gap: 12 },
    helperText: { fontSize: 12, lineHeight: 17, marginBottom: 10 },
    primaryBtn: {
        borderRadius: 12,
        paddingVertical: 12,
        paddingHorizontal: 16,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
    },
    primaryBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    statusNotice: { fontSize: 12, fontWeight: "700", marginTop: 8 },
    metaLine: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, gap: 2 },
    metaLabel: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 },
    metaVal: { fontSize: 12, fontWeight: "600" },
    rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
    rowLabel: { fontSize: 13, fontWeight: "700" },
    pill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
    },
    pillDot: { width: 6, height: 6, borderRadius: 3 },
    pillText: { fontSize: 11, fontWeight: "800" },
    btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
    secondaryBtn: {
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 1,
    },
    secondaryBtnText: { fontSize: 12, fontWeight: "700" },
    statsGrid: { flexDirection: "row", gap: 8 },
    statBox: {
        flex: 1,
        borderRadius: 10,
        borderWidth: 1,
        paddingVertical: 10,
        alignItems: "center",
    },
    statVal: { fontSize: 18, fontWeight: "800" },
    statLbl: { fontSize: 10, fontWeight: "700", marginTop: 2 },
    recentItem: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        gap: 8,
    },
    recentName: { fontSize: 12, fontWeight: "700" },
    recentSub: { fontSize: 11, marginTop: 1 },
});
