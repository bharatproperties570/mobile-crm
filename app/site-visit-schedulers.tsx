import React, { useCallback, useEffect, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Linking,
    RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useTheme } from "@/context/ThemeContext";
import { getSiteVisitSchedulers } from "@/services/activities.service";
import { shareContent } from "@/utils/share";

const PUBLIC_WEB_ORIGIN = "https://crm.bharatproperties.co";

export default function SiteVisitSchedulersScreen() {
    const router = useRouter();
    const { theme } = useTheme();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [forms, setForms] = useState<any[]>([]);
    const [error, setError] = useState<string | null>(null);

    const fetchSchedulers = useCallback(async (isRefresh = false) => {
        try {
            if (isRefresh) setRefreshing(true);
            else setLoading(true);
            setError(null);
            const list = await getSiteVisitSchedulers();
            setForms(Array.isArray(list) ? list : []);
        } catch (err: any) {
            setError(err?.response?.data?.error || err?.message || "Failed to load site visit booking forms.");
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchSchedulers();
    }, [fetchSchedulers]);

    const handleCopyLink = async (form: any, smart = false) => {
        const url = `${PUBLIC_WEB_ORIGIN}/public/form/${form.slug}${smart ? "?ref={{1}}" : ""}`;
        await Clipboard.setStringAsync(url);
        Alert.alert(
            smart ? "WhatsApp Smart Link Copied" : "Scheduler Link Copied",
            url
        );
    };

    const handleShareForm = async (form: any) => {
        const url = `${PUBLIC_WEB_ORIGIN}/public/form/${form.slug}`;
        await shareContent({
            title: form.name || "Book Your Site Visit",
            message: `Schedule your property tour with Bharat Properties:\n${url}`,
            url,
        });
    };

    const handleOpenPreview = (form: any) => {
        const url = `${PUBLIC_WEB_ORIGIN}/public/form/${form.slug}`;
        Linking.openURL(url).catch(() => Alert.alert("Error", "Could not open public form link."));
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={["top", "left", "right"]}>
            <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back">
                    <Ionicons name="arrow-back" size={22} color={theme.text} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={[styles.title, { color: theme.text }]}>Site Visit Schedulers</Text>
                    <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                        Share public booking links & WhatsApp schedulers
                    </Text>
                </View>
                <TouchableOpacity onPress={() => fetchSchedulers(true)} style={styles.backBtn} accessibilityLabel="Refresh schedulers">
                    <Ionicons name="refresh-outline" size={20} color={theme.primary} />
                </TouchableOpacity>
            </View>

            {loading ? (
                <View style={styles.center}>
                    <ActivityIndicator size="large" color={theme.primary} />
                    <Text style={{ marginTop: 10, color: theme.textMuted, fontWeight: "600" }}>
                        Loading site visit schedulers...
                    </Text>
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={styles.listContent}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchSchedulers(true)} />}
                >
                    {error ? (
                        <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Ionicons name="alert-circle-outline" size={34} color="#EF4444" />
                            <Text style={[styles.emptyTitle, { color: theme.text }]}>Could Not Load Forms</Text>
                            <Text style={[styles.emptySub, { color: theme.textMuted }]}>{error}</Text>
                        </View>
                    ) : forms.length === 0 ? (
                        <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Ionicons name="calendar-outline" size={36} color="#EC4899" />
                            <Text style={[styles.emptyTitle, { color: theme.text }]}>No Site Visit Schedulers Found</Text>
                            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                                Create booking forms from Web CRM Settings → Site Visit Scheduling to share them here.
                            </Text>
                        </View>
                    ) : (
                        forms.map((form: any) => {
                            const active = form.isActive !== false;
                            const views = Number(form.analytics?.views || 0);
                            const subs = Number(form.analytics?.submissions || 0);
                            return (
                                <View
                                    key={form._id || form.slug}
                                    style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
                                >
                                    <View style={styles.cardTop}>
                                        <View style={[styles.statusBadge, { backgroundColor: active ? "rgba(236,72,153,0.12)" : "rgba(100,116,139,0.14)" }]}>
                                            <Text style={{ fontSize: 10, fontWeight: "800", color: active ? "#EC4899" : theme.textMuted }}>
                                                {active ? "ACTIVE" : "DRAFT"}
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.textMuted }}>
                                            {views} views • {subs} bookings
                                        </Text>
                                    </View>

                                    <Text style={[styles.cardTitle, { color: theme.text }]}>{form.name || "Site Visit Form"}</Text>
                                    {form.description ? (
                                        <Text style={[styles.cardDesc, { color: theme.textSecondary }]} numberOfLines={2}>
                                            {form.description}
                                        </Text>
                                    ) : null}

                                    <View style={styles.slugBox}>
                                        <Ionicons name="link-outline" size={14} color="#EC4899" />
                                        <Text style={styles.slugText} numberOfLines={1}>
                                            /public/form/{form.slug}
                                        </Text>
                                    </View>

                                    <View style={styles.actionRow}>
                                        <TouchableOpacity
                                            onPress={() => handleCopyLink(form, false)}
                                            style={[styles.actionBtn, { borderColor: theme.border }]}
                                        >
                                            <Ionicons name="copy-outline" size={15} color={theme.text} />
                                            <Text style={[styles.actionText, { color: theme.text }]}>Copy Link</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => handleCopyLink(form, true)}
                                            style={[styles.actionBtn, { borderColor: "rgba(202,138,4,0.3)", backgroundColor: "rgba(234,179,8,0.08)" }]}
                                        >
                                            <Ionicons name="logo-whatsapp" size={15} color="#CA8A04" />
                                            <Text style={[styles.actionText, { color: "#CA8A04" }]}>WA Smart</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => handleShareForm(form)}
                                            style={[styles.actionBtn, { backgroundColor: "#EC4899", borderColor: "#EC4899" }]}
                                        >
                                            <Ionicons name="share-social-outline" size={15} color="#FFFFFF" />
                                            <Text style={[styles.actionText, { color: "#FFFFFF" }]}>Share</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => handleOpenPreview(form)}
                                            style={[styles.iconOnlyBtn, { borderColor: theme.border }]}
                                            accessibilityLabel="Open public form preview"
                                        >
                                            <Ionicons name="open-outline" size={16} color={theme.primary} />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            );
                        })
                    )}
                </ScrollView>
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderBottomWidth: 1,
        gap: 10,
    },
    backBtn: { width: 36, height: 36, borderRadius: 10, justifyContent: "center", alignItems: "center" },
    title: { fontSize: 18, fontWeight: "800" },
    subtitle: { fontSize: 12, fontWeight: "500", marginTop: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
    listContent: { padding: 16, gap: 14 },
    card: { borderRadius: 16, borderWidth: 1, padding: 16 },
    cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
    statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    cardTitle: { fontSize: 16, fontWeight: "800" },
    cardDesc: { fontSize: 13, marginTop: 4, lineHeight: 18 },
    slugBox: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 10,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: "rgba(236, 72, 153, 0.08)",
    },
    slugText: { fontSize: 12, fontWeight: "700", color: "#EC4899", flex: 1 },
    actionRow: { flexDirection: "row", gap: 8, marginTop: 14, alignItems: "center" },
    actionBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
    },
    actionText: { fontSize: 12, fontWeight: "700" },
    iconOnlyBtn: {
        width: 38,
        height: 36,
        borderRadius: 10,
        borderWidth: 1,
        justifyContent: "center",
        alignItems: "center",
    },
    emptyCard: { borderRadius: 16, borderWidth: 1, padding: 28, alignItems: "center" },
    emptyTitle: { fontSize: 16, fontWeight: "800", marginTop: 10 },
    emptySub: { fontSize: 13, textAlign: "center", marginTop: 6, lineHeight: 19 },
});
