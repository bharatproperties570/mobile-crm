import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    Switch,
    Image,
    ActivityIndicator,
    Alert,
    Modal,
    Platform,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import OptimizedImage from "@/components/common/OptimizedImage";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";
import { getDealById } from "@/services/deals.service";
import { getProjectById } from "@/services/projects.service";
import { marketingService } from "@/services/marketing.service";
import {
    socialService,
    SocialCopyTone,
    SocialPlatformKey,
    SocialPostFormat,
    SocialPrivacyGuard,
} from "@/services/social.service";
import { useLookup } from "@/context/LookupContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { isFloorScopedDeal, extractScopedFloorMedia } from "@/utils/floorScope";

interface PlatformDef {
    key: SocialPlatformKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    supportsFormats: SocialPostFormat[];
}

const PLATFORMS: PlatformDef[] = [
    { key: "facebook", label: "Facebook", icon: "logo-facebook", color: "#1877F2", supportsFormats: ["post", "story", "reel"] },
    { key: "instagram", label: "Instagram", icon: "logo-instagram", color: "#E4405F", supportsFormats: ["post", "story", "reel"] },
    { key: "linkedin", label: "LinkedIn", icon: "logo-linkedin", color: "#0A66C2", supportsFormats: ["post"] },
    { key: "google_business", label: "Google Business", icon: "storefront-outline", color: "#16A34A", supportsFormats: ["post"] },
    { key: "youtube", label: "YouTube", icon: "logo-youtube", color: "#FF0000", supportsFormats: ["post", "reel"] },
    { key: "twitter", label: "Twitter / X", icon: "logo-twitter", color: "#0F172A", supportsFormats: ["post"] },
];

const TONES: { key: SocialCopyTone; label: string }[] = [
    { key: "urgent", label: "Urgent (Hinglish)" },
    { key: "luxury", label: "Luxury" },
    { key: "investor", label: "Investor" },
    { key: "short_hook", label: "Short Hook" },
];

const FORMAT_LABELS: Record<SocialPostFormat, string> = {
    post: "Feed Post",
    story: "Story",
    reel: "Reel / Short",
};

const DEFAULT_INDIAN_PORTALS = [
    { id: "99acres", name: "99acres", category: "National Portal" },
    { id: "magicbricks", name: "Magicbricks", category: "National Portal" },
    { id: "housing", name: "Housing.com", category: "National Portal" },
    { id: "commonfloor", name: "CommonFloor", category: "Aggregator" },
    { id: "makaan", name: "Makaan.com", category: "National Portal" },
    { id: "olx", name: "OLX Homes", category: "Classifieds" },
    { id: "quikr", name: "QuikrHomes", category: "Classifieds" },
    { id: "proptiger", name: "PropTiger", category: "Advisory" },
    { id: "sulekha", name: "Sulekha Property", category: "Local Listings" },
    { id: "propertyguide", name: "PropertyGuide", category: "Regional" },
    { id: "squareyards", name: "SquareYards", category: "Enterprise" },
];

const SCHEDULE_PRESETS = [
    { label: "In 2 Hours", hours: 2 },
    { label: "Tonight 8 PM", preset: "tonight" as const },
    { label: "Tomorrow 10 AM", preset: "tomorrow" as const },
];

