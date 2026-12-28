import React, { useCallback, useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    AppState,
    Image,
    Linking,
    Modal,
    Platform,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import api from "@/services/api";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { socialService } from "@/services/social.service";
import { marketingService } from "@/services/marketing.service";
import {
    cancelPendingCoexistenceSession,
    disconnectWhatsAppAccount,
    getCoexistenceStatus,
    getOAuthUrl,
    getPendingCoexistenceSession,
    getWhatsAppAccountHealth,
    getWhatsAppAccounts,
} from "@/services/communication.service";

interface ChannelStatusCard {
    key: string;
    title: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    status: "ACTIVE" | "ATTENTION" | "UNCONFIGURED";
    badgeText: string;
    metaLine?: string;
    actionLabel?: string;
    onAction?: () => void;
    secondaryLabel?: string;
    onSecondary?: () => void;
}

export default function ConnectedChannelsScreen() {
    const router = useRouter();
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [unified, setUnified] = useState<any>(null);
    const [googleStatus, setGoogleStatus] = useState<any>(null);
    const [smsStatus, setSmsStatus] = useState<any>(null);
    const [telemetry, setTelemetry] = useState<any>(null);
    const [waAccounts, setWaAccounts] = useState<any[]>([]);
    const [portalStatus, setPortalStatus] = useState<any>(null);
    const [pendingCoex, setPendingCoex] = useState<any>(null);
    const [coexHealth, setCoexHealth] = useState<any>(null);
    const [checkingCoex, setCheckingCoex] = useState(false);
    const [cancellingCoex, setCancellingCoex] = useState(false);
    const [checkingHealth, setCheckingHealth] = useState(false);

    // Baileys QR Pairing Modal State
    const [qrModalVisible, setQrModalVisible] = useState(false);
    const [pairingIntegrationId, setPairingIntegrationId] = useState<string | null>(null);
    const [pairingStatus, setPairingStatus] = useState<any>(null);
    const [startingPair, setStartingPair] = useState(false);

    const loadAll = useCallback(async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        try {
            const [uRes, gRes, sRes, tRes, waRes, pRes, coexRes] = await Promise.allSettled([
                socialService.getUnifiedStatus(),
                socialService.getGoogleStatus(),
                marketingService.getSmsStatus(),
                marketingService.getOmnichannelTelemetry(),
                getWhatsAppAccounts(),
                socialService.getPortalStatuses(),
                typeof getPendingCoexistenceSession === "function"
                    ? getPendingCoexistenceSession()
                    : Promise.resolve(null),
            ]);

            if (uRes.status === "fulfilled") setUnified(uRes.value);
            if (gRes.status === "fulfilled") setGoogleStatus(gRes.value);
            if (sRes.status === "fulfilled") setSmsStatus(sRes.value);
            if (tRes.status === "fulfilled") setTelemetry(tRes.value?.telemetry || tRes.value);
            if (waRes.status === "fulfilled") {
                const rawWa = waRes.value;
                setWaAccounts(Array.isArray(rawWa?.accounts) ? rawWa.accounts : Array.isArray(rawWa?.data) ? rawWa.data : []);
            }
            if (pRes.status === "fulfilled") setPortalStatus(pRes.value);
            if (coexRes.status === "fulfilled") {
                const rawPending = coexRes.value;
                setPendingCoex(rawPending?.session || rawPending?.data || ((rawPending?.sessionId || rawPending?._id) ? rawPending : null));
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadAll(false);
        let prev = AppState.currentState;
        const sub = AppState.addEventListener("change", (next) => {
            if (prev.match(/inactive|background/) && next === "active") {
                loadAll(true);
            }
            prev = next;
        });
        return () => sub.remove();
    }, [loadAll]);

    useEffect(() => {
        if (!qrModalVisible || !pairingIntegrationId) return;
        let cancelled = false;
        const poll = async () => {
            try {
                const res = await api.get(`/social/whatsapp/baileys/status/${encodeURIComponent(pairingIntegrationId)}`);
                if (!cancelled && res.data) {
                    setPairingStatus(res.data);
                    if (res.data.status === "ACTIVE") {
                        setTimeout(() => {
                            if (!cancelled) {
                                setQrModalVisible(false);
                                loadAll(true);
                            }
                        }, 1200);
                    }
                }
            } catch {
                // Keep polling while modal open
            }
        };
        poll();
        const timer = setInterval(poll, 3500);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [qrModalVisible, pairingIntegrationId, loadAll]);

    const openOAuthLink = async (endpoint: string, label: string) => {
        try {
            const origin = Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "https://crm.bharatproperties.co";
            const res = await api.get(endpoint, { params: { origin } });
            const url = res.data?.url || res.data?.data;
            if (typeof url === "string" && /^https?:\/\//i.test(url)) {
                await Linking.openURL(url);
            } else {
                Alert.alert(label, res.data?.error || "OAuth URL unavailable. Check server credentials.");
            }
        } catch (err: any) {
            Alert.alert(label, err?.response?.data?.error || err?.message || "Failed to initiate OAuth flow.");
        }
    };

    const handleConnectGmail = async () => {
        try {
            const res = await getOAuthUrl();
            const url = res?.data || res?.url;
            if (typeof url === "string" && /^https?:\/\//i.test(url)) {
                await Linking.openURL(url);
            } else {
                await openOAuthLink("/settings/google/auth-url", "Google Connect");
            }
        } catch {
            await openOAuthLink("/settings/google/auth-url", "Google Connect");
        }
    };

    const handleStartBaileysQr = async () => {
        setStartingPair(true);
        try {
            const res = await api.post("/social/whatsapp/baileys/start", { accountLabel: "Mobile CRM WhatsApp Web" });
            if (res.data?.integrationId) {
                setPairingIntegrationId(String(res.data.integrationId));
                setPairingStatus(null);
                setQrModalVisible(true);
            } else {
                Alert.alert("WhatsApp Web", res.data?.error || "Could not start QR pairing session.");
            }
        } catch (err: any) {
            Alert.alert("WhatsApp Web", err?.response?.data?.error || err?.message || "Could not start QR pairing.");
        } finally {
            setStartingPair(false);
        }
    };

    const handleDisconnectBaileys = async (accId: string) => {
        try {
            await api.post(`/social/whatsapp/baileys/disconnect/${encodeURIComponent(accId)}`);
            Alert.alert("Disconnected", "WhatsApp Web session disconnected cleanly.");
            loadAll(true);
        } catch (err: any) {
            Alert.alert("Disconnect Failed", err?.response?.data?.error || err?.message || "Unable to disconnect session.");
        }
    };

    const handleOpenCoexistenceConnect = async () => {
        const bridgeUrl = "https://crm.bharatproperties.co/profile";
        try {
            if (typeof WebBrowser?.openBrowserAsync === "function") {
                await WebBrowser.openBrowserAsync(bridgeUrl);
                loadAll(true);
                return;
            }
        } catch {
            // Fall through to Linking
        }
        await Linking.openURL(bridgeUrl);
    };

    const handleCheckCoexistenceStatus = async () => {
        const sessionId = pendingCoex?.sessionId || pendingCoex?._id;
        if (!sessionId) {
            loadAll(true);
            return;
        }
        setCheckingCoex(true);
        try {
            const res = await getCoexistenceStatus(String(sessionId));
            const st = res?.session?.onboardingStatus || res?.onboardingStatus;
            if (st === "ACTIVE" || st === "COMPLETED" || st === "CONNECTED") {
                Alert.alert("Coexistence Active", "WhatsApp Business App is now connected and syncing with CRM.");
            } else {
                Alert.alert(
                    "Handshake Still Pending",
                    "Please open WhatsApp Business App on your phone and tap 'Connect to the Business Platform', then check again."
                );
            }
            await loadAll(true);
        } catch (err: any) {
            Alert.alert("Check Failed", err?.response?.data?.error || err?.message || "Could not verify Coexistence session.");
        } finally {
            setCheckingCoex(false);
        }
    };

    const handleCancelPendingCoex = async () => {
        const sessionId = pendingCoex?.sessionId || pendingCoex?._id;
        if (cancellingCoex) return;
        setCancellingCoex(true);
        try {
            await cancelPendingCoexistenceSession(sessionId ? String(sessionId) : undefined);
            setPendingCoex(null);
            Alert.alert("Cancelled", "Pending handshake discarded. You can link your WhatsApp Business App anytime.");
            await loadAll(true);
        } catch (err: any) {
            Alert.alert("Cancel Failed", err?.response?.data?.error || err?.message || "Could not cancel pending session.");
        } finally {
            setCancellingCoex(false);
        }
    };

    const handleCheckCoexHealth = async (accountId: string) => {
        setCheckingHealth(true);
        try {
            const res = await getWhatsAppAccountHealth(accountId);
            const h = res?.health || res?.data || res;
            setCoexHealth(h);
            Alert.alert(
                "Coexistence Health",
                `Status: ${h?.status || "ACTIVE"}\nQuality: ${h?.qualityRating || "GREEN"}\nWebhooks: ${h?.webhookStatus || "SUBSCRIBED"}\nHistory: ${h?.coexistenceConfig?.historySyncStatus || h?.historySyncStatus || "SYNCED"}`
            );
        } catch (err: any) {
            Alert.alert("Health Check Failed", err?.response?.data?.error || err?.message || "Could not verify account health.");
        } finally {
            setCheckingHealth(false);
        }
    };

    const handleDisconnectCoex = (accountId: string) => {
        Alert.alert(
            "Disconnect WhatsApp Business App?",
            "This stops Coexistence message echoes & phone sync. Your mobile WhatsApp Business App remains unaffected.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Disconnect",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await disconnectWhatsAppAccount(accountId, "Disconnected from Mobile CRM");
                            setCoexHealth(null);
                            Alert.alert("Disconnected", "Coexistence account disconnected.");
                            loadAll(true);
                        } catch (err: any) {
                            Alert.alert("Disconnect Failed", err?.response?.data?.error || err?.message || "Unable to disconnect Coexistence.");
                        }
                    },
                },
            ]
        );
    };

    const coexAccount = waAccounts.find((a) => String(a.connectionType || "").toUpperCase() === "COEXISTENCE");
    const metaAccount = waAccounts.find(
        (a) =>
            String(a.provider || "").toUpperCase() !== "BAILEYS" &&
            String(a.connectionType || "").toUpperCase() !== "COEXISTENCE"
    );
    const baileysAccount = waAccounts.find((a) => String(a.provider || "").toUpperCase() === "BAILEYS");
    const smsBalVal =
        typeof smsStatus?.balance === "object"
            ? (smsStatus.balance?.Balance ?? smsStatus.balance?.balance ?? null)
            : smsStatus?.balance;
    const configuredPortalsCount =
        typeof portalStatus?.connectedCount === "number"
            ? portalStatus.connectedCount
            : Array.isArray(portalStatus?.portals)
                ? portalStatus.portals.filter(
                    (p: any) =>
                        p.connected ||
                        p.configured ||
                        p.isConfigured ||
                        p.status === "connected" ||
                        portalStatus?.statuses?.[p.id]?.connected ||
                        portalStatus?.statuses?.[p.id]?.configured
                ).length
                : Object.values(portalStatus?.statuses || {}).filter(
                    (s: any) => s?.connected || s?.configured || s?.status === "connected"
                ).length;

    const cards: ChannelStatusCard[] = [
        {
            key: "wa_cloud",
            title: "WhatsApp Cloud API (Official)",
            subtitle: metaAccount?.displayPhoneNumber || "Meta WABA Templates & Verified Dispatch",
            icon: "logo-whatsapp",
            color: "#16A34A",
            status: metaAccount || unified?.whatsapp?.metaConnected ? "ACTIVE" : "UNCONFIGURED",
            badgeText: metaAccount || unified?.whatsapp?.metaConnected ? "ACTIVE" : "SETUP NEEDED",
            metaLine: metaAccount
                ? `Account: ${metaAccount.accountLabel || "WABA"} · Status: ${metaAccount.status || "ACTIVE"}`
                : "Configure Meta WABA & Payment in Meta Business Suite / Web CRM",
        },
        {
            key: "wa_coexistence",
            title: "WhatsApp Business App (Coexistence)",
            subtitle: coexAccount
                ? (coexAccount.displayPhoneNumber || coexAccount.accountLabel || "Dual Phone + CRM Sync")
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? `Approve on ${pendingCoex.displayPhoneNumber || "WhatsApp Business App"}`
                    : "Keep WhatsApp Business App active alongside CRM",
            icon: "phone-portrait-outline",
            color: "#0284C7",
            status: coexAccount
                ? (coexAccount.status === "ACTIVE" && coexAccount.webhookStatus !== "ERROR" ? "ACTIVE" : "ATTENTION")
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? "ATTENTION"
                    : "UNCONFIGURED",
            badgeText: coexAccount
                ? (coexAccount.status === "ACTIVE" ? "COEXISTENCE ACTIVE" : String(coexAccount.status || "ATTENTION"))
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? "HANDSHAKE PENDING"
                    : "NOT LINKED",
            metaLine: coexAccount
                ? `Webhook: ${coexAccount.webhookStatus || "SUBSCRIBED"} · History: ${coexHealth?.historySyncStatus || coexAccount.coexistenceConfig?.historySyncStatus || "IN_PROGRESS"} · 1-to-1 & Templates${coexHealth?.qualityRating ? ` · Quality: ${coexHealth.qualityRating}` : ""}`
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? "Open WhatsApp Business App on your phone and tap 'Connect to the Business Platform' to finish handshake."
                    : "Mirrors mobile replies via echo webhooks, pauses AI on manual chat & syncs 1-to-1 history.",
            actionLabel: coexAccount
                ? (checkingHealth ? "Checking..." : "Check Health")
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? (checkingCoex ? "Checking..." : "Check Status Now")
                    : "Connect WhatsApp App",
            onAction: coexAccount
                ? () => handleCheckCoexHealth(String(coexAccount._id || coexAccount.id))
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? handleCheckCoexistenceStatus
                    : handleOpenCoexistenceConnect,
            secondaryLabel: coexAccount
                ? "Disconnect"
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? (cancellingCoex ? "Cancelling..." : "Cancel Pending")
                    : undefined,
            onSecondary: coexAccount
                ? () => handleDisconnectCoex(String(coexAccount._id || coexAccount.id))
                : pendingCoex?.onboardingStatus === "HANDSHAKE_PENDING"
                    ? handleCancelPendingCoex
                    : undefined,
        },
        {
            key: "wa_web",
            title: "WhatsApp Web (Baileys)",
            subtitle: baileysAccount?.displayPhoneNumber || "Personal Number & 418+ Group Broadcasts",
            icon: "qr-code-outline",
            color: "#10B981",
            status: baileysAccount ? "ACTIVE" : "UNCONFIGURED",
            badgeText: baileysAccount ? "PAIRED" : "NOT PAIRED",
            metaLine: baileysAccount
                ? `Session: ${baileysAccount.accountLabel || baileysAccount.displayPhoneNumber}`
                : "Scan QR to pair your WhatsApp number",
            actionLabel: startingPair ? "Starting..." : (baileysAccount ? "Re-Pair QR" : "Scan QR Code"),
            onAction: handleStartBaileysQr,
            secondaryLabel: baileysAccount?._id ? "Disconnect" : undefined,
            onSecondary: baileysAccount?._id ? () => handleDisconnectBaileys(String(baileysAccount._id)) : undefined,
        },
        {
            key: "gmail",
            title: "Email / Google Workspace",
            subtitle: googleStatus?.email || "Gmail Sync, Calendar & Google Drive Vault",
            icon: "mail-outline",
            color: "#0EA5E9",
            status: googleStatus?.connected ? "ACTIVE" : "UNCONFIGURED",
            badgeText: googleStatus?.connected ? "CONNECTED" : "DISCONNECTED",
            metaLine: googleStatus?.connected
                ? `Synced: ${googleStatus.email || "Google Account"}`
                : "Connect Google OAuth for Email & Drive",
            actionLabel: googleStatus?.connected ? "Reconnect" : "Connect Google",
            onAction: handleConnectGmail,
        },
        {
            key: "sms",
            title: "SMS Gateway (India DLT)",
            subtitle: "SMSGatewayHub Transactional & Promotional",
            icon: "chatbox-ellipses-outline",
            color: "#F59E0B",
            status: smsStatus?.success || telemetry?.smsHub?.credits != null ? "ACTIVE" : "ATTENTION",
            badgeText: smsBalVal != null ? `${smsBalVal} CREDITS` : (telemetry?.smsHub?.credits != null ? `${telemetry.smsHub.credits} CREDITS` : "CHECK CONFIG"),
            metaLine: `Sender: ${telemetry?.smsHub?.senderHeader || "BHRTPR"} · ${(telemetry?.smsHub?.templates || []).length} DLT Templates`,
        },
        {
            key: "rcs",
            title: "Google RCS Business Messaging",
            subtitle: "Gupshup Verified Rich Carousel Messaging",
            icon: "flash-outline",
            color: "#8B5CF6",
            status: telemetry?.rcsHub?.status === "ACTIVE" ? "ACTIVE" : "UNCONFIGURED",
            badgeText: telemetry?.rcsHub?.status || "UNCONFIGURED",
            metaLine: telemetry?.rcsHub?.status === "ACTIVE"
                ? "Verified brand agent ready"
                : "Gupshup RCS User ID & Agent launch pending in Web CRM",
        },
        {
            key: "meta_social",
            title: "Facebook & Instagram",
            subtitle: "Lead Ads Webhook, Page Posts, Reels & Comments",
            icon: "logo-facebook",
            color: "#2563EB",
            status: unified?.facebook?.connected ? (unified?.instagram?.connected ? "ACTIVE" : "ATTENTION") : "UNCONFIGURED",
            badgeText: unified?.facebook?.health || (unified?.facebook?.connected ? "HEALTHY" : "DISCONNECTED"),
            metaLine: unified?.facebook?.connected
                ? `FB: Connected · IG: ${unified?.instagram?.connected ? "Connected" : "Unlinked"}`
                : "Connect Meta Page & Instagram Business",
            actionLabel: unified?.facebook?.connected ? "Reconnect" : "Connect Meta",
            onAction: () => openOAuthLink("/social/facebook/auth-url", "Meta Connect"),
        },
        {
            key: "linkedin",
            title: "LinkedIn Professional Network",
            subtitle: "Company Page Broadcasts & Lead Gen",
            icon: "logo-linkedin",
            color: "#0A66C2",
            status: unified?.linkedin?.connected ? "ACTIVE" : "UNCONFIGURED",
            badgeText: unified?.linkedin?.health || (unified?.linkedin?.connected ? "CONNECTED" : "DISCONNECTED"),
            actionLabel: unified?.linkedin?.connected ? "Refresh OAuth" : "Connect LinkedIn",
            onAction: () => openOAuthLink("/marketing/linkedin/auth-url", "LinkedIn Connect"),
        },
        {
            key: "gbp",
            title: "Google Business Profile",
            subtitle: "Maps Local Posts & Verified Reviews",
            icon: "storefront-outline",
            color: "#EA4335",
            status: googleStatus?.connected ? "ATTENTION" : "UNCONFIGURED",
            badgeText: googleStatus?.connected ? "QUOTA PENDING" : "DISCONNECTED",
            metaLine: "Google Cloud GBP API access quota approval pending for instant localPosts",
        },
        {
            key: "twitter",
            title: "Twitter / X",
            subtitle: "Automated Property Tweets & Thread Alerts",
            icon: "logo-twitter",
            color: "#0F172A",
            status: unified?.twitter?.connected ? "ACTIVE" : "UNCONFIGURED",
            badgeText: unified?.twitter?.connected ? "CONNECTED" : "DISCONNECTED",
            metaLine: unified?.twitter?.connected ? "OAuth keys active" : "Configure Twitter API keys in Web CRM Settings",
        },
        {
            key: "portals",
            title: "Property Portals (11)",
            subtitle: "99acres, Magicbricks, Housing, OLX & 7 more",
            icon: "globe-outline",
            color: "#0F766E",
            status: configuredPortalsCount > 0 ? "ACTIVE" : "UNCONFIGURED",
            badgeText: `${configuredPortalsCount}/11 CONFIGURED`,
            metaLine: configuredPortalsCount > 0
                ? "Active syndication credentials synced"
                : "Configure partner API keys in Web CRM Integrations",
        },
    ];

    const badgeColors = (s: ChannelStatusCard["status"]) => {
        if (s === "ACTIVE") return { bg: "#10B98118", fg: "#059669" };
        if (s === "ATTENTION") return { bg: "#F59E0B18", fg: "#D97706" };
        return { bg: "#EF444418", fg: "#DC2626" };
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={["top", "left", "right"]}>
            <View style={[styles.header, { backgroundColor: accents.heroBg }]}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back">
                    <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={styles.headerTitle}>Connected Channels</Text>
                    <Text style={styles.headerSub}>Omnichannel Health, OAuth & WhatsApp QR</Text>
                </View>
                <TouchableOpacity onPress={() => loadAll(true)} style={styles.backBtn} accessibilityLabel="Refresh channels">
                    <Ionicons name="refresh-outline" size={20} color="#FFFFFF" />
                </TouchableOpacity>
            </View>

            <ScrollView
                contentContainerStyle={styles.scroll}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll(true)} tintColor={accents.primary} />}
            >
                {loading ? (
                    <ActivityIndicator size="large" color={accents.primary} style={{ marginTop: 40 }} />
                ) : (
                    cards.map((c) => {
                        const bc = badgeColors(c.status);
                        return (
                            <View
                                key={c.key}
                                style={[
                                    styles.card,
                                    {
                                        backgroundColor: theme.card,
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <View style={styles.cardTop}>
                                    <View style={[styles.iconBox, { backgroundColor: c.color + "15" }]}>
                                        <Ionicons name={c.icon} size={20} color={c.color} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.cardTitle, { color: theme.text }]}>{c.title}</Text>
                                        <Text style={[styles.cardSub, { color: theme.textSecondary }]}>{c.subtitle}</Text>
                                    </View>
                                    <View style={[styles.badge, { backgroundColor: bc.bg }]}>
                                        <Text style={[styles.badgeText, { color: bc.fg }]}>{c.badgeText}</Text>
                                    </View>
                                </View>
                                {c.metaLine ? (
                                    <Text style={[styles.metaLine, { color: theme.textMuted }]}>{c.metaLine}</Text>
                                ) : null}
                                {(c.onAction || c.onSecondary) && (
                                    <View style={styles.btnRow}>
                                        {c.onAction && c.actionLabel ? (
                                            <TouchableOpacity
                                                onPress={c.onAction}
                                                style={[styles.actionBtn, { backgroundColor: accents.primary }]}
                                            >
                                                <Text style={styles.actionBtnText}>{c.actionLabel}</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                        {c.onSecondary && c.secondaryLabel ? (
                                            <TouchableOpacity
                                                onPress={c.onSecondary}
                                                style={[styles.actionBtn, { backgroundColor: isDark ? "#3F1D2B" : "#FEE2E2" }]}
                                            >
                                                <Text style={[styles.actionBtnText, { color: "#DC2626" }]}>{c.secondaryLabel}</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                )}
                            </View>
                        );
                    })
                )}
            </ScrollView>

            <Modal visible={qrModalVisible} transparent animationType="slide" onRequestClose={() => setQrModalVisible(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.qrSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                            <Text style={[styles.qrTitle, { color: theme.text }]}>Pair WhatsApp Web</Text>
                            <TouchableOpacity onPress={() => setQrModalVisible(false)}>
                                <Ionicons name="close" size={24} color={theme.textMuted} />
                            </TouchableOpacity>
                        </View>
                        <Text style={{ color: theme.textSecondary, fontSize: 12, textAlign: "center", marginTop: 6 }}>
                            Open WhatsApp on your phone → Linked Devices → Link a Device
                        </Text>

                        <View style={styles.qrFrame}>
                            {pairingStatus?.status === "ACTIVE" ? (
                                <View style={{ alignItems: "center", gap: 8 }}>
                                    <Ionicons name="checkmark-circle" size={64} color="#10B981" />
                                    <Text style={{ color: "#059669", fontWeight: "800", fontSize: 15 }}>Connected Successfully!</Text>
                                </View>
                            ) : pairingStatus?.qrDataUrl ? (
                                <Image source={{ uri: pairingStatus.qrDataUrl }} style={{ width: 220, height: 220 }} resizeMode="contain" />
                            ) : (
                                <View style={{ alignItems: "center", gap: 10 }}>
                                    <ActivityIndicator size="large" color={accents.primary} />
                                    <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                                        {pairingStatus?.error || "Generating secure QR code..."}
                                    </Text>
                                </View>
                            )}
                        </View>
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 14, gap: 12 },
    backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" },
    headerTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" },
    headerSub: { color: "#CBD5E1", fontSize: 11.5, fontWeight: "600", marginTop: 2 },
    scroll: { padding: 14, paddingBottom: 60, gap: 10 },
    card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 8 },
    cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
    iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
    cardTitle: { fontSize: 14.5, fontWeight: "800" },
    cardSub: { fontSize: 11.5, fontWeight: "600", marginTop: 2 },
    badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    badgeText: { fontSize: 10, fontWeight: "800" },
    metaLine: { fontSize: 12, fontWeight: "600" },
    btnRow: { flexDirection: "row", gap: 8, marginTop: 4 },
    actionBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
    actionBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(11,30,61,0.65)", justifyContent: "center", padding: 20 },
    qrSheet: { borderRadius: 24, borderWidth: 1, padding: 20, alignItems: "center" },
    qrTitle: { fontSize: 18, fontWeight: "900" },
    qrFrame: { width: 240, height: 240, marginTop: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderRadius: 16, padding: 10 },
});
