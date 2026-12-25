import { useCallback, useEffect, useState, useRef } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Linking,
    Alert,
    Dimensions,
    Animated,
    Modal,
} from "react-native";
import { shareContent } from "@/utils/share";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import {
    getLeadById,
    leadName,
    convertLeadToContact,
    createCuratedPortfolio,
    recalculateLeadScore,
} from "@/services/leads.service";
import { getUnifiedTimeline } from "@/services/activities.service";
import { getInventoryByContact } from "@/services/inventory.service";
import { getMatchingDeals } from "@/services/deals.service";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import api from "@/services/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLeadIntelligence } from "@/hooks/useLeadIntelligence";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import JourneyIntel, { JourneyMilestoneDef } from "@/components/detail/JourneyIntel";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_lead_detail_";

const TABS = [
    "Activities",
    "Details",
    "Requirement",
    "Match",
    "Inventory",
    "Intelligence",
    "Documents",
];

function lv(field: unknown): string {
    if (!field) return "";
    if (Array.isArray(field)) {
        return field.map((item) => lv(item)).filter(Boolean).join(", ");
    }
    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field) return (field as any).lookup_value || "";
        if ("fullName" in field) return (field as any).fullName || "";
        if ("name" in field) return (field as any).name || "";
    }
    const val = String(field).trim();
    if (val === "—" || val === "undefined" || val === "null" || val === "None") return "";
    return val;
}

function getLeadScore(lead: any, isDark = false) {
    const bgOpacity = isDark ? "20" : "10";
    const scoreVal = lead.leadScore || lead.intent_index || 50;
    let color = "#64748B";
    if (scoreVal >= 81) color = "#8B5CF6";
    else if (scoreVal >= 61) color = "#EF4444";
    else if (scoreVal >= 31) color = "#F59E0B";
    return { val: scoreVal, color, bg: color + bgOpacity };
}

function SectionHeader({
    title,
    icon,
    color = "#2563EB",
    count,
    rightElement,
}: {
    title: string;
    icon: keyof typeof Ionicons.glyphMap;
    color?: string;
    count?: number;
    rightElement?: React.ReactNode;
}) {
    const { theme } = useTheme();
    return (
        <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
                <View style={[styles.sectionIconBadge, { backgroundColor: color + "15" }]}>
                    <Ionicons name={icon} size={16} color={color} />
                </View>
                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>{title}</Text>
                {count !== undefined && (
                    <Text style={[styles.sectionCountText, { color: theme.textSecondary }]}>{count}</Text>
                )}
            </View>
            {rightElement}
        </View>
    );
}

function InfoRow({
    label,
    value,
    accent,
    icon,
    iconColor,
}: {
    label: string;
    value: string;
    accent?: boolean;
    icon?: any;
    iconColor?: string;
}) {
    const { theme, isDarkMode } = useTheme();
    if (!value || value === "—" || value === "") return null;
    const tint = iconColor || (accent ? "#2563EB" : "#64748B");
    return (
        <View
            style={[
                styles.infoRow,
                { borderBottomColor: isDarkMode ? "rgba(255,255,255,0.06)" : "#F1F5F9" },
            ]}
        >
            <View style={styles.infoLabelGroup}>
                {icon && (
                    <View style={[styles.infoIconBadge, { backgroundColor: tint + "14" }]}>
                        <Ionicons name={icon} size={13} color={tint} />
                    </View>
                )}
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>{label}</Text>
            </View>
            <Text style={[styles.infoValue, { color: theme.text }, accent && { color: "#2563EB" }]}>
                {value}
            </Text>
        </View>
    );
}

function resolvePhoneFromObject(obj: any): string {
    if (!obj) return "";
    if (typeof obj === "string") return obj;
    if (obj.mobile) return String(obj.mobile);
    if (obj.phone) return String(obj.phone);
    if (Array.isArray(obj.phones) && obj.phones.length > 0) {
        return String(obj.phones[0].number || obj.phones[0]);
    }
    if (obj.contactDetails) return resolvePhoneFromObject(obj.contactDetails);
    return "";
}

function resolveAllPhones(obj: any): string {
    if (!obj) return "";
    const nums: string[] = [];
    const pushUnique = (val: unknown) => {
        const s = String(val || "").trim();
        if (s && s !== "—" && !nums.includes(s)) nums.push(s);
    };
    pushUnique(obj.mobile);
    pushUnique(obj.phone);
    if (Array.isArray(obj.phones)) {
        obj.phones.forEach((p: any) => pushUnique(p?.number ?? p));
    }
    if (obj.contactDetails) {
        pushUnique(obj.contactDetails.mobile);
        if (Array.isArray(obj.contactDetails.phones)) {
            obj.contactDetails.phones.forEach((p: any) => pushUnique(p?.number ?? p));
        }
    }
    return nums.join(", ");
}

function resolveEmailFromObject(obj: any): string {
    if (!obj) return "";
    if (typeof obj === "string") return obj;
    if (obj.email) return String(obj.email);
    if (Array.isArray(obj.emails) && obj.emails.length > 0) {
        return String(obj.emails[0].address || obj.emails[0]);
    }
    if (obj.contactDetails) return resolveEmailFromObject(obj.contactDetails);
    return "";
}

function resolveAllEmails(obj: any): string {
    if (!obj) return "";
    const emails: string[] = [];
    const pushUnique = (val: unknown) => {
        const s = String(val || "").trim();
        if (s && s !== "—" && !emails.includes(s)) emails.push(s);
    };
    pushUnique(obj.email);
    if (Array.isArray(obj.emails)) {
        obj.emails.forEach((e: any) => pushUnique(e?.address ?? e));
    }
    if (obj.contactDetails) {
        pushUnique(obj.contactDetails.email);
        if (Array.isArray(obj.contactDetails.emails)) {
            obj.contactDetails.emails.forEach((e: any) => pushUnique(e?.address ?? e));
        }
    }
    return emails.join(", ");
}

function formatPersonalAddress(addr: any, getLookupValue: (t: string, v: any) => string): string {
    if (!addr) return "";
    const resolveLookupOrRaw = (type: string, val: any) => {
        const direct = lv(val);
        if (direct && !/^[a-f0-9]{24}$/i.test(direct)) return direct;
        const looked = getLookupValue(type, val);
        return looked && looked !== "—" ? looked : "";
    };
    return [
        addr.hNo || "",
        addr.street || "",
        addr.area || "",
        resolveLookupOrRaw("Location", addr.location),
        resolveLookupOrRaw("City", addr.city),
        resolveLookupOrRaw("State", addr.state),
        resolveLookupOrRaw("Country", addr.country),
        addr.pinCode || addr.pincode || "",
    ]
        .filter(Boolean)
        .join(", ");
}