export default function PromoteStudioScreen() {
    const params = useLocalSearchParams<{
        dealId?: string;
        projectId?: string;
        id?: string;
        type?: string;
    }>();
    const router = useRouter();
    const ft = useFormTheme();
    const { getLookupValue } = useLookup();

    const entityType: "Deal" | "Project" =
        params.projectId || String(params.type || "").toLowerCase() === "project" ? "Project" : "Deal";
    const entityId = String(params.dealId || params.projectId || params.id || "").trim();

    const [loading, setLoading] = useState(true);
    const [entity, setEntity] = useState<any>(null);
    const [studioMode, setStudioMode] = useState<"social" | "portals">("social");

    // Platform statuses
    const [fbStatus, setFbStatus] = useState<any>(null);
    const [liStatus, setLiStatus] = useState<any>(null);
    const [googleStatus, setGoogleStatus] = useState<any>(null);
    const [unifiedStatus, setUnifiedStatus] = useState<any>(null);

    // Social Composer State
    const [platform, setPlatform] = useState<SocialPlatformKey>("facebook");
    const [format, setFormat] = useState<SocialPostFormat>("post");
    const [tone, setTone] = useState<SocialCopyTone>("urgent");
    const [caption, setCaption] = useState("");
    const [generatingCopy, setGeneratingCopy] = useState(false);
    const [mediaUrl, setMediaUrl] = useState("");
    const [mediaKind, setMediaKind] = useState<"image" | "video">("image");
    const [uploadingMedia, setUploadingMedia] = useState(false);
    const [generatingVisual, setGeneratingVisual] = useState(false);
    const [publishing, setPublishing] = useState(false);

    // Anti-Poaching Privacy Guard
    const [privacy, setPrivacy] = useState<SocialPrivacyGuard>({
        hideUnitNo: entityType === "Deal",
        hideLocation: false,
        priceOnRequest: false,
    });

    // Scheduling
    const [scheduleEnabled, setScheduleEnabled] = useState(false);
    const [scheduledIso, setScheduledIso] = useState<string>(() => {
        const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
        return d.toISOString();
    });
    const [scheduleLabel, setScheduleLabel] = useState("In 2 Hours");

    // Portals Syndication State
    const [portals, setPortals] = useState<any[]>(DEFAULT_INDIAN_PORTALS);
    const [portalStatuses, setPortalStatuses] = useState<Record<string, any>>({});
    const [selectedPortals, setSelectedPortals] = useState<string[]>([]);
    const [syndicating, setSyndicating] = useState(false);
    const [previewModal, setPreviewModal] = useState<{ visible: boolean; payload: any }>({
        visible: false,
        payload: null,
    });

    const loadAll = useCallback(async () => {
        if (!entityId) {
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const [entityRes, fbRes, liRes, gRes, uRes, portalsRes] = await Promise.all([
                entityType === "Project"
                    ? getProjectById(entityId).catch(() => null)
                    : getDealById(entityId).catch(() => null),
                socialService.getFacebookStatus(),
                socialService.getLinkedInStatus(),
                socialService.getGoogleStatus(),
                socialService.getUnifiedStatus(),
                socialService.getPortalStatuses(),
            ]);

            const rec = entityRes?.data?.data || entityRes?.data || entityRes?.record || entityRes;
            setEntity(rec);

            const scopedFloorMedia = isFloorScopedDeal(rec) ? extractScopedFloorMedia(rec, rec?.inventoryId) : { primaryImage: "" };
            const defaultImg =
                scopedFloorMedia.primaryImage ||
                rec?.websiteMetadata?.featuredImage ||
                rec?.projectImages?.[0]?.url ||
                rec?.inventoryImages?.[0]?.url ||
                rec?.inventoryId?.inventoryImages?.[0]?.url ||
                "";
            if (defaultImg) {
                setMediaUrl(String(defaultImg));
                setMediaKind("image");
            }

            setFbStatus(fbRes);
            setLiStatus(liRes);
            setGoogleStatus(gRes);
            setUnifiedStatus(uRes);

            if (Array.isArray(portalsRes?.portals) && portalsRes.portals.length > 0) {
                setPortals(portalsRes.portals);
            }
            const pMap = portalsRes?.statuses || {};
            setPortalStatuses(pMap);
            const initiallyConnected = DEFAULT_INDIAN_PORTALS.filter(
                (p) => pMap?.[p.id]?.connected || pMap?.[p.id]?.enabled
            ).map((p) => p.id);
            if (initiallyConnected.length > 0) setSelectedPortals(initiallyConnected);
        } catch (err) {
            console.error("[PromoteStudio] Load error:", err);
        } finally {
            setLoading(false);
        }
    }, [entityId, entityType]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const currentPlatformDef = useMemo(
        () => PLATFORMS.find((p) => p.key === platform) || PLATFORMS[0],
        [platform]
    );

    useEffect(() => {
        if (!currentPlatformDef.supportsFormats.includes(format)) {
            setFormat("post");
        }
    }, [currentPlatformDef, format]);

    const getPlatformHealth = (key: SocialPlatformKey): { connected: boolean; detail: string } => {
        if (key === "facebook") {
            const c = Boolean(fbStatus?.facebook?.connected);
            return {
                connected: c,
                detail: c ? fbStatus?.facebook?.pageName || "Page Connected" : "Not Connected",
            };
        }
        if (key === "instagram") {
            const c = Boolean(fbStatus?.instagram?.connected);
            return {
                connected: c,
                detail: c ? `@${fbStatus?.instagram?.igUsername || "IG Business"}` : "Not Connected",
            };
        }
        if (key === "linkedin") {
            const c = Boolean(liStatus?.connected);
            return {
                connected: c,
                detail: c ? "LinkedIn Active" : "Not Connected",
            };
        }
        if (key === "youtube") {
            const c = Boolean(
                googleStatus?.services?.youtube ||
                googleStatus?.youtubeConnected ||
                unifiedStatus?.youtube?.connected
            );
            return {
                connected: c,
                detail: c ? "YouTube Channel" : "Requires YouTube Scope",
            };
        }
        if (key === "google_business") {
            const c = Boolean(
                googleStatus?.services?.business ||
                googleStatus?.gbpConnected ||
                unifiedStatus?.googleBusiness?.connected
            );
            return {
                connected: c,
                detail: c ? "GBP Location" : "Requires GBP Scope",
            };
        }
        const tw = Boolean(unifiedStatus?.twitter?.connected || unifiedStatus?.x?.connected);
        return {
            connected: tw,
            detail: tw ? "X Connected" : "API Config",
        };
    };

    const entityTitle = useMemo(() => {
        if (!entity) return entityType === "Project" ? "Project" : "Deal";
        if (entityType === "Project") return resolveDisplayValue(entity.name, { fallback: "Project" });
        const proj = resolveDisplayValue(entity.projectName || entity.projectId, { getLookupValue, fallback: "" });
        const unit = resolveDisplayValue(entity.unitNo || entity.unitNumber, { getLookupValue, fallback: "" });
        const floor = isFloorScopedDeal(entity) && entity.floor ? String(entity.floor).trim() : "";
        return [proj, unit ? `#${unit}` : "", floor].filter(Boolean).join(" ") || entity.dealId || "Deal";
    }, [entity, entityType, getLookupValue]);

    const handleGenerateCopy = async () => {
        if (!entityId) return;
        setGeneratingCopy(true);
        try {
            const res = await socialService.generateSocialCopy({
                dealId: entityId,
                platform,
                tone,
                format,
            });
            if (res?.content) {
                setCaption(String(res.content));
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } else {
                Alert.alert("AI Copywriter", res?.error || "Could not generate caption.");
            }
        } catch (err: any) {
            Alert.alert("AI Copywriter", err?.response?.data?.error || err?.message || "Generation failed.");
        } finally {
            setGeneratingCopy(false);
        }
    };

    const handlePickMedia = async () => {
        try {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (perm.status !== "granted") {
                Alert.alert("Permission Needed", "Allow gallery access to upload promotional media.");
                return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: platform === "youtube" || format === "reel" ? ["images", "videos"] : ["images"],
                quality: 0.85,
            });
            if (res.canceled || !res.assets?.[0]) return;
            const picked = res.assets[0];
            const isVideoAsset =
                picked.type === "video" ||
                String(picked.mimeType || "").startsWith("video/") ||
                /\.(mp4|mov|m4v|webm|avi)$/i.test(String(picked.fileName || picked.uri || ""));
            setUploadingMedia(true);
            const uploadRes = await socialService.uploadMediaAsset(picked);
            const uploadedUrl = uploadRes?.url || uploadRes?.downloadUrl || uploadRes?.data?.url;
            if (uploadedUrl) {
                setMediaUrl(String(uploadedUrl));
                setMediaKind(isVideoAsset ? "video" : "image");
                Toast.show({ type: "success", text1: "Media Uploaded", text2: isVideoAsset ? "Video ready for publishing." : "Ready for social publishing." });
            } else {
                Alert.alert("Upload Failed", uploadRes?.error || "Server did not return a media URL.");
            }
        } catch (err: any) {
            Alert.alert("Upload Failed", err?.response?.data?.error || err?.message || "Unable to upload media.");
        } finally {
            setUploadingMedia(false);
        }
    };

    const handleGenerateVisual = async () => {
        if (!entityId) return;
        setGeneratingVisual(true);
        try {
            const res = await marketingService.generateDesignerMedia({
                dealId: entityId,
                entityType,
                type: "image",
                format: format === "story" || format === "reel" ? "vertical" : "square",
            });
            if (res?.url) {
                setMediaUrl(String(res.url));
                setMediaKind("image");
                Toast.show({ type: "success", text1: "AI Poster Ready", text2: "Branded creative attached." });
            } else {
                Alert.alert("Visual Studio", res?.error || "Could not generate visual.");
            }
        } catch (err: any) {
            Alert.alert("Visual Studio", err?.response?.data?.error || "Visual generation error.");
        } finally {
            setGeneratingVisual(false);
        }
    };

    const selectSchedulePreset = (preset: { label: string; hours?: number; preset?: "tonight" | "tomorrow" }) => {
        const d = new Date();
        if (preset.hours) {
            d.setHours(d.getHours() + preset.hours);
        } else if (preset.preset === "tonight") {
            d.setHours(20, 0, 0, 0);
            if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
        } else {
            d.setDate(d.getDate() + 1);
            d.setHours(10, 0, 0, 0);
        }
        setScheduledIso(d.toISOString());
        setScheduleLabel(preset.label);
    };

    const handlePublishSocial = async () => {
        if (!caption.trim()) {
            Alert.alert("Caption Required", "Write or generate your social post caption before publishing.");
            return;
        }
        if ((platform === "instagram" || platform === "youtube") && !mediaUrl) {
            Alert.alert("Media Required", `${currentPlatformDef.label} requires an attached image or poster URL.`);
            return;
        }
        if (platform === "twitter" && caption.length > 280) {
            Alert.alert("Character Limit", "Twitter / X posts must be 280 characters or fewer (try Short Hook tone).");
            return;
        }

        setPublishing(true);
        try {
            const res = await socialService.publishPost({
                platform,
                text: caption.trim(),
                imageUrl: mediaKind === "image" && mediaUrl ? mediaUrl : undefined,
                videoUrl: mediaKind === "video" && mediaUrl ? mediaUrl : undefined,
                format,
                entityId: entityId || undefined,
                entityType,
                scheduledTime: scheduleEnabled ? scheduledIso : undefined,
                privacy,
            });

            if (res?.success) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                Alert.alert(
                    scheduleEnabled ? "Post Scheduled" : "Published!",
                    res?.scheduled
                        ? `Scheduled to ${currentPlatformDef.label} for ${new Date(scheduledIso).toLocaleString()}.`
                        : `Successfully published to ${currentPlatformDef.label}.`,
                    [{ text: "Done", onPress: () => (router.canGoBack() ? router.back() : router.replace("/(tabs)")) }]
                );
            } else if (res?.reconnectRequired) {
                Alert.alert(
                    "Reconnect Account",
                    res?.error || "Platform account requires reconnection.",
                    [
                        { text: "Cancel", style: "cancel" },
                        { text: "Open Channels", onPress: () => router.push("/connected-channels" as any) },
                    ]
                );
            } else {
                Alert.alert(
                    "Publish Failed",
                    res?.error || "Could not publish to selected social platform."
                );
            }
        } finally {
            setPublishing(false);
        }
    };

    const togglePortal = (portalId: string) => {
        setSelectedPortals((prev) =>
            prev.includes(portalId) ? prev.filter((p) => p !== portalId) : [...prev, portalId]
        );
    };

    const handlePortalSyndicate = async (previewOnly: boolean) => {
        if (selectedPortals.length === 0 && !previewOnly) {
            Alert.alert("Select Portals", "Choose at least one property portal to syndicate.");
            return;
        }
        setSyndicating(true);
        try {
            const res = await socialService.syndicateToPortals({
                id: entityId,
                type: entityType === "Project" ? "project" : "deal",
                portalIds: selectedPortals.length > 0 ? selectedPortals : ["99acres"],
                privacy,
                preview: previewOnly,
            });
            if (previewOnly) {
                setPreviewModal({ visible: true, payload: res?.previewData || res });
            } else if (res?.success) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                Alert.alert("Syndication Queued", res?.message || `Submitted to ${selectedPortals.length} portal(s).`);
            } else {
                Alert.alert("Syndication Error", res?.error || "Could not syndicate listing.");
            }
        } catch (err: any) {
            Alert.alert("Syndication Error", err?.response?.data?.error || err?.message || "Syndication failed.");
        } finally {
            setSyndicating(false);
        }
    };

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlue} />
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Promote Studio"
                subtitle={entityTitle}
                badgeLabel={entityType.toUpperCase()}
                badgeColor={studioMode === "social" ? "#7C3AED" : "#0EA5E9"}
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
            />

            {/* Mode Switcher */}
            <View style={[styles.modeBar, { backgroundColor: ft.cardBg, borderBottomColor: ft.cardBorder }]}>
                {(
                    [
                        { key: "social", label: "Social Media (6)", icon: "share-social-outline" },
                        { key: "portals", label: "11 Portals Syndication", icon: "globe-outline" },
                    ] as const
                ).map((m) => {
                    const active = studioMode === m.key;
                    return (
                        <TouchableOpacity
                            key={m.key}
                            onPress={() => setStudioMode(m.key)}
                            style={[
                                styles.modeTab,
                                active && { backgroundColor: "#7C3AED18", borderColor: "#7C3AED" },
                            ]}
                            activeOpacity={0.8}
                        >
                            <Ionicons name={m.icon} size={15} color={active ? "#7C3AED" : ft.mutedText} />
                            <Text style={[styles.modeTabText, { color: active ? "#7C3AED" : ft.secondaryText }]}>
                                {m.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 120 }]} showsVerticalScrollIndicator={false}>
                {/* Anti-Poaching Privacy Guard (shared across Social & Portals) */}
                <FormCard>
                    <FormSectionHeader title="Anti-Poaching Privacy Guard" icon="shield-checkmark-outline" color="#10B981" />
                    <View style={styles.switchRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.switchLabel, { color: ft.primaryText }]}>Hide Unit / Plot Number</Text>
                            <Text style={[styles.switchHint, { color: ft.mutedText }]}>Masks exact unit ID to prevent direct owner poaching</Text>
                        </View>
                        <Switch
                            value={privacy.hideUnitNo}
                            onValueChange={(v) => setPrivacy((p) => ({ ...p, hideUnitNo: v }))}
                            trackColor={{ false: "#64748B", true: "#10B981" }}
                        />
                    </View>
                    <View style={[styles.divider, { backgroundColor: ft.cardBorder }]} />
                    <View style={styles.switchRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.switchLabel, { color: ft.primaryText }]}>Hide Exact Block / Street</Text>
                            <Text style={[styles.switchHint, { color: ft.mutedText }]}>Shows broader city/sector only</Text>
                        </View>
                        <Switch
                            value={privacy.hideLocation}
                            onValueChange={(v) => setPrivacy((p) => ({ ...p, hideLocation: v }))}
                            trackColor={{ false: "#64748B", true: "#10B981" }}
                        />
                    </View>
                    <View style={[styles.divider, { backgroundColor: ft.cardBorder }]} />
                    <View style={styles.switchRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.switchLabel, { color: ft.primaryText }]}>Price on Request</Text>
                            <Text style={[styles.switchHint, { color: ft.mutedText }]}>Replaces asking price with inquiry CTA</Text>
                        </View>
                        <Switch
                            value={privacy.priceOnRequest}
                            onValueChange={(v) => setPrivacy((p) => ({ ...p, priceOnRequest: v }))}
                            trackColor={{ false: "#64748B", true: "#10B981" }}
                        />
                    </View>
                </FormCard>

                {studioMode === "social" ? (
                    <>
                        {/* Platform Selector */}
                        <FormCard>
                            <FormSectionHeader title="Select Social Platform" icon="megaphone-outline" color="#7C3AED" />
                            <View style={styles.platformGrid}>
                                {PLATFORMS.map((p) => {
                                    const selected = platform === p.key;
                                    const health = getPlatformHealth(p.key);
                                    return (
                                        <TouchableOpacity
                                            key={p.key}
                                            onPress={() => setPlatform(p.key)}
                                            style={[
                                                styles.platformCard,
                                                {
                                                    backgroundColor: selected ? `${p.color}14` : ft.subBoxBg,
                                                    borderColor: selected ? p.color : ft.cardBorder,
                                                },
                                            ]}
                                            activeOpacity={0.8}
                                        >
                                            <View style={styles.platformTop}>
                                                <Ionicons name={p.icon} size={20} color={p.color} />
                                                <View
                                                    style={[
                                                        styles.healthDot,
                                                        { backgroundColor: health.connected ? "#10B981" : "#F59E0B" },
                                                    ]}
                                                />
                                            </View>
                                            <Text style={[styles.platformName, { color: ft.primaryText }]} numberOfLines={1}>
                                                {p.label}
                                            </Text>
                                            <Text style={[styles.platformHealthText, { color: ft.mutedText }]} numberOfLines={1}>
                                                {health.detail}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            {currentPlatformDef.supportsFormats.length > 1 && (
                                <View style={styles.formatRow}>
                                    {currentPlatformDef.supportsFormats.map((fmt) => {
                                        const active = format === fmt;
                                        return (
                                            <TouchableOpacity
                                                key={fmt}
                                                onPress={() => setFormat(fmt)}
                                                style={[
                                                    styles.formatChip,
                                                    {
                                                        backgroundColor: active ? "#7C3AED" : ft.subBoxBg,
                                                        borderColor: active ? "#7C3AED" : ft.cardBorder,
                                                    },
                                                ]}
                                            >
                                                <Text style={[styles.formatChipText, { color: active ? "#FFF" : ft.secondaryText }]}>
                                                    {FORMAT_LABELS[fmt]}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            )}
                        </FormCard>

                        {/* AI Copywriter & Caption */}
                        <FormCard>
                            <FormSectionHeader
                                title="AI Copywriter & Caption"
                                icon="sparkles-outline"
                                color="#2563EB"
                                rightElement={
                                    <TouchableOpacity
                                        onPress={handleGenerateCopy}
                                        disabled={generatingCopy}
                                        style={styles.aiGenerateBtn}
                                    >
                                        {generatingCopy ? (
                                            <ActivityIndicator size="small" color="#FFF" />
                                        ) : (
                                            <>
                                                <Ionicons name="sparkles" size={13} color="#FFF" />
                                                <Text style={styles.aiGenerateText}>Generate</Text>
                                            </>
                                        )}
                                    </TouchableOpacity>
                                }
                            />

                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toneRow}>
                                {TONES.map((t) => {
                                    const active = tone === t.key;
                                    return (
                                        <TouchableOpacity
                                            key={t.key}
                                            onPress={() => setTone(t.key)}
                                            style={[
                                                styles.toneChip,
                                                {
                                                    backgroundColor: active ? "#2563EB" : ft.subBoxBg,
                                                    borderColor: active ? "#2563EB" : ft.cardBorder,
                                                },
                                            ]}
                                        >
                                            <Text style={[styles.toneText, { color: active ? "#FFF" : ft.secondaryText }]}>
                                                {t.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            <TextInput
                                style={[
                                    styles.captionInput,
                                    {
                                        color: ft.primaryText,
                                        backgroundColor: ft.subBoxBg,
                                        borderColor: ft.cardBorder,
                                    },
                                ]}
                                placeholder={`Write or AI-generate your ${currentPlatformDef.label} caption...`}
                                placeholderTextColor={ft.mutedText}
                                value={caption}
                                onChangeText={setCaption}
                                multiline
                                textAlignVertical="top"
                            />

                            <View style={styles.captionFooter}>
                                <Text
                                    style={[
                                        styles.charCount,
                                        {
                                            color: platform === "twitter" && caption.length > 280 ? "#EF4444" : ft.mutedText,
                                        },
                                    ]}
                                >
                                    {caption.length} chars{platform === "twitter" ? " / 280 max" : ""}
                                </Text>
                                {Boolean(caption.trim()) && (
                                    <TouchableOpacity
                                        onPress={async () => {
                                            await Clipboard.setStringAsync(caption);
                                            Toast.show({ type: "success", text1: "Copied to clipboard" });
                                        }}
                                        style={styles.copyBtn}
                                    >
                                        <Ionicons name="copy-outline" size={14} color="#2563EB" />
                                        <Text style={styles.copyBtnText}>Copy</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        </FormCard>

                        {/* Visual Creative */}
                        <FormCard>
                            <FormSectionHeader title="Creative Asset" icon="image-outline" color="#EC4899" />
                            {mediaUrl ? (
                                <View style={styles.mediaPreviewWrap}>
                                    <OptimizedImage uri={mediaUrl} style={styles.mediaPreview} resizeMode="cover" />
                                </View>
                            ) : (
                                <View style={[styles.mediaEmpty, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}>
                                    <Ionicons name="images-outline" size={28} color={ft.mutedText} />
                                    <Text style={[styles.mediaEmptyText, { color: ft.mutedText }]}>
                                        Attach a photo or generate an AI poster
                                    </Text>
                                </View>
                            )}

                            <View style={styles.mediaBtns}>
                                <TouchableOpacity
                                    onPress={handlePickMedia}
                                    disabled={uploadingMedia}
                                    style={[styles.mediaActionBtn, { backgroundColor: "#2563EB18", borderColor: "#2563EB40" }]}
                                >
                                    {uploadingMedia ? (
                                        <ActivityIndicator size="small" color="#2563EB" />
                                    ) : (
                                        <>
                                            <Ionicons name="cloud-upload-outline" size={15} color="#2563EB" />
                                            <Text style={[styles.mediaActionText, { color: "#2563EB" }]}>Upload Photo</Text>
                                        </>
                                    )}
                                </TouchableOpacity>

                                <TouchableOpacity
                                    onPress={handleGenerateVisual}
                                    disabled={generatingVisual}
                                    style={[styles.mediaActionBtn, { backgroundColor: "#7C3AED18", borderColor: "#7C3AED40" }]}
                                >
                                    {generatingVisual ? (
                                        <ActivityIndicator size="small" color="#7C3AED" />
                                    ) : (
                                        <>
                                            <Ionicons name="color-wand-outline" size={15} color="#7C3AED" />
                                            <Text style={[styles.mediaActionText, { color: "#7C3AED" }]}>AI Poster</Text>
                                        </>
                                    )}
                                </TouchableOpacity>

                                {Boolean(mediaUrl) && (
                                    <TouchableOpacity
                                        onPress={() => setMediaUrl("")}
                                        style={[styles.mediaActionBtn, { backgroundColor: "#EF444415", borderColor: "#EF444435", flex: 0.6 }]}
                                    >
                                        <Ionicons name="trash-outline" size={15} color="#DC2626" />
                                    </TouchableOpacity>
                                )}
                            </View>
                        </FormCard>

                        {/* Schedule */}
                        <FormCard>
                            <View style={styles.switchRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.switchLabel, { color: ft.primaryText }]}>Schedule for Later</Text>
                                    <Text style={[styles.switchHint, { color: ft.mutedText }]}>
                                        {scheduleEnabled
                                            ? `${scheduleLabel} (${new Date(scheduledIso).toLocaleString()})`
                                            : "Publish immediately to selected channel"}
                                    </Text>
                                </View>
                                <Switch
                                    value={scheduleEnabled}
                                    onValueChange={setScheduleEnabled}
                                    trackColor={{ false: "#64748B", true: "#7C3AED" }}
                                />
                            </View>

                            {scheduleEnabled && (
                                <View style={styles.presetRow}>
                                    {SCHEDULE_PRESETS.map((p) => (
                                        <TouchableOpacity
                                            key={p.label}
                                            onPress={() => selectSchedulePreset(p)}
                                            style={[
                                                styles.presetChip,
                                                {
                                                    backgroundColor: scheduleLabel === p.label ? "#7C3AED" : ft.subBoxBg,
                                                    borderColor: scheduleLabel === p.label ? "#7C3AED" : ft.cardBorder,
                                                },
                                            ]}
                                        >
                                            <Text style={{ fontSize: 12, fontWeight: "700", color: scheduleLabel === p.label ? "#FFF" : ft.primaryText }}>
                                                {p.label}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                        </FormCard>
                    </>
                ) : (
                    /* 11 Real Estate Portals Tab */
                    <FormCard>
                        <FormSectionHeader
                            title="Indian Property Portals"
                            icon="globe-outline"
                            color="#0EA5E9"
                            rightElement={
                                <TouchableOpacity
                                    onPress={() =>
                                        setSelectedPortals(
                                            selectedPortals.length === portals.length ? [] : portals.map((p) => p.id || p.key)
                                        )
                                    }
                                    style={styles.selectAllBtn}
                                >
                                    <Text style={styles.selectAllText}>
                                        {selectedPortals.length === portals.length ? "Clear" : "Select All"}
                                    </Text>
                                </TouchableOpacity>
                            }
                        />
                        <View style={{ gap: 8 }}>
                            {portals.map((portal) => {
                                const pId = String(portal.id || portal.key || portal.name).toLowerCase();
                                const statusInfo = portalStatuses[pId] || {};
                                const selected = selectedPortals.includes(pId);
                                const isConnected = Boolean(statusInfo.connected || statusInfo.enabled);
                                return (
                                    <TouchableOpacity
                                        key={pId}
                                        onPress={() => togglePortal(pId)}
                                        style={[
                                            styles.portalRow,
                                            {
                                                backgroundColor: selected ? "#0EA5E912" : ft.subBoxBg,
                                                borderColor: selected ? "#0EA5E9" : ft.cardBorder,
                                            },
                                        ]}
                                    >
                                        <Ionicons
                                            name={selected ? "checkbox" : "square-outline"}
                                            size={20}
                                            color={selected ? "#0EA5E9" : ft.mutedText}
                                        />
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.portalName, { color: ft.primaryText }]}>{portal.name || pId}</Text>
                                            <Text style={[styles.portalCat, { color: ft.mutedText }]}>
                                                {portal.category || "Real Estate Portal"}
                                            </Text>
                                        </View>
                                        <View
                                            style={[
                                                styles.portalBadge,
                                                { backgroundColor: isConnected ? "#10B98118" : "#F59E0B18" },
                                            ]}
                                        >
                                            <Text
                                                style={{
                                                    fontSize: 10,
                                                    fontWeight: "800",
                                                    color: isConnected ? "#059669" : "#D97706",
                                                }}
                                            >
                                                {isConnected ? "CONNECTED" : "READY"}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}
            </ScrollView>

            {studioMode === "social" ? (
                <FormStickyFooter
                    primaryLabel={scheduleEnabled ? `Schedule ${currentPlatformDef.label}` : `Publish to ${currentPlatformDef.label}`}
                    onPrimaryPress={handlePublishSocial}
                    primaryLoading={publishing}
                    primaryDisabled={publishing}
                    primaryIcon="send"
                />
            ) : (
                <FormStickyFooter
                    primaryLabel={`Syndicate (${selectedPortals.length})`}
                    onPrimaryPress={() => handlePortalSyndicate(false)}
                    primaryLoading={syndicating}
                    primaryDisabled={syndicating}
                    primaryIcon="globe"
                    secondaryLabel="Preview"
                    onSecondaryPress={() => handlePortalSyndicate(true)}
                />
            )}

            <Modal
                visible={previewModal.visible}
                transparent
                animationType="fade"
                onRequestClose={() => setPreviewModal({ visible: false, payload: null })}
            >
                <View style={styles.modalBackdrop}>
                    <View style={[styles.modalCard, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: ft.primaryText }]}>Sanitized Portal Preview</Text>
                            <TouchableOpacity onPress={() => setPreviewModal({ visible: false, payload: null })}>
                                <Ionicons name="close" size={22} color={ft.mutedText} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView style={{ maxHeight: 360 }}>
                            <Text style={[styles.modalJson, { color: ft.secondaryText }]}>
                                {JSON.stringify(previewModal.payload, null, 2)}
                            </Text>
                        </ScrollView>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    modeBar: {
        flexDirection: "row",
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: 1,
    },
    modeTab: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "transparent",
    },
    modeTabText: { fontSize: 12, fontWeight: "800" },
    scroll: { padding: 16, gap: 12 },
    switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 6 },
    switchLabel: { fontSize: 13, fontWeight: "700" },
    switchHint: { fontSize: 11, fontWeight: "500", marginTop: 2 },
    divider: { height: 1, marginVertical: 4 },
    platformGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    platformCard: {
        width: "48.5%",
        borderRadius: 12,
        borderWidth: 1.5,
        padding: 12,
        gap: 4,
    },
    platformTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    healthDot: { width: 8, height: 8, borderRadius: 4 },
    platformName: { fontSize: 13, fontWeight: "800", marginTop: 4 },
    platformHealthText: { fontSize: 10, fontWeight: "600" },
    formatRow: { flexDirection: "row", gap: 8, marginTop: 12 },
    formatChip: { flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: "center" },
    formatChipText: { fontSize: 12, fontWeight: "700" },
    aiGenerateBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "#7C3AED",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    aiGenerateText: { color: "#FFF", fontSize: 11, fontWeight: "800" },
    toneRow: { gap: 8, marginBottom: 10 },
    toneChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
    toneText: { fontSize: 12, fontWeight: "700" },
    captionInput: {
        minHeight: 130,
        borderRadius: 12,
        borderWidth: 1,
        padding: 12,
        fontSize: 13,
        lineHeight: 20,
    },
    captionFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
    charCount: { fontSize: 11, fontWeight: "700" },
    copyBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
    copyBtnText: { fontSize: 12, fontWeight: "700", color: "#2563EB" },
    mediaPreviewWrap: { borderRadius: 12, overflow: "hidden", marginBottom: 10 },
    mediaPreview: { width: "100%", height: 180 },
    mediaEmpty: {
        height: 110,
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: "dashed",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        marginBottom: 10,
    },
    mediaEmptyText: { fontSize: 12, fontWeight: "600" },
    mediaBtns: { flexDirection: "row", gap: 8 },
    mediaActionBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    mediaActionText: { fontSize: 12, fontWeight: "800" },
    presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
    presetChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1 },
    selectAllBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: "#0EA5E918" },
    selectAllText: { fontSize: 11, fontWeight: "800", color: "#0284C7" },
    portalRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    portalName: { fontSize: 13, fontWeight: "800" },
    portalCat: { fontSize: 11, fontWeight: "500" },
    portalBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    modalBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.6)",
        justifyContent: "center",
        padding: 20,
    },
    modalCard: { borderRadius: 16, borderWidth: 1, padding: 16 },
    modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
    modalTitle: { fontSize: 15, fontWeight: "800" },
    modalJson: { fontSize: 11, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
});