export default function LeadDetailScreen() {
    const { trackCall } = useCallTracking();
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme, isDarkMode: isDark } = useTheme();
    const appWidth = useAppWidth();
    const { getLookupValue } = useLookup();

    const [lead, setLead] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [matchingDeals, setMatchingDeals] = useState<any[]>([]);
    const [ownedInventory, setOwnedInventory] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    // --- Phase D: Manual Match Dispatch States ---
    const [isSendModalVisible, setIsSendModalVisible] = useState(false);
    const [selectedDealIds, setSelectedDealIds] = useState<string[]>([]);
    const [selectedChannels, setSelectedChannels] = useState(["whatsapp", "email"]);
    const [isSending, setIsSending] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const [selectedStageIntel, setSelectedStageIntel] = useState<{
        id: string;
        label: string;
        color: string;
        activities: any[];
        days: number;
    } | null>(null);
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
    const lastFetchRef = useRef<number>(0);

    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;

    const [stageHistory, setStageHistory] = useState<any[]>([]);
    const [leadScoreInfo, setLeadScoreInfo] = useState<any>(null);
    const [deleting, setDeleting] = useState(false);

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Lead",
        entityId: id as string,
        legacyDocuments: lead?.documents || [],
    });
    const hasFocusedDocsRef = useRef<boolean>(false);

    const handleDelete = () => {
        if (deleting) return;
        Alert.alert(
            "Delete Lead",
            "Are you sure you want to permanently delete this lead? This action cannot be undone.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        setDeleting(true);
                        try {
                            const res = await api.delete(`/leads/${id}`);
                            if (res.status === 200 || res.status === 204) {
                                Alert.alert("Success", "Lead deleted successfully.");
                                router.replace("/(tabs)/leads");
                            } else {
                                throw new Error("Failed to delete");
                            }
                        } catch (err) {
                            console.error("Delete Error:", err);
                            Alert.alert("Error", "Could not delete lead. Please try again.");
                        } finally {
                            setDeleting(false);
                        }
                    },
                },
            ]
        );
    };

    const fetchData = useCallback(
        async (isRefresh = false) => {
            if (!id) {
                console.warn("[LeadDetail] No ID provided in search params");
                setLoading(false);
                return;
            }

            const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
            const now = Date.now();

            if (!isRefresh && lastFetchRef.current && now - lastFetchRef.current < 120000) {
                setLoading(false);
                return;
            }

            try {
                console.log("[LeadDetail] Fetching data for ID:", id);

                if (loading) {
                    const cachedData = await AsyncStorage.getItem(cacheKey);
                    if (cachedData) {
                        try {
                            const parsed = JSON.parse(cachedData);
                            setLead(parsed.lead);
                            setActivities(parsed.activities || []);
                            setMatchingDeals(parsed.matchingDeals || []);
                            setOwnedInventory(parsed.ownedInventory || []);
                            setStageHistory(parsed.stageHistory || []);
                            setLoading(false);
                            Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
                        } catch {
                            console.warn("[LeadDetail] Cache parse error");
                        }
                    }
                }

                const [leadRes, timelineRes, matchRes, historyRes, scoreRes] = await Promise.all([
                    getLeadById(id as string).catch((e) => {
                        console.warn("Lead Fetch Error:", e);
                        return null;
                    }),
                    getUnifiedTimeline("Lead", id as string).catch((e) => {
                        console.warn("Timeline Fetch Error:", e);
                        return null;
                    }),
                    getMatchingDeals(id as string).catch((e) => {
                        console.warn("Match Fetch Error:", e);
                        return null;
                    }),
                    api.get(`/stage-engine/leads/${id}/history`).catch((e) => {
                        console.warn("History Fetch Error:", e);
                        return null;
                    }),
                    api.get(`/stage-engine/leads/scores`, { params: { leadId: id } }).catch(() => null),
                ]);

                const currentLead = leadRes?.data ?? leadRes;
                if (!currentLead) {
                    console.warn("[LeadDetail] Lead not found in API response");
                }

                const currentActivities = Array.isArray(timelineRes?.data)
                    ? timelineRes.data
                    : Array.isArray(timelineRes)
                    ? timelineRes
                    : [];
                const currentMatchingDeals = Array.isArray(matchRes?.data)
                    ? matchRes.data
                    : Array.isArray(matchRes)
                    ? matchRes
                    : [];
                const currentHistory = historyRes?.data?.stageHistory || [];
                const scoreMap = scoreRes?.data?.scores || {};
                const currentScoreInfo = id ? (scoreMap[String(id)] || null) : null;

                let currentOwnedInventory: any[] = [];
                if (currentLead && currentLead.contactDetails?._id) {
                    try {
                        const ownedRes = await getInventoryByContact(currentLead.contactDetails._id).catch(() => null);
                        currentOwnedInventory = Array.isArray(ownedRes?.records)
                            ? ownedRes.records
                            : Array.isArray(ownedRes?.data)
                            ? ownedRes.data
                            : Array.isArray(ownedRes)
                            ? ownedRes
                            : [];
                    } catch {
                        console.warn("Owned Inventory Error");
                    }
                }

                setLead(currentLead);
                setActivities(currentActivities);
                setMatchingDeals(currentMatchingDeals);
                setOwnedInventory(currentOwnedInventory);
                setStageHistory(currentHistory);
                setLeadScoreInfo(currentScoreInfo);
                lastFetchRef.current = Date.now();

                AsyncStorage.setItem(
                    cacheKey,
                    JSON.stringify({
                        lead: currentLead,
                        activities: currentActivities,
                        matchingDeals: currentMatchingDeals,
                        ownedInventory: currentOwnedInventory,
                        stageHistory: currentHistory,
                        timestamp: Date.now(),
                    })
                ).catch(() => {});

                Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
            } catch (error) {
                console.error("Lead Detail Fetch Critical Error:", error);
            } finally {
                setLoading(false);
            }
        },
        [id, loading, fadeAnim]
    );

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
    );

    useFocusEffect(
        useCallback(() => {
            if (hasFocusedDocsRef.current) {
                refreshDocuments();
            } else {
                hasFocusedDocsRef.current = true;
            }
        }, [refreshDocuments])
    );

    useEffect(() => {
        const { DeviceEventEmitter } = require("react-native");
        const { SyncEvents } = require("@/utils/sync-events");

        const handleSync = (detail: any) => {
            console.log("[LeadDetail] Sync event received, forcing refresh:", detail);
            fetchData(true);
        };

        const sub1 = DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync);
        const sub2 = DeviceEventEmitter.addListener(SyncEvents.LEAD_UPDATED, handleSync);
        const sub3 = DeviceEventEmitter.addListener(SyncEvents.NOTE_ADDED, handleSync);

        return () => {
            sub1.remove();
            sub2.remove();
            sub3.remove();
        };
    }, [fetchData]);

    const onTabPress = (index: number) => {
        setActiveTab(index);
        contentScrollViewRef.current?.scrollTo({ x: index * appWidth, animated: true });
    };

    const onScroll = (event: any) => {
        const offsetX = event.nativeEvent.contentOffset.x;
        const index = Math.round(offsetX / appWidth);
        if (index !== activeTab && index >= 0 && index < TABS.length) {
            setActiveTab(index);
        }
    };

    const intel = useLeadIntelligence(lead, activities, stageHistory, matchingDeals, leadScoreInfo);

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.primary} />
            </View>
        );
    }
    if (!lead) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.text }]}>Lead not found</Text>
            </View>
        );
    }

    const score = getLeadScore(lead, isDark);
    const name = leadName(lead);
    const primaryPhone = resolvePhoneFromObject(lead);
    const allPhones = resolveAllPhones(lead);
    const primaryEmail = resolveEmailFromObject(lead);
    const allEmails = resolveAllEmails(lead);
    const completePersonalAddress = formatPersonalAddress(lead.contactDetails?.personalAddress, getLookupValue);
    const locFallbackAddress = [
        getLookupValue("City", lead.locCity),
        lead.locArea,
        getLookupValue("Location", lead.location),
    ]
        .filter((v) => v && v !== "—")
        .join(", ");
    const heroAddress = completePersonalAddress || locFallbackAddress;

    const resolvedStageRaw = getLookupValue("Stage", lead?.stage);
    const resolvedStage =
        resolvedStageRaw && resolvedStageRaw !== "—"
            ? resolvedStageRaw
            : lv(lead?.stage) || "Incoming";

    const rawClass = String(lead.lead_classification || "").trim();
    const derivedTemp =
        rawClass ||
        (score.val >= 70 ? "Hot" : score.val >= 40 ? "Warm" : "Cold");
    const tempColor =
        derivedTemp.toLowerCase().includes("hot")
            ? "#DC2626"
            : derivedTemp.toLowerCase().includes("warm")
            ? "#D97706"
            : "#2563EB";

    const shareLeadSummary = () => {
        const details: string[] = [];
        details.push(`Lead ID: ${lead.leadId || id}`);

        const req = getLookupValue("Requirement", lead.requirement);
        if (req && req !== "—") details.push(`Requirement: ${req}`);

        const propType = getLookupValue("PropertyType", lead.propertyType);
        if (propType && propType !== "—") details.push(`Category: ${propType}`);

        const subType = getLookupValue("SubType", lead.subType);
        if (subType && subType !== "—") details.push(`Sub Category: ${subType}`);

        const proj = lv(lead.project);
        if (proj) details.push(`Project: ${proj}`);

        const budget = getLookupValue("Budget", lead.budget);
        if (budget && budget !== "—") details.push(`Budget: ${budget}`);

        if (lead.budgetMin || lead.budgetMax) {
            details.push(`Budget Range: ₹${lead.budgetMin || 0} - ₹${lead.budgetMax || 0}`);
        }

        const loc = [getLookupValue("City", lead.locCity), lead.locArea, getLookupValue("Location", lead.location)]
            .filter((v) => v && v !== "—")
            .join(", ");
        if (loc) details.push(`Location Preference: ${loc}`);

        const unit = getLookupValue("UnitType", lead.unitType);
        if (unit && unit !== "—") details.push(`Unit Type: ${unit}`);

        if (lead.areaMin || lead.areaMax) {
            details.push(`Area Range: ${lead.areaMin || 0} - ${lead.areaMax || 0} ${lead.areaMetric || ""}`);
        }

        if (lead.purpose && lead.purpose !== "—") details.push(`Purpose: ${lead.purpose}`);
        if (lead.timeline && lead.timeline !== "—") details.push(`Timeline: ${lead.timeline}`);
        if (lead.furnishing && lead.furnishing !== "—") details.push(`Furnishing: ${lead.furnishing}`);
        if (lead.funding && lead.funding !== "—") details.push(`Funding: ${lead.funding}`);

        shareContent({
            title: "Lead Details",
            message: details.join("\n"),
        });
    };

    const heroActions: HeroActionItem[] = [
        {
            key: "call",
            label: "Call",
            icon: "call-outline",
            color: "#22C55E",
            onPress: () =>
                primaryPhone
                    ? trackCall(primaryPhone, id!, "Lead", name)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "whatsapp",
            label: "WhatsApp",
            icon: "logo-whatsapp",
            color: "#25D366",
            onPress: () =>
                primaryPhone
                    ? Linking.openURL(`https://wa.me/${primaryPhone.replace(/\D/g, "")}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "email",
            label: "Email",
            icon: "mail-outline",
            color: "#38BDF8",
            onPress: () =>
                primaryEmail
                    ? Linking.openURL(`mailto:${primaryEmail}`)
                    : Alert.alert("No Email", "Email address not available"),
        },
        {
            key: "sms",
            label: "SMS",
            icon: "chatbubble-outline",
            color: "#FBBF24",
            onPress: () =>
                primaryPhone
                    ? Linking.openURL(`sms:${primaryPhone}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "share",
            label: "Share",
            icon: "share-social-outline",
            color: "#A78BFA",
            onPress: shareLeadSummary,
        },
    ];

    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Lead",
                entityName: name,
                actType: act.type,
                mobile: lead.mobile,
            },
        });
    };

    const journeyMilestones: JourneyMilestoneDef[] = [
        {
            id: "incoming",
            label: "Incoming",
            subStages: ["New", "Incoming", "Incoming Lead", "Fresh", "Fresh Lead", "Uncontacted"],
            icon: "information-circle-outline",
            color: "#6366f1",
        },
        {
            id: "prospect",
            label: "Prospect",
            subStages: ["Prospect", "Qualified", "Contacted", "Attempt", "Follow Up", "Callback", "Interested"],
            icon: "people-outline",
            color: "#8b5cf6",
        },
        {
            id: "opportunity",
            label: "Opportunity",
            subStages: ["Opportunity", "Site Visit", "Site Visit Scheduled", "Site Visit Done", "Demo", "Proposal", "Quote"],
            icon: "trending-up-outline",
            color: "#f59e0b",
        },
        {
            id: "negotiations",
            label: "Negotiations",
            subStages: ["Negotiation", "Negotiations", "Booking", "Booked", "Token", "Hold"],
            icon: "home-outline",
            color: "#f97316",
        },
        {
            id: "closed",
            label: "Closed",
            subStages: ["Closed Won", "Won", "Closed Lost", "Lost", "Unqualified", "Stalled", "Closed"],
            icon: "checkmark-circle-outline",
            color: "#10b981",
        },
    ];

    const leadActor =
        lead.assignment?.assignedTo?.fullName ||
        lead.assignment?.assignedTo?.name ||
        lead.assignedTo?.fullName ||
        lead.assignedTo?.name ||
        "Profile Note";
    const noteTimestamp = lead.updatedAt || lead.createdAt;
    const profileNotes = [
        { label: "Lead Notes", text: String(lead.notes || ""), createdAt: noteTimestamp, actor: leadActor },
        { label: "Lead Description", text: String(lead.description || ""), createdAt: noteTimestamp, actor: leadActor },
        { label: "Contact Bio / Notes", text: String(lead.contactDetails?.description || ""), createdAt: noteTimestamp, actor: leadActor },
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Lead Details"
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/leads"))}
                onEdit={() => router.push(`/add-lead?id=${id}`)}
                onDelete={handleDelete}
                name={name}
                code={lead.leadId ? `#${lead.leadId}` : `#${String(id).slice(-6).toUpperCase()}`}
                badgeLabel={derivedTemp}
                badgeColor={tempColor}
                scoreValue={score.val}
                scoreColor={score.color}
                phonesText={allPhones}
                onPhonePress={() =>
                    primaryPhone
                        ? trackCall(primaryPhone, id!, "Lead", name)
                        : Alert.alert("No Phone", "Contact number not available")
                }
                emailsText={allEmails}
                onEmailPress={() =>
                    primaryEmail
                        ? Linking.openURL(`mailto:${primaryEmail}`)
                        : Alert.alert("No Email", "Email address not available")
                }
                addressText={heroAddress}
                headerMiddleContent={
                    <JourneyIntel
                        milestones={journeyMilestones}
                        resolvedStage={resolvedStage}
                        activities={activities}
                        stageHistory={stageHistory}
                        variant="hero"
                        onSelectStage={setSelectedStageIntel}
                    />
                }
                actions={heroActions}
                lastActivityText={formatHeroDateTime(lastActTime)}
                tabs={TABS}
                activeTab={activeTab}
                onTabPress={onTabPress}
                tabScrollViewRef={tabScrollViewRef}
            />

            {/* Horizontal Swipeable Tab Content */}
            <ScrollView
                ref={contentScrollViewRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={onScroll}
                style={{ flex: 1 }}
            >
                {/* 0. Activities */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ActivityTimelineTab
                        activities={activities}
                        profileNotes={profileNotes}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Lead`)}
                    />
                </View>

                {/* 1. Details */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* Marketing & Assignment */}
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Marketing & Assignment"
                                icon="megaphone-outline"
                                color="#2563EB"
                            />
                            <InfoRow
                                label="Source"
                                value={lv(lead.source) || "Direct"}
                                icon="megaphone-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <InfoRow
                                label="Sub-Source"
                                value={lv(lead.subSource)}
                                icon="git-branch-outline"
                                iconColor="#8B5CF6"
                            />
                            <InfoRow
                                label="Team"
                                value={
                                    lead.assignment?.team?.length > 0
                                        ? lv(lead.assignment.team)
                                        : lead.teams?.length > 0
                                        ? lv(lead.teams)
                                        : "No Team"
                                }
                                icon="people-outline"
                                iconColor="#0891B2"
                            />
                            <InfoRow
                                label="Assigned To"
                                value={
                                    lead.assignment?.assignedTo
                                        ? lv(lead.assignment.assignedTo)
                                        : lead.owner
                                        ? lv(lead.owner)
                                        : "Unassigned"
                                }
                                icon="person-circle-outline"
                                iconColor="#8B5CF6"
                            />
                            <InfoRow
                                label="Visibility"
                                value={lead.visibility === "private" ? "Private" : "Public"}
                                icon={lead.visibility === "private" ? "lock-closed-outline" : "earth-outline"}
                                iconColor="#10B981"
                            />
                            <InfoRow
                                label="Created On"
                                value={
                                    lead.createdAt
                                        ? new Date(lead.createdAt).toLocaleDateString("en-GB", {
                                              day: "2-digit",
                                              month: "short",
                                              year: "numeric",
                                          })
                                        : ""
                                }
                                icon="calendar-outline"
                                iconColor="#3B82F6"
                            />
                            {Array.isArray(lead.tags) && lead.tags.length > 0 && (
                                <View style={styles.tagRow}>
                                    {lead.tags.map((t: string, i: number) => (
                                        <View
                                            key={i}
                                            style={[
                                                styles.tagChip,
                                                {
                                                    backgroundColor: isDark ? "rgba(37, 99, 235, 0.2)" : "#0B1E3D",
                                                },
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.tagChipText,
                                                    { color: isDark ? "#93C5FD" : "#FFFFFF" },
                                                ]}
                                            >
                                                #{String(t).toUpperCase()}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader title="Personal & Address" icon="home-outline" color="#8B5CF6" />
                            <InfoRow
                                label="Title"
                                value={getLookupValue("Title", lead.contactDetails?.title)}
                                icon="person-circle-outline"
                                iconColor="#8B5CF6"
                            />
                            <InfoRow
                                label="Father's Name"
                                value={lead.contactDetails?.fatherName}
                                icon="people-outline"
                                iconColor="#0891B2"
                            />
                            <InfoRow
                                label="Gender"
                                value={lead.contactDetails?.gender}
                                icon="transgender-outline"
                                iconColor="#EC4899"
                            />
                            <InfoRow
                                label="Date of Birth"
                                value={
                                    lead.contactDetails?.birthDate
                                        ? new Date(lead.contactDetails.birthDate).toLocaleDateString()
                                        : ""
                                }
                                icon="calendar-outline"
                                iconColor="#3B82F6"
                            />

                            <View
                                style={[
                                    styles.addressCallout,
                                    {
                                        backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                        borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                    },
                                ]}
                            >
                                <View style={styles.addressCalloutHeader}>
                                    <Ionicons name="location-outline" size={14} color="#EF4444" />
                                    <Text style={[styles.addressCalloutLabel, { color: theme.textSecondary }]}>
                                        Complete Address
                                    </Text>
                                </View>
                                <Text style={[styles.addressCalloutText, { color: theme.text }]}>
                                    {completePersonalAddress || "No address provided"}
                                </Text>
                            </View>
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Professional Profile"
                                icon="briefcase-outline"
                                color="#059669"
                            />
                            {lv(lead.contactDetails?.designation) !== "" ||
                            lv(lead.contactDetails?.company) !== "" ||
                            lv(lead.designation) !== "" ||
                            lv(lead.company) !== "" ? (
                                <View
                                    style={[
                                        styles.proBanner,
                                        {
                                            backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                >
                                    <Text style={[styles.proDesignation, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                        {getLookupValue(
                                            "ProfessionalDesignation",
                                            lead.contactDetails?.designation || lead.designation
                                        ) !== "—"
                                            ? getLookupValue(
                                                  "ProfessionalDesignation",
                                                  lead.contactDetails?.designation || lead.designation
                                              )
                                            : "Professional"}
                                    </Text>

                                    <View style={styles.proCompanyRow}>
                                        <Ionicons name="business-outline" size={14} color="#2563EB" />
                                        <Text style={[styles.proCompanyText, { color: theme.text }]}>
                                            {lead.contactDetails?.company || lead.company || "Organization"}
                                        </Text>
                                    </View>
                                </View>
                            ) : null}

                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                                {getLookupValue(
                                    "ProfessionalCategory",
                                    lead.contactDetails?.professionCategory || lead.professionCategory
                                ) !== "—" && (
                                    <View
                                        style={[
                                            styles.miniBadge,
                                            { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F1F5F9" },
                                        ]}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.textSecondary }}>
                                            {String(
                                                getLookupValue(
                                                    "ProfessionalCategory",
                                                    lead.contactDetails?.professionCategory || lead.professionCategory
                                                ) || ""
                                            ).toUpperCase()}
                                        </Text>
                                    </View>
                                )}
                                {getLookupValue(
                                    "ProfessionalSubCategory",
                                    lead.contactDetails?.professionSubCategory || lead.professionSubCategory
                                ) !== "—" && (
                                    <View
                                        style={[
                                            styles.miniBadge,
                                            {
                                                backgroundColor: isDark ? "rgba(37, 99, 235, 0.2)" : "#2563EB15",
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={{
                                                fontSize: 11,
                                                fontWeight: "700",
                                                color: isDark ? "#60A5FA" : "#2563EB",
                                            }}
                                        >
                                            {getLookupValue(
                                                "ProfessionalSubCategory",
                                                lead.contactDetails?.professionSubCategory || lead.professionSubCategory
                                            )}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            <View style={{ marginTop: 8 }}>
                                <InfoRow
                                    label="Work Office"
                                    value={lead.contactDetails?.workOffice || lead.workOffice}
                                    icon="location-outline"
                                    iconColor="#059669"
                                />
                            </View>
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Bio & Personal Status"
                                icon="heart-outline"
                                color="#EC4899"
                            />
                            <InfoRow
                                label="Gender"
                                value={lead.contactDetails?.gender}
                                icon="transgender-outline"
                                iconColor="#EC4899"
                            />
                            <InfoRow
                                label="Marital Status"
                                value={lead.contactDetails?.maritalStatus}
                                icon="heart-outline"
                                iconColor="#EC4899"
                            />
                            <InfoRow
                                label="Date of Birth"
                                value={
                                    lead.contactDetails?.birthDate
                                        ? new Date(lead.contactDetails.birthDate).toLocaleDateString()
                                        : ""
                                }
                                icon="calendar-outline"
                                iconColor="#3B82F6"
                            />
                            <InfoRow
                                label="Anniversary"
                                value={
                                    lead.contactDetails?.anniversaryDate
                                        ? new Date(lead.contactDetails.anniversaryDate).toLocaleDateString()
                                        : ""
                                }
                                icon="heart-circle-outline"
                                iconColor="#EC4899"
                            />
                            {lead.contactDetails?.description ? (
                                <View
                                    style={[
                                        styles.bioNoteBox,
                                        {
                                            backgroundColor: isDark ? "rgba(236, 72, 153, 0.08)" : "#FDF2F8",
                                            borderLeftColor: "#EC4899",
                                        },
                                    ]}
                                >
                                    <Text style={[styles.bioNoteText, { color: theme.text }]}>
                                        {lead.contactDetails.description}
                                    </Text>
                                </View>
                            ) : null}
                        </View>

                        {lead.contactDetails?.educations?.length > 0 && (
                            <View
                                style={[
                                    styles.card,
                                    {
                                        backgroundColor: isDark ? theme.card : "#FFFFFF",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <SectionHeader title="Education" icon="school-outline" color="#D97706" />
                                {lead.contactDetails.educations.map((ed: any, i: number) => (
                                    <View
                                        key={i}
                                        style={{ marginBottom: i < lead.contactDetails.educations.length - 1 ? 10 : 0 }}
                                    >
                                        <InfoRow
                                            label="Education"
                                            value={lv(ed.education)}
                                            icon="school-outline"
                                            iconColor="#D97706"
                                        />
                                        <InfoRow
                                            label="Degree"
                                            value={lv(ed.degree)}
                                            icon="ribbon-outline"
                                            iconColor="#8B5CF6"
                                        />
                                        <InfoRow
                                            label="School"
                                            value={ed.school}
                                            icon="location-outline"
                                            iconColor="#2563EB"
                                        />
                                    </View>
                                ))}
                            </View>
                        )}

                        {(lead.contactDetails?.loans?.length > 0 || lead.contactDetails?.incomes?.length > 0) && (
                            <View
                                style={[
                                    styles.card,
                                    {
                                        backgroundColor: isDark ? theme.card : "#FFFFFF",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <SectionHeader
                                    title="Financial Details"
                                    icon="wallet-outline"
                                    color="#10B981"
                                />
                                {lead.contactDetails.loans?.map((ln: any, i: number) => (
                                    <InfoRow
                                        key={`loan-${i}`}
                                        label={`${lv(ln.loanType)} Loan`}
                                        value={`₹${ln.loanAmount} (${lv(ln.bank)})`}
                                        icon="cash-outline"
                                        iconColor="#10B981"
                                    />
                                ))}
                                {lead.contactDetails.incomes?.map((inc: any, i: number) => (
                                    <InfoRow
                                        key={`inc-${i}`}
                                        label={lv(inc.incomeType)}
                                        value={`₹${inc.amount}`}
                                        icon="wallet-outline"
                                        iconColor="#2563EB"
                                    />
                                ))}
                            </View>
                        )}
                    </ScrollView>
                </View>

                {/* 2. Requirement */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Core Requirements"
                                icon="cart-outline"
                                color="#2563EB"
                                rightElement={
                                    lead.requirement ? (
                                        <View style={[styles.navyMiniPill, { backgroundColor: "#0B1E3D" }]}>
                                            <Text style={styles.navyMiniPillText}>
                                                {getLookupValue("Requirement", lead.requirement)}
                                            </Text>
                                        </View>
                                    ) : undefined
                                }
                            />
                            <InfoRow
                                label="Main Need"
                                value={getLookupValue("Requirement", lead.requirement)}
                                icon="cart-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <InfoRow
                                label="Sub Requirement"
                                value={getLookupValue("SubRequirement", lead.subRequirement)}
                                icon="git-compare-outline"
                                iconColor="#8B5CF6"
                            />
                            <InfoRow
                                label="Category"
                                value={getLookupValue("PropertyType", lead.propertyType)}
                                icon="grid-outline"
                                iconColor="#0891B2"
                            />
                            <InfoRow
                                label="Sub Category"
                                value={getLookupValue("SubType", lead.subType)}
                                icon="list-outline"
                                iconColor="#2563EB"
                            />
                            <InfoRow
                                label="Project"
                                value={lv(lead.project) || lv(lead.projectName)}
                                icon="business-outline"
                                iconColor="#059669"
                            />
                            <InfoRow
                                label="Budget"
                                value={getLookupValue("Budget", lead.budget)}
                                icon="wallet-outline"
                                iconColor="#10B981"
                                accent
                            />
                            <InfoRow
                                label="Min - Max"
                                value={
                                    lead.budgetMin || lead.budgetMax
                                        ? `₹${lead.budgetMin || 0} - ₹${lead.budgetMax || 0}`
                                        : ""
                                }
                                icon="cash-outline"
                                iconColor="#10B981"
                            />
                            <InfoRow
                                label="Location Preference"
                                value={locFallbackAddress}
                                icon="map-outline"
                                iconColor="#EF4444"
                            />
                            <InfoRow
                                label="Unit / Block"
                                value={
                                    lead.propertyNo
                                        ? `${lead.propertyNo}${lead.propertyNoEnd ? ` - ${lead.propertyNoEnd}` : ""}`
                                        : ""
                                }
                                icon="home-outline"
                                iconColor="#D97706"
                            />
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader title="Specifications" icon="options-outline" color="#8B5CF6" />
                            <InfoRow
                                label="Unit Type"
                                value={getLookupValue("UnitType", lead.unitType)}
                                icon="cube-outline"
                                iconColor="#8B5CF6"
                            />
                            <InfoRow
                                label="Facing"
                                value={
                                    Array.isArray(lead.facing)
                                        ? lead.facing
                                              .map((t: any) =>
                                                  getLookupValue("Facing", t) !== "—"
                                                      ? getLookupValue("Facing", t)
                                                      : lv(t)
                                              )
                                              .join(", ")
                                        : getLookupValue("Facing", lead.facing)
                                }
                                icon="compass-outline"
                                iconColor="#0891B2"
                            />
                            <InfoRow
                                label="Direction"
                                value={
                                    Array.isArray(lead.direction)
                                        ? lead.direction
                                              .map((t: any) =>
                                                  getLookupValue("Direction", t) !== "—"
                                                      ? getLookupValue("Direction", t)
                                                      : lv(t)
                                              )
                                              .join(", ")
                                        : getLookupValue("Direction", lead.direction)
                                }
                                icon="navigate-outline"
                                iconColor="#2563EB"
                            />
                            <InfoRow
                                label="Road Width"
                                value={
                                    Array.isArray(lead.roadWidth)
                                        ? lead.roadWidth
                                              .map((t: any) =>
                                                  getLookupValue("RoadWidth", t) !== "—"
                                                      ? getLookupValue("RoadWidth", t)
                                                      : lv(t)
                                              )
                                              .join(", ")
                                        : getLookupValue("RoadWidth", lead.roadWidth)
                                }
                                icon="swap-horizontal-outline"
                                iconColor="#D97706"
                            />
                            <InfoRow
                                label="Area Range"
                                value={
                                    lead.areaMin || lead.areaMax
                                        ? `${lead.areaMin || 0} - ${lead.areaMax || 0} ${lead.areaMetric || ""}`
                                        : ""
                                }
                                icon="resize-outline"
                                iconColor="#10B981"
                            />
                            <InfoRow label="Purpose" value={lead.purpose} icon="bulb-outline" iconColor="#F59E0B" />
                            <InfoRow label="Timeline" value={lead.timeline} icon="time-outline" iconColor="#3B82F6" />
                            <InfoRow label="Furnishing" value={lead.furnishing} icon="bed-outline" iconColor="#8B5CF6" />
                            <InfoRow label="Funding" value={lead.funding} icon="analytics-outline" iconColor="#059669" />
                        </View>
                    </ScrollView>
                </View>

                {/* 3. Match */}
                <View style={[styles.tabContent, { width: appWidth, position: "relative" }]}>
                    <ScrollView
                        contentContainerStyle={[
                            styles.innerScroll,
                            selectedDealIds.length > 0 && { paddingBottom: 96 },
                        ]}
                        showsVerticalScrollIndicator={false}
                    >
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Intelligent Deal Matches"
                                icon="sparkles-outline"
                                color="#2563EB"
                                count={Array.isArray(matchingDeals) ? matchingDeals.length : 0}
                            />

                            {Array.isArray(matchingDeals) && matchingDeals.length === 0 ? (
                                <View
                                    style={[
                                        styles.themedEmptyBox,
                                        {
                                            borderColor: theme.border,
                                            backgroundColor: isDark ? "rgba(255,255,255,0.02)" : "#F8FAFC",
                                        },
                                    ]}
                                >
                                    <Ionicons name="sparkles-outline" size={32} color={theme.textLight} />
                                    <Text style={[styles.themedEmptyText, { color: theme.textSecondary }]}>
                                        No perfect property matches found.
                                    </Text>
                                </View>
                            ) : (
                                Array.isArray(matchingDeals) &&
                                matchingDeals.map((deal: any, i: number) => {
                                    const isSelected = selectedDealIds.includes(deal._id);
                                    const matchScore = deal.score || deal.matchPercentage || 0;
                                    const isHighMatch = matchScore > 80;

                                    let scoreColor = "#EF4444";
                                    if (isHighMatch) scoreColor = "#F59E0B";
                                    else if (matchScore >= 70) scoreColor = "#10B981";
                                    else if (matchScore >= 40) scoreColor = "#F59E0B";

                                    return (
                                        <View
                                            key={i}
                                            style={[
                                                styles.matchCardItem,
                                                {
                                                    backgroundColor: isHighMatch
                                                        ? isDark
                                                            ? "rgba(245, 158, 11, 0.08)"
                                                            : "#FFFBEB"
                                                        : isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: isSelected
                                                        ? "#2563EB"
                                                        : isHighMatch
                                                        ? "#F59E0B50"
                                                        : theme.border,
                                                },
                                            ]}
                                        >
                                            <TouchableOpacity
                                                style={{ marginRight: 12, justifyContent: "center" }}
                                                accessibilityRole="checkbox"
                                                accessibilityState={{ checked: isSelected }}
                                                accessibilityLabel={`Select ${deal.unitNo || deal.unitNumber || "Matched Item"}`}
                                                onPress={() => {
                                                    if (isSelected) {
                                                        setSelectedDealIds(
                                                            selectedDealIds.filter((dId) => dId !== deal._id)
                                                        );
                                                    } else {
                                                        setSelectedDealIds([...selectedDealIds, deal._id]);
                                                    }
                                                }}
                                            >
                                                <Ionicons
                                                    name={isSelected ? "checkbox" : "square-outline"}
                                                    size={21}
                                                    color={isSelected ? "#2563EB" : theme.textLight}
                                                />
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                style={styles.matchLeft}
                                                onPress={() => router.push(`/deal-detail?id=${deal._id}`)}
                                            >
                                                <View
                                                    style={{
                                                        flexDirection: "row",
                                                        alignItems: "center",
                                                        gap: 8,
                                                        marginBottom: 4,
                                                    }}
                                                >
                                                    <View
                                                        style={[
                                                            styles.scorePill,
                                                            {
                                                                backgroundColor: isHighMatch
                                                                    ? "#0B1E3D"
                                                                    : scoreColor + "18",
                                                                borderColor: isHighMatch ? "#0B1E3D" : scoreColor + "40",
                                                            },
                                                        ]}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.scorePillText,
                                                                { color: isHighMatch ? "#FFFFFF" : scoreColor },
                                                            ]}
                                                        >
                                                            {matchScore}% Match
                                                        </Text>
                                                    </View>
                                                    <Text style={[styles.matchUnit, { color: theme.text }]} numberOfLines={1}>
                                                        {isHighMatch && <Ionicons name="star" size={13} color="#F59E0B" />}{" "}
                                                        {deal.unitNo || deal.unitNumber || "Matched Item"}
                                                    </Text>
                                                </View>

                                                <Text
                                                    style={[styles.matchProject, { color: theme.textSecondary }]}
                                                    numberOfLines={1}
                                                >
                                                    {lv(deal.projectName)} • {lv(deal.block)}
                                                </Text>

                                                <ScrollView
                                                    horizontal
                                                    showsHorizontalScrollIndicator={false}
                                                    nestedScrollEnabled
                                                    style={styles.matchDetailScroll}
                                                    contentContainerStyle={styles.matchDetailTags}
                                                >
                                                    {(deal.matchDetails || []).map((tag: string, idx: number) => {
                                                        let tagBg = "#2563EB14";
                                                        let tagColor = "#2563EB";
                                                        if (tag.includes("Budget")) {
                                                            tagBg = "#10B98118";
                                                            tagColor = "#059669";
                                                        } else if (tag.includes("Orientation")) {
                                                            tagBg = "#F59E0B18";
                                                            tagColor = "#D97706";
                                                        } else if (tag.includes("Unit") || tag.includes("Category")) {
                                                            tagBg = "#06B6D418";
                                                            tagColor = "#0891B2";
                                                        } else if (
                                                            tag.includes("Location") ||
                                                            tag.includes("Project") ||
                                                            tag.includes("Sector") ||
                                                            tag.includes("City")
                                                        ) {
                                                            tagBg = "#8B5CF618";
                                                            tagColor = "#7C3AED";
                                                        }
                                                        return (
                                                            <View key={idx} style={[styles.matchDetailTag, { backgroundColor: tagBg }]}>
                                                                <Text style={[styles.matchDetailTagText, { color: tagColor }]} numberOfLines={1}>
                                                                    {tag}
                                                                </Text>
                                                            </View>
                                                        );
                                                    })}
                                                </ScrollView>

                                                {deal.lastDispatch && (
                                                    <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10 }}>
                                                        <View
                                                            style={{
                                                                flexDirection: "row",
                                                                alignItems: "center",
                                                                gap: 4,
                                                                paddingHorizontal: 7,
                                                                paddingVertical: 3,
                                                                borderRadius: 6,
                                                                backgroundColor: "#10B98115",
                                                                borderColor: "#10B98130",
                                                                borderWidth: 1,
                                                            }}
                                                        >
                                                            <Ionicons name="checkmark-done-circle" size={12} color="#10B981" />
                                                            <Text style={{ fontSize: 9, fontWeight: "800", color: "#10B981" }}>
                                                                {new Date(deal.lastDispatch.date)
                                                                    .toLocaleDateString("en-IN", {
                                                                        day: "numeric",
                                                                        month: "short",
                                                                    })
                                                                    .toUpperCase()}
                                                            </Text>
                                                        </View>
                                                    </View>
                                                )}
                                            </TouchableOpacity>

                                            <View style={styles.matchRight}>
                                                <View style={[styles.statusBadge, { backgroundColor: "#10B98118" }]}>
                                                    <Text style={[styles.statusBadgeText, { color: "#059669" }]}>
                                                        {lv(deal.stage) || "Active"}
                                                    </Text>
                                                </View>
                                                <Text style={[styles.matchPrice, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                                    ₹{deal.price || deal.quotePrice || 0}
                                                </Text>
                                            </View>
                                        </View>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>

                    {selectedDealIds.length > 0 && (
                        <View style={styles.matchStickyShareBar} pointerEvents="box-none">
                            <TouchableOpacity
                                style={[styles.bulkSendBtn, styles.matchStickyShareBtn, { backgroundColor: "#0B1E3D" }]}
                                onPress={() => setIsSendModalVisible(true)}
                                activeOpacity={0.85}
                            >
                                <Ionicons name="flash" size={14} color="#60A5FA" />
                                <Text style={styles.bulkSendBtnText}>
                                    Share {selectedDealIds.length} Items
                                </Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>

                {/* 4. Inventory */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Owned / Associated Units"
                                icon="business-outline"
                                color="#2563EB"
                                count={Array.isArray(ownedInventory) ? ownedInventory.length : 0}
                            />
                            {Array.isArray(ownedInventory) && ownedInventory.length === 0 ? (
                                <View
                                    style={[
                                        styles.themedEmptyBox,
                                        {
                                            borderColor: theme.border,
                                            backgroundColor: isDark ? "rgba(255,255,255,0.02)" : "#F8FAFC",
                                        },
                                    ]}
                                >
                                    <Ionicons name="business-outline" size={32} color={theme.textLight} />
                                    <Text style={[styles.themedEmptyText, { color: theme.textSecondary }]}>
                                        No inventory linked to this contact.
                                    </Text>
                                </View>
                            ) : (
                                Array.isArray(ownedInventory) &&
                                ownedInventory.map((inv, i) => {
                                    const contactId = lead?.contactDetails?._id;
                                    const isOwner =
                                        Array.isArray(inv.owners) &&
                                        inv.owners.some((o: any) => String(o._id || o) === String(contactId));

                                    return (
                                        <TouchableOpacity
                                            key={i}
                                            style={[
                                                styles.inventoryCardItem,
                                                {
                                                    backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                                    borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                                },
                                            ]}
                                            onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}
                                        >
                                            <View style={styles.inventoryCardInner}>
                                                <View style={{ flex: 1, paddingRight: 10 }}>
                                                    <View style={styles.inventoryTitleRow}>
                                                        <View style={[styles.sectionIconBadge, { backgroundColor: "#2563EB15" }]}>
                                                            <Ionicons name="business" size={14} color="#2563EB" />
                                                        </View>
                                                        <Text style={[styles.inventoryUnitTitle, { color: theme.text }]} numberOfLines={1}>
                                                            {String(inv.unitNumber || inv.unitNo || "Unit")}
                                                        </Text>
                                                    </View>

                                                    <View style={styles.inventoryMetaRow}>
                                                        <Ionicons name="location-outline" size={12} color="#EF4444" />
                                                        <Text style={[styles.inventoryMetaText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                            {lv(inv.projectName)}
                                                            {inv.block ? ` • ${lv(inv.block)}` : ""}
                                                        </Text>
                                                    </View>

                                                    {(inv.sizeLabel || inv.size) && (
                                                        <View style={styles.inventoryMetaRow}>
                                                            <Ionicons name="resize-outline" size={12} color="#10B981" />
                                                            <Text style={[styles.inventoryMetaText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                                {inv.sizeLabel || inv.size}{" "}
                                                                {inv.sizeUnit ? `(${inv.sizeUnit})` : ""}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>

                                                <View style={styles.inventoryRightCol}>
                                                    <View
                                                        style={[
                                                            styles.inventoryRolePill,
                                                            {
                                                                backgroundColor: isOwner ? "#0B1E3D" : "#F59E0B18",
                                                            },
                                                        ]}
                                                    >
                                                        <Ionicons
                                                            name={isOwner ? "key" : "people"}
                                                            size={10}
                                                            color={isOwner ? "#60A5FA" : "#D97706"}
                                                            style={{ marginRight: 4 }}
                                                        />
                                                        <Text
                                                            style={{
                                                                fontSize: 10,
                                                                color: isOwner ? "#FFFFFF" : "#D97706",
                                                                fontWeight: "800",
                                                                letterSpacing: 0.4,
                                                            }}
                                                        >
                                                            {isOwner ? "OWNER" : "ASSOCIATE"}
                                                        </Text>
                                                    </View>
                                                    <Text style={[styles.inventoryPriceText, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                                        ₹{inv.price ? Number(inv.price).toLocaleString("en-IN") : "N/A"}
                                                    </Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 5. Intelligence */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="AI Intelligence Summary"
                                icon="flash-outline"
                                color="#2563EB"
                                rightElement={
                                    <View style={[styles.navyMiniPill, { backgroundColor: "#0B1E3D" }]}>
                                        <Text style={styles.navyMiniPillText}>
                                            Score {intel?.closingProbability.score || 0}%
                                        </Text>
                                    </View>
                                }
                            />

                            {/* Navy Insight Banner matching Hero Header */}
                            <View style={styles.navyIntelBanner}>
                                <View style={styles.navyIntelCol}>
                                    <Text style={styles.navyIntelLabel}>PURCHASE INTENT</Text>
                                    <Text style={[styles.navyIntelValue, { color: intel?.purchaseIntent.color || "#60A5FA" }]}>
                                        {intel?.purchaseIntent.level} {intel?.purchaseIntent.emoji}
                                    </Text>
                                </View>
                                <View style={styles.navyIntelDivider} />
                                <View style={styles.navyIntelCol}>
                                    <Text style={styles.navyIntelLabel}>RISK LEVEL</Text>
                                    <Text style={[styles.navyIntelValue, { color: intel?.riskLevel.color || "#10B981" }]}>
                                        {intel?.riskLevel.status}
                                    </Text>
                                </View>
                            </View>

                            <View
                                style={[
                                    styles.playbook,
                                    {
                                        backgroundColor: isDark ? "rgba(37, 99, 235, 0.12)" : "#EFF6FF",
                                        borderColor: "#2563EB35",
                                    },
                                ]}
                            >
                                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}>
                                    <Ionicons name="flash" size={14} color="#2563EB" />
                                    <Text style={[styles.playbookTitle, { color: "#2563EB" }]}>AGENT PLAYBOOK</Text>
                                </View>
                                <Text style={[styles.playbookText, { color: theme.text }]}>{intel?.playbookAction}</Text>
                            </View>
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Closing Probability Timeline"
                                icon="analytics-outline"
                                color="#8B5CF6"
                            />
                            <View style={{ marginTop: 4 }}>
                                <View
                                    style={{
                                        height: 8,
                                        backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                        borderRadius: 4,
                                        overflow: "hidden",
                                        marginBottom: 16,
                                    }}
                                >
                                    <View
                                        style={{
                                            width: `${intel?.closingProbability.score || 0}%` as any,
                                            height: "100%",
                                            backgroundColor: "#2563EB",
                                            borderRadius: 4,
                                        }}
                                    />
                                </View>
                                {intel?.closingProbability.stages.map((st, i) => (
                                    <View key={i} style={styles.probRow}>
                                        <View
                                            style={[
                                                styles.probDot,
                                                {
                                                    backgroundColor:
                                                        st.status === "completed"
                                                            ? "#10B981"
                                                            : st.status === "active"
                                                            ? "#2563EB"
                                                            : "#94A3B8",
                                                },
                                            ]}
                                        />
                                        <Text
                                            style={[
                                                styles.probLabel,
                                                { color: st.status === "pending" ? theme.textLight : theme.text },
                                            ]}
                                        >
                                            {st.label}
                                        </Text>
                                        <View
                                            style={[
                                                styles.probBadgePill,
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9" },
                                            ]}
                                        >
                                            <Text style={[styles.probVal, { color: theme.textSecondary }]}>{st.prob}%</Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        </View>

                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Strategic Risk Analysis"
                                icon="shield-checkmark-outline"
                                color={intel?.riskLevel.color || "#10B981"}
                            />
                            <View
                                style={[
                                    styles.riskBannerCard,
                                    {
                                        backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                        borderColor: (intel?.riskLevel.color || "#10B981") + "35",
                                    },
                                ]}
                            >
                                <View
                                    style={[
                                        styles.riskIcon,
                                        { backgroundColor: (intel?.riskLevel.color || "#10B981") + "18" },
                                    ]}
                                >
                                    <Ionicons name="warning" size={20} color={intel?.riskLevel.color} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.riskStatus, { color: intel?.riskLevel.color }]}>
                                        {intel?.riskLevel.status}
                                    </Text>
                                    <Text style={[styles.riskReason, { color: theme.textSecondary }]}>
                                        {intel?.riskLevel.reason}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    </ScrollView>
                </View>

                {/* 6. Docs (Preserving Phase 11 lifecycle rules + legacy documents) */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View
                            style={[
                                styles.card,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                        >
                            <SectionHeader
                                title="Documents"
                                icon="document-text-outline"
                                color="#2563EB"
                                count={Array.isArray(phase11Docs) ? phase11Docs.length : 0}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() => router.push(`/add-document?id=${id}&type=Lead`)}
                                        style={styles.headerAddPill}
                                        activeOpacity={0.75}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Add</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {!phase11Docs || phase11Docs.length === 0 ? (
                                <View
                                    style={[
                                        styles.themedEmptyBox,
                                        {
                                            borderColor: theme.border,
                                            backgroundColor: isDark ? "rgba(255,255,255,0.02)" : "#F8FAFC",
                                        },
                                    ]}
                                >
                                    <Ionicons name="document-text-outline" size={32} color={theme.textLight} />
                                    <Text style={[styles.themedEmptyText, { color: theme.textSecondary }]}>
                                        No documents uploaded.
                                    </Text>
                                </View>
                            ) : (
                                phase11Docs.map((doc: NormalizedDocument, i: number) => {
                                    const docType =
                                        doc.source === "phase11"
                                            ? doc.originalData.metadata?.documentType ||
                                              doc.originalData.metadata?.type ||
                                              doc.name
                                            : doc.originalData.documentType || doc.name;
                                    const docNo =
                                        doc.source === "phase11"
                                            ? doc.originalData.metadata?.documentNo ||
                                              doc.originalData.metadata?.documentNumber
                                            : doc.originalData.documentNo;
                                    const lifecycle = getDocumentLifecycleInfo(doc);
                                    const docTint = lifecycle.tintColor || "#2563EB";

                                    return (
                                        <View
                                            key={doc.id || i}
                                            style={[
                                                styles.docCardRow,
                                                {
                                                    backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                                    borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                                },
                                            ]}
                                        >
                                            <View style={[styles.docIconBox, { backgroundColor: docTint + "15" }]}>
                                                <Ionicons name={lifecycle.iconName} size={18} color={docTint} />
                                            </View>
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Document"}
                                                </Text>
                                                {(lifecycle.statusHint || docNo) && (
                                                    <Text
                                                        style={[
                                                            styles.docMeta,
                                                            { color: lifecycle.tintColor || theme.textSecondary },
                                                        ]}
                                                    >
                                                        {lifecycle.statusHint || docNo}
                                                    </Text>
                                                )}
                                            </View>
                                            <TouchableOpacity
                                                onPress={() => handleDocPreview(doc)}
                                                style={[
                                                    styles.docActionPill,
                                                    {
                                                        backgroundColor: lifecycle.badgeLabel
                                                            ? (lifecycle.tintColor || "#64748B") + "18"
                                                            : "#2563EB15",
                                                    },
                                                ]}
                                                activeOpacity={0.75}
                                            >
                                                {lifecycle.badgeLabel ? (
                                                    <Text
                                                        style={{
                                                            fontSize: 10.5,
                                                            fontWeight: "700",
                                                            color: lifecycle.tintColor,
                                                        }}
                                                    >
                                                        {lifecycle.badgeLabel}
                                                    </Text>
                                                ) : (
                                                    <Ionicons name="eye-outline" size={18} color="#2563EB" />
                                                )}
                                            </TouchableOpacity>
                                        </View>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>
            </ScrollView>

            {/* Screenshot-Style Floating "+" Action Button */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: "#5B5CE6", shadowColor: "#5B5CE6" }]}
                onPress={() => setIsQuickAddOpen(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Quick add action"
            >
                <Ionicons name="add" size={28} color="#fff" />
            </TouchableOpacity>

            <QuickAddActionModal
                visible={isQuickAddOpen}
                onClose={() => setIsQuickAddOpen(false)}
                title="Lead Quick Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity",
                        subtitle: "Record a call, meeting, or site visit",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Lead`),
                    },
                    {
                        key: "task",
                        label: "Add Task",
                        subtitle: "Schedule a follow-up reminder or checklist",
                        icon: "checkbox-outline",
                        color: "#F59E0B",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Lead&actType=Task`),
                    },
                    {
                        key: "document",
                        label: "Upload Document",
                        subtitle: "Attach KYC, agreement, or verification docs",
                        icon: "document-attach-outline",
                        color: "#10B981",
                        onPress: () => router.push(`/add-document?id=${id}&type=Lead`),
                    },
                    {
                        key: "edit",
                        label: "Edit Lead",
                        subtitle: "Update requirements, budget, or contact info",
                        icon: "create-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-lead?id=${id}`),
                    },
                    {
                        key: "convert",
                        label: "Convert Lead",
                        subtitle: "Convert to Contact / Deal portfolio",
                        icon: "swap-horizontal-outline",
                        color: "#0EA5E9",
                        onPress: async () => {
                            try {
                                const res = await convertLeadToContact(String(id));
                                Alert.alert("Converted", res?.message || "Lead converted to Contact successfully.");
                            } catch (err: any) {
                                Alert.alert("Conversion Failed", err?.response?.data?.message || "Could not convert lead.");
                            }
                        },
                    },
                    {
                        key: "rescore",
                        label: "Recalculate AI Score",
                        subtitle: "Refresh engagement & intent score from server",
                        icon: "sparkles-outline",
                        color: "#14B8A6",
                        onPress: async () => {
                            try {
                                await recalculateLeadScore(String(id));
                                Alert.alert("Score Updated", "Lead score recalculated.");
                            } catch (err: any) {
                                Alert.alert("Failed", err?.response?.data?.message || "Could not recalculate score.");
                            }
                        },
                    },
                ]}
            />

            {/* Stage Intel Modal */}
            <Modal
                visible={!!selectedStageIntel}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedStageIntel(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { backgroundColor: theme.card, maxHeight: "80%" }]}>
                        {selectedStageIntel && (
                            <>
                                <View style={styles.modalHeader}>
                                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                                        <View
                                            style={{
                                                width: 12,
                                                height: 12,
                                                borderRadius: 6,
                                                backgroundColor: selectedStageIntel.color,
                                            }}
                                        />
                                        <Text style={[styles.modalTitle, { color: theme.text }]}>
                                            {selectedStageIntel.label} Stage Journey
                                        </Text>
                                    </View>
                                    <TouchableOpacity onPress={() => setSelectedStageIntel(null)}>
                                        <Ionicons name="close" size={24} color={theme.textLight} />
                                    </TouchableOpacity>
                                </View>

                                <View style={{ flexDirection: "row", gap: 20, marginBottom: 15 }}>
                                    <View>
                                        <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>
                                            DAYS IN STAGE
                                        </Text>
                                        <Text style={{ fontSize: 16, color: theme.text, fontWeight: "800" }}>
                                            {selectedStageIntel.days}
                                        </Text>
                                    </View>
                                    <View>
                                        <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>
                                            ACTIVITIES
                                        </Text>
                                        <Text style={{ fontSize: 16, color: theme.text, fontWeight: "800" }}>
                                            {selectedStageIntel.activities.length}
                                        </Text>
                                    </View>
                                </View>

                                <ScrollView style={{ marginTop: 10 }} showsVerticalScrollIndicator={false}>
                                    {selectedStageIntel.activities.length === 0 ? (
                                        <View style={{ padding: 20, alignItems: "center" }}>
                                            <Ionicons name="flag-outline" size={40} color={theme.textLight} />
                                            <Text style={{ color: theme.textLight, marginTop: 10, fontWeight: "600" }}>
                                                No recorded activities for this stage.
                                            </Text>
                                        </View>
                                    ) : (
                                        selectedStageIntel.activities.map((act: any, i: number) => {
                                            const isLast = i === selectedStageIntel.activities.length - 1;
                                            return (
                                                <View
                                                    key={act._id || i}
                                                    style={{ flexDirection: "row", marginBottom: isLast ? 0 : 20 }}
                                                >
                                                    <View
                                                        style={{
                                                            width: 2,
                                                            backgroundColor: isLast ? "transparent" : theme.border,
                                                            alignItems: "center",
                                                            marginRight: 15,
                                                        }}
                                                    >
                                                        <View
                                                            style={{
                                                                width: 10,
                                                                height: 10,
                                                                borderRadius: 5,
                                                                backgroundColor: theme.primary,
                                                                position: "absolute",
                                                                top: 4,
                                                            }}
                                                        />
                                                    </View>
                                                    <View
                                                        style={{
                                                            flex: 1,
                                                            backgroundColor: isDark
                                                                ? "rgba(255,255,255,0.03)"
                                                                : "#f8fafc",
                                                            padding: 12,
                                                            borderRadius: 12,
                                                            borderWidth: 1,
                                                            borderColor: theme.border,
                                                        }}
                                                    >
                                                        <View
                                                            style={{
                                                                flexDirection: "row",
                                                                justifyContent: "space-between",
                                                                marginBottom: 4,
                                                            }}
                                                        >
                                                            <Text
                                                                style={{
                                                                    color: theme.text,
                                                                    fontWeight: "800",
                                                                    fontSize: 14,
                                                                }}
                                                            >
                                                                {act.type || "Interaction"}
                                                            </Text>
                                                            <Text style={{ color: theme.textLight, fontSize: 11 }}>
                                                                {new Date(act.timestamp || act.createdAt).toLocaleDateString()}
                                                            </Text>
                                                        </View>
                                                        {act.notes ? (
                                                            <Text style={{ color: theme.textLight, fontSize: 13, marginTop: 4 }}>
                                                                {act.notes}
                                                            </Text>
                                                        ) : null}
                                                    </View>
                                                </View>
                                            );
                                        })
                                    )}
                                </ScrollView>
                            </>
                        )}
                    </View>
                </View>
            </Modal>

            {/* Manual Match Dispatch Modal */}
            <Modal
                visible={isSendModalVisible}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setIsSendModalVisible(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>Dispatch Property Details</Text>
                            <TouchableOpacity onPress={() => setIsSendModalVisible(false)}>
                                <Ionicons name="close" size={24} color={theme.textLight} />
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.modalSubTitle, { color: theme.textLight }]}>
                            Select channels to share this property information through the CRM Marketing Engine.
                        </Text>

                        {[
                            { id: "whatsapp", label: "WhatsApp API", icon: "logo-whatsapp", color: "#128C7E" },
                            { id: "email", label: "Corporate Email", icon: "mail", color: "#8B5CF6" },
                            { id: "sms", label: "SMS Gateway", icon: "chatbubble-ellipses", color: "#3B82F6" },
                            { id: "rcs", label: "RCS Rich Messaging", icon: "flash", color: "#F59E0B" },
                        ].map((ch) => (
                            <TouchableOpacity
                                key={ch.id}
                                style={[
                                    styles.channelOption,
                                    { borderColor: theme.border },
                                    selectedChannels.includes(ch.id) && {
                                        borderColor: theme.primary,
                                        backgroundColor: theme.primary + "05",
                                    },
                                ]}
                                onPress={() => {
                                    if (selectedChannels.includes(ch.id)) {
                                        setSelectedChannels(selectedChannels.filter((c) => c !== ch.id));
                                    } else {
                                        setSelectedChannels([...selectedChannels, ch.id]);
                                    }
                                }}
                            >
                                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                                    <Ionicons name={ch.icon as any} size={20} color={ch.color} />
                                    <Text style={[styles.channelLabel, { color: theme.text }]}>{ch.label}</Text>
                                </View>
                                <Ionicons
                                    name={selectedChannels.includes(ch.id) ? "checkbox" : "square-outline"}
                                    size={20}
                                    color={selectedChannels.includes(ch.id) ? theme.primary : theme.textLight}
                                />
                            </TouchableOpacity>
                        ))}

                        <TouchableOpacity
                            style={[
                                styles.confirmBtn,
                                {
                                    backgroundColor: "#0B1E3D",
                                    marginBottom: 10,
                                    opacity: isSending ? 0.6 : 1,
                                },
                            ]}
                            disabled={isSending}
                            onPress={async () => {
                                setIsSending(true);
                                try {
                                    const res = await createCuratedPortfolio({
                                        leadId: String(id),
                                        dealIds: selectedDealIds,
                                        title: `Curated Matches for ${leadName(lead)}`,
                                    });
                                    const token = res?.data?.token || res?.token;
                                    const url = res?.data?.url || res?.url || (token ? `https://bharatproperties.co/public/portfolio/${token}` : "");
                                    setIsSendModalVisible(false);
                                    if (url) {
                                        await shareContent({
                                            title: `Property Matches for ${leadName(lead)}`,
                                            message: `Hi ${leadName(lead)}, explore your curated property portfolio:\n${url}`,
                                            url,
                                        });
                                    } else {
                                        Alert.alert("Portfolio Created", "Curated portfolio generated.");
                                    }
                                    setSelectedDealIds([]);
                                } catch (err: any) {
                                    Alert.alert("Portfolio Failed", err?.response?.data?.message || "Could not generate portfolio link.");
                                } finally {
                                    setIsSending(false);
                                }
                            }}
                        >
                            <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 14 }}>
                                Share Curated Portfolio Link
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[
                                styles.confirmBtn,
                                {
                                    backgroundColor: theme.primary,
                                    opacity: isSending || selectedChannels.length === 0 ? 0.6 : 1,
                                },
                            ]}
                            disabled={isSending || selectedChannels.length === 0}
                            onPress={async () => {
                                setIsSending(true);
                                try {
                                    await api.post("/marketing/send-manual", {
                                        leadId: id,
                                        dealIds: selectedDealIds,
                                        toggles: {
                                            whatsapp: selectedChannels.includes("whatsapp"),
                                            email: selectedChannels.includes("email"),
                                            sms: selectedChannels.includes("sms"),
                                            rcs: selectedChannels.includes("rcs"),
                                        },
                                    });
                                    setIsSendModalVisible(false);
                                    Alert.alert(
                                        "Success",
                                        `Dispatched ${selectedDealIds.length} properties to client successfully.`
                                    );
                                    setSelectedDealIds([]);
                                } catch (err) {
                                    console.error("Match Send Error:", err);
                                    Alert.alert("Error", "Failed to dispatch matching details.");
                                } finally {
                                    setIsSending(false);
                                }
                            }}
                        >
                            {isSending ? (
                                <ActivityIndicator color="#fff" />
                            ) : (
                                <Text style={styles.confirmBtnText}>Launch Dispatch to Lead</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    bulkSendBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        shadowOpacity: 0.2,
        shadowRadius: 4,
        elevation: 3,
    },
    bulkSendBtnText: { color: "#fff", fontSize: 11, fontWeight: "900" },
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    noData: { fontSize: 16, fontWeight: "700" },

    miniBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    tagChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
    tagChipText: { fontSize: 10.5, fontWeight: "800" },

    tabContent: { flex: 1 },
    innerScroll: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 100 },
    card: { borderRadius: 16, padding: 13, marginBottom: 12, borderWidth: 1 },
    cardTitle: { fontSize: 15.5, fontWeight: "700", marginBottom: 14 },
    sectionHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },
    sectionHeaderRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 14,
        gap: 8,
    },
    sectionTitleGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flex: 1,
    },
    sectionIconBadge: {
        width: 28,
        height: 28,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    sectionCountText: {
        fontSize: 14,
        fontWeight: "700",
    },
    navyMiniPill: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 9,
    },
    navyMiniPillText: {
        color: "#FFFFFF",
        fontSize: 11,
        fontWeight: "700",
    },
    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: {
        color: "#2563EB",
        fontSize: 12,
        fontWeight: "700",
    },
    themedEmptyBox: {
        padding: 28,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: "center",
        gap: 8,
    },
    themedEmptyText: {
        fontSize: 13,
        fontWeight: "600",
        textAlign: "center",
    },
    addressCallout: {
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    addressCalloutHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginBottom: 6,
    },
    addressCalloutLabel: {
        fontSize: 12,
        fontWeight: "700",
    },
    addressCalloutText: {
        fontSize: 13,
        lineHeight: 19,
        fontWeight: "500",
    },
    proBanner: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
    },
    proDesignation: {
        fontSize: 16,
        fontWeight: "800",
    },
    proCompanyRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 4,
    },
    proCompanyText: {
        fontSize: 14,
        fontWeight: "700",
    },
    bioNoteBox: {
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        borderLeftWidth: 3,
    },
    bioNoteText: {
        fontSize: 13,
        lineHeight: 19,
        fontStyle: "italic",
    },

    infoRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 10,
        borderBottomWidth: 1,
    },
    infoLabelGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
    },
    infoIconBadge: {
        width: 26,
        height: 26,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
    },
    infoLabel: { fontSize: 13, fontWeight: "500" },
    infoValue: { fontSize: 13.5, fontWeight: "700", flexShrink: 1, textAlign: "right", marginLeft: 12 },

    emptyText: { textAlign: "center", padding: 20, fontSize: 13 },

    matchItem: { flexDirection: "row", paddingVertical: 18, borderBottomWidth: 1 },
    matchCardItem: {
        flexDirection: "row",
        padding: 14,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 10,
    },
    matchLeft: { flex: 1, minWidth: 0 },
    matchUnit: { fontSize: 14, fontWeight: "800" },
    matchProject: { fontSize: 12, fontWeight: "600", marginTop: 2 },
    matchDetailScroll: { marginTop: 8, maxHeight: 28 },
    matchDetailTags: { flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 8 },
    matchDetailTag: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    matchDetailTagText: { fontSize: 9.5, fontWeight: "700" },

    inventoryCardItem: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 14,
        marginBottom: 10,
    },
    inventoryCardInner: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
    },
    inventoryTitleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginBottom: 6,
    },
    inventoryUnitTitle: {
        fontSize: 15,
        fontWeight: "800",
        flex: 1,
    },
    inventoryMetaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 4,
    },
    inventoryMetaText: {
        fontSize: 12.5,
        fontWeight: "600",
    },
    inventoryRightCol: {
        alignItems: "flex-end",
        justifyContent: "space-between",
        minHeight: 64,
    },
    inventoryRolePill: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 7,
    },
    inventoryPriceText: {
        fontSize: 15.5,
        fontWeight: "800",
        marginTop: 10,
    },

    navyIntelBanner: {
        backgroundColor: "#0B1E3D",
        borderRadius: 14,
        padding: 14,
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 12,
    },
    navyIntelCol: {
        flex: 1,
    },
    navyIntelDivider: {
        width: 1,
        height: 32,
        backgroundColor: "rgba(255,255,255,0.14)",
        marginHorizontal: 14,
    },
    navyIntelLabel: {
        fontSize: 9.5,
        fontWeight: "700",
        color: "#94A3B8",
        letterSpacing: 0.6,
        marginBottom: 4,
    },
    navyIntelValue: {
        fontSize: 14,
        fontWeight: "800",
    },
    probBadgePill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 7,
    },
    riskBannerCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },

    docCardRow: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
        gap: 12,
    },
    docIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    docActionPill: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },

    scorePill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
    scorePillText: { fontSize: 10, fontWeight: "900" },

    miniActionBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },

    matchRight: { alignItems: "flex-end", justifyContent: "space-between", marginLeft: 10, gap: 8 },
    matchStickyShareBar: {
        position: "absolute",
        bottom: 28,
        left: 16,
        right: 88,
        alignItems: "flex-start",
        zIndex: 20,
    },
    matchStickyShareBtn: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: "rgba(96, 165, 250, 0.35)",
        shadowColor: "#0B1E3D",
        shadowOpacity: 0.32,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
    },
    matchPrice: { fontSize: 15, fontWeight: "900" },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    statusBadgeText: { fontSize: 10, fontWeight: "800" },

    fab: {
        position: "absolute",
        bottom: 28,
        right: 20,
        width: 56,
        height: 56,
        borderRadius: 28,
        justifyContent: "center",
        alignItems: "center",
        elevation: 8,
        shadowOpacity: 0.35,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 5 },
    },

    modalOverlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "flex-end",
    },
    modalContent: {
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        padding: 24,
        paddingBottom: 40,
    },
    modalHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 12,
    },
    modalTitle: { fontSize: 18, fontWeight: "900" },
    modalSubTitle: { fontSize: 13, lineHeight: 18, marginBottom: 20 },
    channelOption: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        padding: 16,
        borderRadius: 16,
        borderWidth: 1.5,
        marginBottom: 10,
    },
    channelLabel: { fontSize: 14, fontWeight: "700" },

    intelGrid: { flexDirection: "row", gap: 12, marginVertical: 15 },
    intelBox: {
        flex: 1,
        padding: 12,
        borderRadius: 12,
        backgroundColor: "rgba(0,0,0,0.02)",
        borderWidth: 1,
        borderColor: "rgba(0,0,0,0.05)",
    },
    intelLabel: { fontSize: 8, fontWeight: "800", letterSpacing: 0.5, marginBottom: 4 },
    intelValue: { fontSize: 13, fontWeight: "900" },
    playbook: { padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 5 },
    playbookTitle: { fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
    playbookText: { fontSize: 13, fontWeight: "700", lineHeight: 18 },
    probRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
    probDot: { width: 8, height: 8, borderRadius: 4 },
    probLabel: { flex: 1, fontSize: 12, fontWeight: "700" },
    probVal: { fontSize: 11, fontWeight: "800" },
    riskIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: "center", alignItems: "center" },
    riskStatus: { fontSize: 15, fontWeight: "900" },
    riskReason: { fontSize: 12, fontWeight: "600" },

    docItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
    docInfo: { flex: 1 },
    docName: { fontSize: 13, fontWeight: "600" },
    docMeta: { fontSize: 11, marginTop: 2 },
    confirmBtn: { padding: 14, borderRadius: 12, alignItems: "center", marginTop: 15 },
    confirmBtnText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
