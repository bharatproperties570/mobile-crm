import { useCallback, useEffect, useState, useRef } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Animated,
    Linking,
    Dimensions,
    Modal,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect, Link } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import api from "@/services/api";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { getUnifiedTimeline } from "@/services/activities.service";
import { getMatchingLeads, MatchTuneParams } from "@/services/leads.service";
import { UnifiedMatchCenter } from "@/components/detail/UnifiedMatchCenter";
import {
    getDealById,
    type Deal,
    sanitizeDeal,
    getDealAnalytics,
    closeDeal,
    verifyDeal,
    syncDealRentalMandate,
    markDealAsLost,
    reviveDeal,
} from "@/services/deals.service";
import { useAuthOptional } from "@/context/AuthContext";
import { emitSyncEvent, SyncEvents } from "@/utils/sync-events";
import {
    LossSummaryCard,
    TerminalClosureModal,
    RevivalPromptModal,
    isEntityLost,
    isManagerOrAdminUser,
} from "@/components/detail/TerminalLifecycleControls";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { getDealHealth } from "@/services/stageEngine.service";
import { getSizeLabel } from "@/utils/format.utils";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
    getDetailMemoryCache,
    getSeededDetailEntity,
    writeDetailSnapshot,
} from "@/utils/detailCache";
import { safeApiCall, safeApiCallSingle } from "@/services/api.helpers";
import DealPriceJourneyCard from "./components/DealPriceJourneyCard";
import { shareContent } from "@/utils/share";
import { DetailSkeleton } from "@/components/common/ListSkeleton";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import { useDetailTabSync } from "@/hooks/useDetailTabSync";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import JourneyIntel, {
    JourneyMilestoneDef,
    SelectedStageIntelPayload,
} from "@/components/detail/JourneyIntel";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import {
    UnitSpecificationsSection,
    BuiltupDetailsSection,
    LocationIntelligenceSection,
} from "@/components/detail/PropertySpecsSections";
import AuthorityVerificationSection from "@/components/detail/AuthorityVerificationSection";
import LiveBroadcastBoard from "@/components/marketing/LiveBroadcastBoard";
import {
    DetailCard,
    DetailEmptyBox,
    DetailInfoRow,
    DetailSectionHeader,
    DetailTabErrorBanner,
    LazyDetailTab,
} from "@/components/detail/DetailPrimitives";
import {
    filterPreviousOwnerHistory,
    OwnershipHistoryList,
    OwnershipListContent,
} from "@/components/detail/OwnershipSections";
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_deal_detail_";

const TABS = [
    "Activities",
    "Details",
    "Analysis",
    "Financial",
    "Marketing",
    "Location",
    "Authority",
    "Match",
    "Owner",
    "History",
    "Documents",
];

const DEAL_MILESTONES: JourneyMilestoneDef[] = [
    { id: "open", label: "Open", subStages: ["open", "new"], icon: "flag-outline", color: "#6366F1" },
    {
        id: "quote",
        label: "Quote",
        subStages: ["quote", "quoted"],
        icon: "calculator-outline",
        color: "#8B5CF6",
    },
    {
        id: "negotiation",
        label: "Nego",
        subStages: ["negotiation", "nego"],
        icon: "people-outline",
        color: "#F59E0B",
    },
    {
        id: "closed",
        label: "Closed",
        subStages: ["closed", "closed won", "won", "booked", "closed lost", "lost", "unqualified"],
        icon: "checkmark-circle-outline",
        color: "#10B981",
    },
];

function fmt(amount?: number): string {
    if (!amount) return "—";
    if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
    return `₹${amount.toLocaleString("en-IN")}`;
}

function lv(
    field: unknown,
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint: "Any", getLookupValue, findUser, findTeam, fallback: "—" });
}

function resolveNameFromObject(
    obj: any,
    fallback?: any,
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    if (obj) {
        const resolved = resolveDisplayValue(obj, { getLookupValue, findUser, findTeam, fallback: "" });
        if (resolved) return resolved;
    }
    return lv(fallback, getLookupValue, findUser, findTeam);
}

function extractScalarText(val: any, candidateKeys: string[]): string {
    if (typeof val === "string") return val.trim();
    if (typeof val === "number") return String(val);
    if (Array.isArray(val)) {
        for (const item of val) {
            const found = extractScalarText(item, candidateKeys);
            if (found) return found;
        }
        return "";
    }
    if (val && typeof val === "object") {
        for (const key of candidateKeys) {
            const found = extractScalarText(val[key], candidateKeys);
            if (found) return found;
        }
    }
    return "";
}

function resolvePhoneFromObject(obj: any): string {
    return extractScalarText(obj, ["mobile", "phone", "phones", "number", "value"]);
}

function resolveEmailFromObject(obj: any): string {
    return extractScalarText(obj, ["email", "emails", "address", "value"]);
}

function formatTimeAgo(dateString?: string) {
    if (!dateString) return "Never";
    const date = new Date(dateString);
    const now = new Date();
    const diffInSecs = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diffInSecs < 60) return "Just now";
    if (diffInSecs < 3600) return `${Math.floor(diffInSecs / 60)}m ago`;
    if (diffInSecs < 86400) return `${Math.floor(diffInSecs / 3600)}h ago`;
    return `${Math.floor(diffInSecs / 86400)}d ago`;
}

function getDealScore(deal: any, health: any, isDark = false) {
    if (health && typeof health.score === "number") {
        const color = health.score > 80 ? "#10B981" : health.score > 50 ? "#F59E0B" : "#EF4444";
        const bgOpacity = isDark ? "20" : "15";
        return { val: health.score, color, bg: color + bgOpacity };
    }

    if (typeof deal.dealProbability === "number") {
        let score = deal.dealProbability;
        const stage = lv(deal.stage).toLowerCase();
        if (stage === "negotiation") score += 10;
        if (stage === "booked") score += 30;
        score = Math.min(score, 100);
        const color = score > 80 ? "#10B981" : score > 50 ? "#F59E0B" : "#EF4444";
        const bgOpacity = isDark ? "20" : "15";
        return { val: score, color, bg: color + bgOpacity };
    }

    return null;
}

function getDealInsight(deal: any, activities: any[], health: any) {
    const stage = lv(deal.stage).toLowerCase();

    const lastActivity = activities?.[0];
    if (lastActivity) {
        const lastInMs = new Date(lastActivity.timestamp || lastActivity.createdAt).getTime();
        const daysSince = Math.floor((Date.now() - lastInMs) / (1000 * 60 * 60 * 24));
        if (daysSince > 7) {
            return `Engagement Gap Detected (${daysSince} days). High risk of deal stagnation. Immediate follow-up required.`;
        }
    }

    if (deal.stageChangedAt) {
        const stageDays = Math.floor((Date.now() - new Date(deal.stageChangedAt).getTime()) / (1000 * 60 * 60 * 24));
        if (stageDays > 14 && stage !== "booked") {
            return `Pipeline Friction: Deal has been in '${String(stage || "").toUpperCase()}' for ${stageDays} days. Consider re-evaluating terms.`;
        }
    }

    if (health?.insights?.length > 0) return health.insights[0];
    if (stage === "open") return "Intelligence suggests qualifying the requirement to accelerate to the Quoting phase.";
    if (stage === "negotiation") return "Strategic negotiation phase. Monitor document flow and price caps closely.";
    if (deal.dealProbability > 70) {
        return "Executive Confidence is High. Ensure all compliance documents are staged for closing.";
    }

    return "Intelligence is monitoring engagement. Ensure all property collateral has been dispatched.";
}

const STAGE_COLORS_LIGHT: Record<string, string> = {
    open: "#3B82F6",
    quote: "#8B5CF6",
    negotiation: "#F59E0B",
    closed: "#059669",
    won: "#10B981",
    lost: "#EF4444",
    unqualified: "#64748B",
};

const STAGE_COLORS_DARK: Record<string, string> = {
    open: "#60A5FA",
    quote: "#A78BFA",
    negotiation: "#FBBF24",
    closed: "#10B981",
    won: "#34D399",
    lost: "#F87171",
    unqualified: "#94A3B8",
};

export default function DealDetailScreen() {
    const { id, tab, ghost_unitNo, ghost_projectName, ghost_stage, ghost_amount, ghost_associate } =
        useLocalSearchParams<{
            id: string;
            tab?: string;
            ghost_unitNo?: string;
            ghost_projectName?: string;
            ghost_stage?: string;
            ghost_amount?: string;
            ghost_associate?: string;
        }>();
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A";
    const { trackCall } = useCallTracking();
    const { getLookupValue } = useLookup();
    const { findUser, findTeam } = useUsers();

    const initialCached = id ? getDetailMemoryCache<any>("deal", String(id))?.data : null;
    const initialSeeded = !initialCached && id ? getSeededDetailEntity<any>("deal", String(id)) : null;

    const [deal, setDeal] = useState<any>(() => {
        if (initialCached?.deal) return initialCached.deal;
        if (initialSeeded) return initialSeeded;
        if (ghost_unitNo) {
            return {
                _id: id,
                unitNo: ghost_unitNo,
                projectName: ghost_projectName,
                stage: ghost_stage,
                price: ghost_amount ? parseFloat(ghost_amount) : 0,
                associatedContact: { fullName: ghost_associate },
                isGhost: true,
            };
        }
        return null;
    });
    const [activities, setActivities] = useState<any[]>(() => initialCached?.activities || []);
    const [matchingLeads, setMatchingLeads] = useState<any[]>(() => initialCached?.matchingLeads || []);
    const [matchExcluded, setMatchExcluded] = useState<any[]>([]);
    const [matchSuggestions, setMatchSuggestions] = useState<any[]>([]);
    const [matchLoading, setMatchLoading] = useState(false);
    const hasInitialRenderData = Boolean(initialCached?.deal || initialSeeded || ghost_unitNo);
    const [loading, setLoading] = useState(!hasInitialRenderData);
    const hasRenderedRef = useRef(hasInitialRenderData);
    const {
        activeTab,
        setActiveTab,
        tabScrollViewRef,
        contentScrollViewRef,
        onTabPress,
        shouldRenderTab,
        scrollProps,
    } = useDetailTabSync({ tabCount: TABS.length, pageWidth: appWidth });
    const [tabErrors, setTabErrors] = useState<Record<string, string | null>>({});
    const [isActionModalVisible, setIsActionModalVisible] = useState(false);
    const [dealHealth, setDealHealth] = useState<{ score: number; label: string; color: string } | null>(
        () => initialCached?.dealHealth || null
    );
    const [valuation, setValuation] = useState<any>(() => initialCached?.valuation || null);
    const [valuationNotice, setValuationNotice] = useState<string | null>(null);
    const [showCostSheet, setShowCostSheet] = useState(false);
    const [selectedStageIntel, setSelectedStageIntel] = useState<SelectedStageIntelPayload | null>(null);
    const auth = useAuthOptional();
    const user = auth?.user ?? null;
    const [showMarkLostModal, setShowMarkLostModal] = useState(false);
    const [showReviveModal, setShowReviveModal] = useState(false);
    const [lifecycleSubmitting, setLifecycleSubmitting] = useState(false);
    const lastFetchRef = useRef<number>(0);

    const fadeAnim = useRef(new Animated.Value(hasInitialRenderData ? 1 : 0)).current;
    const [stageHistory, setStageHistory] = useState<any[]>(() => initialCached?.stageHistory || []);
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const [sanitizing, setSanitizing] = useState(false);
    const [analytics, setAnalytics] = useState<any>(null);

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Deal",
        entityId: id as string,
        legacyDocuments: deal?.documents || [],
    });
    const hasFocusedDocsRef = useRef<boolean>(false);

    const fetchAnalytics = async () => {
        const res = await safeApiCallSingle(() => getDealAnalytics(id as string));
        if (!res.error) {
            const raw: any = res.raw || res.data;
            setAnalytics(raw?.data || res.data);
        }
    };

    useEffect(() => {
        if (TABS[activeTab] === "Marketing") {
            fetchAnalytics();
        }
    }, [activeTab]);

    const handleSanitize = async () => {
        setSanitizing(true);
        const res = await safeApiCallSingle(() => sanitizeDeal(id as string));
        const raw: any = res.raw || res.data;
        if (!res.error && raw?.success) {
            setDeal({
                ...deal,
                broadcastMetadata: raw.data,
                shareableId: raw.shareableId,
            } as Deal);
            Alert.alert("Success", "Deal has been sanitized and is ready for broadcast.");
        }
        setSanitizing(false);
    };

    const handleGeneratePDF = async () => {
        if (!deal || !valuation) {
            Alert.alert("Incomplete Data", "Valuation data is required to generate a cost sheet.");
            return;
        }

        setGeneratingPdf(true);
        try {
            const html = `
                <html>
                <head>
                    <style>
                        body { font-family: 'Helvetica', sans-serif; padding: 40px; color: #1e293b; }
                        .header { border-bottom: 2px solid #0B1E3D; padding-bottom: 20px; margin-bottom: 30px; display: flex; justify-content: space-between; }
                        .logo { font-size: 24px; font-weight: 900; color: #0B1E3D; }
                        .title { font-size: 28px; font-weight: 800; text-align: center; margin-bottom: 40px; text-transform: uppercase; letter-spacing: 2px; }
                        .section { margin-bottom: 30px; }
                        .section-title { font-size: 14px; font-weight: 800; color: #64748b; margin-bottom: 15px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; text-transform: uppercase; }
                        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
                        .item { margin-bottom: 10px; }
                        .label { font-size: 10px; font-weight: 700; color: #94a3b8; text-transform: uppercase; }
                        .value { font-size: 14px; font-weight: 600; color: #1e293b; }
                        .cost-table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                        .cost-table th { text-align: left; background: #f8fafc; padding: 12px; font-size: 12px; color: #64748b; }
                        .cost-table td { padding: 12px; border-bottom: 1px solid #f1f5f9; font-size: 14px; }
                        .total-row { background: #0B1E3D; color: white; font-weight: 800; }
                        .total-row td { border: none; padding: 15px; font-size: 18px; }
                        .footer { margin-top: 60px; font-size: 10px; color: #94a3b8; text-align: center; }
                    </style>
                </head>
                <body>
                    <div class="header">
                        <div class="logo">BHARAT PROPERTIES</div>
                        <div style="text-align: right">
                            <div style="font-size: 12px; font-weight: 700">DATE: ${new Date().toLocaleDateString("en-IN")}</div>
                            <div style="font-size: 12px; color: #64748b">REF: ${deal.dealId || id?.slice(-6).toUpperCase()}</div>
                        </div>
                    </div>
                    <div class="title">Net Landed Cost Sheet</div>
                    <div class="section">
                        <div class="section-title">Property Details</div>
                        <div class="grid">
                            <div class="item"><div class="label">Project</div><div class="value">${projectName}</div></div>
                            <div class="item"><div class="label">Unit Number</div><div class="value">${unitNo}</div></div>
                            <div class="item"><div class="label">Type</div><div class="value">${unitType}</div></div>
                            <div class="item"><div class="label">Area</div><div class="value">${getSizeLabel(deal, getLookupValue) || "—"}</div></div>
                        </div>
                    </div>
                    <div class="section">
                        <div class="section-title">Financial Breakdown</div>
                        <table class="cost-table">
                            <tr><th>Description</th><th style="text-align: right">Amount</th></tr>
                            <tr><td>Base Property Value</td><td style="text-align: right">${fmt(deal.price)}</td></tr>
                            <tr><td>Stamp Duty</td><td style="text-align: right">${fmt(valuation?.stampDutyAmount)}</td></tr>
                            <tr><td>Registration Charges</td><td style="text-align: right">${fmt(valuation?.registrationAmount)}</td></tr>
                            <tr><td>Transfer Fees</td><td style="text-align: right">${fmt(valuation?.valuationData?.transferFees)}</td></tr>
                            ${valuation?.otherCharges ? `<tr><td>Other Charges</td><td style="text-align: right">${fmt(valuation.otherCharges)}</td></tr>` : ""}
                            <tr class="total-row"><td>TOTAL LANDED COST</td><td style="text-align: right">${fmt(valuation?.grandTotal || deal.price + (valuation?.totalGovtCharges || 0))}</td></tr>
                        </table>
                    </div>
                    <div class="section" style="margin-top: 50px;">
                        <div class="section-title">Ownership & Allocation</div>
                        <div class="grid">
                            <div class="item"><div class="label">Primary Party</div><div class="value">${buyer}</div></div>
                            <div class="item"><div class="label">Assigned Executive</div><div class="value">${assignedTo}</div></div>
                        </div>
                    </div>
                    <div class="footer">
                        This is a computer generated cost sheet from Bharat Properties CRM. Values are indicative and subject to final confirmation.
                    </div>
                </body>
                </html>
            `;

            const { uri } = await Print.printToFileAsync({ html });
            await Sharing.shareAsync(uri, { UTI: ".pdf", mimeType: "application/pdf" });
        } catch (error) {
            console.error("PDF Generation Error:", error);
            Alert.alert("Generation Failed", "Could not create PDF cost sheet.");
        } finally {
            setGeneratingPdf(false);
        }
    };

    const fetchData = useCallback(
        async (isRefresh = false) => {
            if (!id) return;
            const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
            const now = Date.now();
            if (!isRefresh && lastFetchRef.current && now - lastFetchRef.current < 120000) return;

            try {
                if (!hasRenderedRef.current) {
                    const cacheData = await AsyncStorage.getItem(cacheKey);
                    if (cacheData) {
                        const parsed = JSON.parse(cacheData);
                        if (parsed.deal) setDeal(parsed.deal);
                        if (parsed.activities) setActivities(parsed.activities);
                        if (parsed.matchingLeads) setMatchingLeads(parsed.matchingLeads);
                        if (parsed.dealHealth) setDealHealth(parsed.dealHealth);
                        if (parsed.valuation) setValuation(parsed.valuation);
                        if (parsed.stageHistory) setStageHistory(parsed.stageHistory);
                        hasRenderedRef.current = true;
                        setLoading(false);
                        fadeAnim.setValue(1);
                    }
                }

                // Phase 1 (Critical Path): Hydrate core deal immediately so screen never blocks on secondary tabs
                const nextErrors: Record<string, string | null> = {};
                const secondaryPromise = Promise.all([
                    getUnifiedTimeline("deal", id as string).catch((e) => {
                        nextErrors.activities = e?.message || "Failed to load deal activities";
                        console.warn("Timeline Fetch Error:", e);
                        return null;
                    }),
                    getMatchingLeads(id as string).catch((e) => {
                        nextErrors.match = e?.message || "Failed to load matching buyer leads";
                        console.warn("Match Fetch Error:", e);
                        return null;
                    }),
                    getDealHealth(id as string).catch((e) => {
                        nextErrors.analysis = e?.message || "Failed to load deal health score";
                        console.warn("Health Fetch Error:", e);
                        return null;
                    }),
                    api
                        .post("/valuation/calculate", { dealId: id, buyerGender: "male" })
                        .then((r) => {
                            setValuationNotice(null);
                            return r;
                        })
                        .catch((e) => {
                            const status = e?.response?.status;
                            const backendMsg = e?.response?.data?.message || e?.message || "";
                            if (status === 400 || status === 404) {
                                setValuationNotice(backendMsg || "Collector rate is not configured for this sector/property category.");
                            } else {
                                nextErrors.financial = backendMsg || "Failed to compute valuation";
                            }
                            console.warn("Valuation Notice/Error:", backendMsg || e);
                            return null;
                        }),
                    api.get(`/stage-engine/deals/${id}/history`).catch((e) => {
                        console.warn("History Fetch Error:", e);
                        return null;
                    }),
                ]);

                const dealRes = await getDealById(id as string).catch((e) => {
                    console.warn("Deal Fetch Error:", e);
                    return null;
                });
                const currentDeal = dealRes?.data ?? dealRes?.deal ?? dealRes;
                if (currentDeal) {
                    setDeal(currentDeal);
                    if (!hasRenderedRef.current) {
                        hasRenderedRef.current = true;
                        setLoading(false);
                        Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                    }
                }

                const [timelineRes, matchRes, healthRes, valuationRes, historyRes] = await secondaryPromise;
                setTabErrors(nextErrors);

                const currentActivities = Array.isArray(timelineRes?.data)
                    ? timelineRes.data
                    : Array.isArray(timelineRes)
                    ? timelineRes
                    : [];
                const currentMatchingLeads = Array.isArray(matchRes?.matchingLeads)
                    ? matchRes.matchingLeads
                    : Array.isArray(matchRes?.data?.matchingLeads)
                    ? matchRes.data.matchingLeads
                    : Array.isArray(matchRes?.data)
                    ? matchRes.data
                    : Array.isArray(matchRes)
                    ? matchRes
                    : [];
                const currentExcluded = Array.isArray(matchRes?.excluded) ? matchRes.excluded : [];
                const currentSuggestions = Array.isArray(matchRes?.suggestions) ? matchRes.suggestions : [];
                const currentHealth = healthRes?.score !== undefined ? healthRes : null;
                const currentValuation = valuationRes?.data?.data || null;
                const currentHistory = historyRes?.data?.stageHistory || [];

                setActivities(currentActivities);
                setMatchingLeads(currentMatchingLeads);
                setMatchExcluded(currentExcluded);
                setMatchSuggestions(currentSuggestions);
                setDealHealth(currentHealth);
                setValuation(currentValuation);
                setStageHistory(currentHistory);
                lastFetchRef.current = Date.now();

                if (currentDeal) {
                    writeDetailSnapshot("deal", String(id), {
                        deal: currentDeal,
                        activities: currentActivities,
                        matchingLeads: currentMatchingLeads,
                        dealHealth: currentHealth,
                        valuation: currentValuation,
                        stageHistory: currentHistory,
                        timestamp: Date.now(),
                    }).catch((e) => console.warn("Cache save error:", e));
                }

                if (!hasRenderedRef.current) {
                    hasRenderedRef.current = true;
                    Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                }
            } catch (error) {
                console.error("Deal Detail Fetch error:", error);
            } finally {
                setLoading(false);
            }
        },
        [id, fadeAnim]
    );

    const refreshMatches = useCallback(async (tune?: MatchTuneParams) => {
        if (!id) return;
        setMatchLoading(true);
        try {
            const matchRes = tune ? await getMatchingLeads(id as string, tune) : await getMatchingLeads(id as string);
            const list = Array.isArray(matchRes?.matchingLeads)
                ? matchRes.matchingLeads
                : Array.isArray(matchRes?.data?.matchingLeads)
                ? matchRes.data.matchingLeads
                : Array.isArray(matchRes?.data)
                ? matchRes.data
                : Array.isArray(matchRes)
                ? matchRes
                : [];
            setMatchingLeads(list);
            setMatchExcluded(Array.isArray(matchRes?.excluded) ? matchRes.excluded : []);
            setMatchSuggestions(Array.isArray(matchRes?.suggestions) ? matchRes.suggestions : []);
        } catch (err) {
            console.warn("Match Refresh Error:", err);
        } finally {
            setMatchLoading(false);
        }
    }, [id]);

    useEffect(() => {
        if (String(tab || "").toLowerCase() === "match") {
            const matchIdx = TABS.indexOf("Match");
            if (matchIdx >= 0) {
                setActiveTab(matchIdx);
                setTimeout(() => {
                    contentScrollViewRef.current?.scrollTo({ x: matchIdx * appWidth, animated: false });
                }, 50);
            }
        }
    }, [tab, appWidth, setActiveTab, contentScrollViewRef]);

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

    if (loading) {
        return (
            <View style={[styles.container, { backgroundColor: theme.background, paddingTop: 48 }]}>
                <DetailSkeleton />
            </View>
        );
    }
    if (!deal) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.textLight }]}>Deal not found</Text>
            </View>
        );
    }

    const stageLabel = lv(deal.stage, getLookupValue, findUser) || "Open";
    const stageColorMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
    const stageColor = stageColorMap[stageLabel.toLowerCase()] ?? "#2563EB";
    const score = getDealScore(deal, dealHealth, isDark);
    const insight = getDealInsight(deal, activities, dealHealth);

    const projectName =
        lv(deal.projectName, getLookupValue, findUser) !== "—"
            ? lv(deal.projectName, getLookupValue, findUser)
            : lv(deal.projectId, getLookupValue, findUser);
    const unitNo =
        lv(deal.unitNo || deal.unitNumber, getLookupValue, findUser) !== "—"
            ? lv(deal.unitNo || deal.unitNumber, getLookupValue, findUser)
            : lv(deal.inventoryId?.unitNumber || deal.inventoryId?.unitNo, getLookupValue, findUser);
    const unitType =
        lv(deal.unitType, getLookupValue, findUser) !== "—"
            ? lv(deal.unitType, getLookupValue, findUser)
            : lv(deal.inventoryId?.unitType, getLookupValue, findUser);
    const block =
        lv(deal.block, getLookupValue, findUser) !== "—"
            ? lv(deal.block, getLookupValue, findUser)
            : lv(deal.inventoryId?.block, getLookupValue, findUser);
    const assignedTo = lv(deal.assignedTo, getLookupValue, findUser);
    const intent = lv(deal.intent, getLookupValue, findUser);
    const dealIntentLabel = lv(deal?.dealIntent, getLookupValue, findUser);
    const resolvedIntent =
        dealIntentLabel !== "—" ? dealIntentLabel : intent !== "—" ? intent : "";
    const isRentalDeal = /rent|lease/i.test(resolvedIntent);

    const buyer = resolveNameFromObject(deal.partyStructure?.buyer, deal.owner, getLookupValue, findUser);
    const buyerPhone =
        resolvePhoneFromObject(deal.partyStructure?.buyer) ||
        resolvePhoneFromObject(deal.owner) ||
        resolvePhoneFromObject(deal.associatedContact) ||
        "";
    const buyerEmail =
        resolveEmailFromObject(deal.partyStructure?.buyer) ||
        resolveEmailFromObject(deal.owner) ||
        resolveEmailFromObject(deal.associatedContact) ||
        "";

    const heroAddressSummary = [
        projectName !== "—" ? projectName : "",
        block !== "—" ? block : "",
    ]
        .filter(Boolean)
        .join(" • ");

    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Deal",
                entityName: unitNo,
                actType: act.type,
                mobile: buyerPhone || undefined,
            },
        });
    };

    const heroActions: HeroActionItem[] = [
        {
            key: "call",
            label: "Call",
            icon: "call-outline",
            color: "#22C55E",
            onPress: () =>
                buyerPhone
                    ? trackCall(buyerPhone, id!, "Deal", buyer)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "whatsapp",
            label: "WhatsApp",
            icon: "logo-whatsapp",
            color: "#25D366",
            onPress: () =>
                buyerPhone
                    ? Linking.openURL(`https://wa.me/${buyerPhone.replace(/\D/g, "")}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "sms",
            label: "SMS",
            icon: "chatbubble-outline",
            color: "#FBBF24",
            onPress: () =>
                buyerPhone
                    ? Linking.openURL(`sms:${buyerPhone}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "email",
            label: "Email",
            icon: "mail-outline",
            color: "#38BDF8",
            onPress: () =>
                buyerEmail
                    ? Linking.openURL(`mailto:${buyerEmail}`)
                    : Alert.alert("No Email", "Email address not available"),
        },
        {
            key: "share",
            label: "Share",
            icon: "share-social-outline",
            color: "#CBD5E1",
            onPress: () =>
                shareContent({
                    title: "Deal Details",
                    message: [
                        `Deal: ${unitNo}${isRentalDeal && deal.floor ? ` · ${deal.floor}` : ""}`,
                        projectName && projectName !== "—" ? `Project: ${projectName}` : null,
                        `Price: ${fmt(deal.price)}`,
                        `Stage: ${stageLabel || "Open"}`,
                    ]
                        .filter(Boolean)
                        .join("\n"),
                }),
        },
        ...(isEntityLost(deal, stageLabel)
            ? [
                  {
                      key: "revive",
                      label: "Revive",
                      icon: (isManagerOrAdminUser(user) ? "refresh-circle-outline" : "lock-closed-outline") as any,
                      color: isManagerOrAdminUser(user) ? "#10B981" : "#94A3B8",
                      onPress: () => {
                          if (!isManagerOrAdminUser(user)) {
                              Alert.alert("Permission Denied", "Only Managers or Admins can revive a lost deal.");
                              return;
                          }
                          setShowReviveModal(true);
                      },
                  },
              ]
            : []),
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Deal Details"
                onBack={() =>
                    router.canGoBack() ? router.back() : router.push("/(tabs)/deals")
                }
                name={unitNo}
                nameTag={
                    [
                        unitType !== "—" ? unitType : "",
                        isRentalDeal && deal.floor ? String(deal.floor) : "",
                    ].filter(Boolean).join(" • ") || undefined
                }
                code={
                    deal.dealNo
                        ? `#${deal.dealNo}`
                        : deal.dealId
                        ? `#${deal.dealId}`
                        : `#${String(id).slice(-6).toUpperCase()}`
                }
                badgeLabel={
                    dealHealth?.label || (resolvedIntent && resolvedIntent !== "—" ? resolvedIntent : "Deal")
                }
                badgeColor={score?.color || "#2563EB"}
                scoreValue={dealHealth?.score ?? score?.val}
                scoreColor={score?.color || "#64748B"}
                isLive={Boolean(deal.isPublished)}
                phonesText={
                    buyerPhone
                        ? buyer && buyer !== "—"
                            ? `${buyer} · ${buyerPhone}`
                            : buyerPhone
                        : buyer && buyer !== "—"
                        ? buyer
                        : undefined
                }
                onPhonePress={() =>
                    buyerPhone
                        ? trackCall(buyerPhone, id!, "Deal", buyer)
                        : Alert.alert("No Phone", "Contact number not available")
                }
                emailsText={buyerEmail || undefined}
                onEmailPress={() =>
                    buyerEmail
                        ? Linking.openURL(`mailto:${buyerEmail}`)
                        : Alert.alert("No Email", "Email address not available")
                }
                addressText={heroAddressSummary || undefined}
                headerMiddleContent={
                    <JourneyIntel
                        milestones={DEAL_MILESTONES}
                        resolvedStage={stageLabel}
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

            {/* Horizontal Swipeable Content */}
            <ScrollView
                ref={contentScrollViewRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                {...scrollProps}
                style={{ flex: 1 }}
            >
                {/* 0. Activities */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    {tabErrors.activities ? (
                        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
                            <DetailTabErrorBanner message={tabErrors.activities} onRetry={() => fetchData(true)} />
                        </View>
                    ) : null}
                    <ActivityTimelineTab
                        activities={activities}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Deal`)}
                    />
                </View>

                {/* 1. Details */}
                <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <LossSummaryCard
                            closingDetails={deal?.closingDetails}
                            stageLabel={stageLabel}
                            entityType="Deal"
                        />
                        <DetailCard>
                            <DetailSectionHeader
                                title="Marketing & Assignment"
                                icon="people-outline"
                                color="#2563EB"
                            />
                            <DetailInfoRow
                                label="Assigned To"
                                value={assignedTo}
                                icon="person-circle-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <DetailInfoRow
                                label="Team(s)"
                                value={
                                    Array.isArray(deal.teams) && deal.teams.length > 0
                                        ? lv(deal.teams, getLookupValue, findUser, findTeam)
                                        : lv(deal.team, getLookupValue, findUser, findTeam)
                                }
                                icon="people-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Deal Intent"
                                value={resolvedIntent || "—"}
                                icon="flag-outline"
                                iconColor="#EC4899"
                            />
                            <DetailInfoRow
                                label="Primary Party"
                                value={buyer}
                                icon="person-outline"
                                iconColor="#0891B2"
                            />
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Property Identity"
                                icon="business-outline"
                                color="#2563EB"
                            />
                            <DetailInfoRow
                                label="Project"
                                value={projectName}
                                icon="business-outline"
                                iconColor="#2563EB"
                            />
                            {isRentalDeal && deal.floor ? (
                                <DetailInfoRow
                                    label="Scoped Floor"
                                    value={String(deal.floor)}
                                    icon="layers-outline"
                                    iconColor="#059669"
                                />
                            ) : null}
                            <DetailInfoRow
                                label="Block"
                                value={block}
                                icon="grid-outline"
                                iconColor="#8B5CF6"
                            />
                        </DetailCard>

                        <UnitSpecificationsSection
                            item={deal}
                            linkedInventory={deal.inventoryId}
                        />

                        <BuiltupDetailsSection
                            item={deal}
                            linkedInventory={deal.inventoryId}
                            onEdit={() => router.push(`/add-builtup-details?id=${id}&type=Deal`)}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 2. Analysis */}
                <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabContent} error={tabErrors.analysis} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* Navy Insight Card matching Lead Intelligence UI */}
                        <View style={styles.navyInsightBanner}>
                            <View style={styles.navyInsightTop}>
                                <View style={[styles.insightIconBox, { backgroundColor: (score?.color || "#64748B") + "25" }]}>
                                    <Ionicons name="analytics" size={18} color={score?.color || "#64748B"} />
                                </View>
                                <Text style={[styles.navyInsightScore, { color: score?.color || "#94A3B8" }]}>
                                    {score ? `${score.val}% Confidence Score` : "Confidence Not Scored"}
                                </Text>
                            </View>
                            <Text style={styles.navyInsightText}>{insight}</Text>
                        </View>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Command Center Analysis"
                                icon="speedometer-outline"
                                color="#2563EB"
                            />
                            <DetailInfoRow
                                label="Probability"
                                value={typeof deal.dealProbability === "number" ? `${deal.dealProbability}%` : "Not scored"}
                                icon="trending-up-outline"
                                iconColor="#10B981"
                                accent={typeof deal.dealProbability === "number"}
                            />
                            <DetailInfoRow
                                label="Stage Duration"
                                value={`${formatTimeAgo(deal.stageChangedAt || deal.createdAt)} in ${stageLabel}`}
                                icon="time-outline"
                                iconColor="#3B82F6"
                            />
                            <DetailInfoRow
                                label="Last Engagement"
                                value={formatTimeAgo(activities[0]?.createdAt)}
                                icon="chatbubble-ellipses-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Forecast Category"
                                value={deal.forecastCategory || "Pipeline"}
                                icon="cloud-outline"
                                iconColor="#0891B2"
                            />
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Financial */}
                <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabContent} error={isRentalDeal ? undefined : tabErrors.financial} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {!isRentalDeal && <DealPriceJourneyCard dealId={id as string} deal={deal} />}

                        {isRentalDeal ? (
                            <>
                                <DetailCard>
                                    <DetailSectionHeader
                                        title="Rental & Lease Commercials"
                                        icon="key-outline"
                                        color="#0F766E"
                                    />
                                    <DetailInfoRow
                                        label="Monthly Rent"
                                        value={fmt(deal.financialDetails?.monthlyRent ?? deal.price)}
                                        icon="cash-outline"
                                        iconColor="#10B981"
                                        accent
                                    />
                                    <DetailInfoRow
                                        label="Security Deposit"
                                        value={fmt(deal.financialDetails?.securityDeposit ?? deal.rentalConfig?.expectedSecurityDeposit)}
                                        icon="shield-checkmark-outline"
                                        iconColor="#2563EB"
                                    />
                                    <DetailInfoRow
                                        label="Maintenance Charges"
                                        value={deal.rentalConfig?.maintenanceCharges ? fmt(deal.rentalConfig.maintenanceCharges) : "—"}
                                        icon="construct-outline"
                                        iconColor="#0891B2"
                                    />
                                    <DetailInfoRow
                                        label="Lease Term"
                                        value={deal.financialDetails?.leaseTermMonths ? `${deal.financialDetails.leaseTermMonths} Months` : "—"}
                                        icon="calendar-outline"
                                        iconColor="#8B5CF6"
                                    />
                                    <DetailInfoRow
                                        label="Lock-In Period"
                                        value={deal.financialDetails?.lockInMonths != null ? `${deal.financialDetails.lockInMonths} Months` : "—"}
                                        icon="lock-closed-outline"
                                        iconColor="#D97706"
                                    />
                                    <DetailInfoRow
                                        label="Annual Escalation"
                                        value={deal.financialDetails?.escalationPercent != null ? `${deal.financialDetails.escalationPercent}%` : "—"}
                                        icon="trending-up-outline"
                                        iconColor="#059669"
                                    />
                                    <DetailInfoRow
                                        label="Preferred Tenant Profile"
                                        value={deal.rentalConfig?.preferredTenantType || "Any"}
                                        icon="people-outline"
                                        iconColor="#6366F1"
                                    />
                                    <TouchableOpacity
                                        style={[styles.sharePdfInline, { backgroundColor: "#0F766E", marginTop: 12 }]}
                                        onPress={() => router.push(`/add-booking?dealId=${id}`)}
                                    >
                                        <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
                                        <Text style={styles.sharePdfInlineText}>Reserve / Convert to Rental Tenancy</Text>
                                    </TouchableOpacity>
                                </DetailCard>
                            </>
                        ) : (
                        <>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Pricing Architecture"
                                icon="cash-outline"
                                color="#10B981"
                            />
                            <DetailInfoRow
                                label="Estimated Value"
                                value={fmt(deal.price)}
                                icon="cash-outline"
                                iconColor="#10B981"
                                accent
                            />
                            <DetailInfoRow
                                label="Quoted Amount"
                                value={fmt(deal.quotePrice)}
                                icon="pricetag-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Transaction Flow"
                                value={lv(deal.transactionType, getLookupValue, findUser)}
                                icon="swap-horizontal-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Flexible Portion"
                                value={deal.flexiblePercentage ? `${deal.flexiblePercentage}%` : "—"}
                                icon="pie-chart-outline"
                                iconColor="#D97706"
                            />
                        </DetailCard>

                        <TouchableOpacity
                            style={[
                                styles.costSheetHeader,
                                {
                                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                                    borderColor: theme.border,
                                },
                            ]}
                            onPress={() => setShowCostSheet(!showCostSheet)}
                        >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                                <View style={[styles.sectionIconBox, { backgroundColor: "#2563EB15" }]}>
                                    <Ionicons name="document-text-outline" size={16} color="#2563EB" />
                                </View>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>
                                    Net Landed Cost Sheet
                                </Text>
                            </View>
                            <Ionicons
                                name={showCostSheet ? "chevron-up" : "chevron-down"}
                                size={20}
                                color={theme.textLight}
                            />
                        </TouchableOpacity>

                        {showCostSheet && (
                            <View
                                style={[
                                    styles.costSheetContent,
                                    {
                                        backgroundColor: isDark ? theme.card : "#FFFFFF",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                {valuationNotice ? (
                                    <View style={{ backgroundColor: isDark ? "rgba(245,158,11,0.14)" : "#FFFBEB", borderColor: "#F59E0B", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10 }}>
                                        <Text style={{ color: isDark ? "#FCD34D" : "#92400E", fontSize: 12, fontWeight: "700" }}>
                                            {valuationNotice}
                                        </Text>
                                    </View>
                                ) : null}
                                <DetailInfoRow label="Collector Value" value={fmt(valuation?.collectorValue)} />
                                <DetailInfoRow label="Stamp Duty" value={fmt(valuation?.stampDutyAmount)} />
                                <DetailInfoRow label="Registration" value={fmt(valuation?.registrationAmount)} />
                                <DetailInfoRow
                                    label="Transfer Fees"
                                    value={fmt(valuation?.valuationData?.transferFees)}
                                />
                                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                                <DetailInfoRow
                                    label="NET LANDED COST"
                                    value={fmt(
                                        valuation?.grandTotal ||
                                            deal.price + (valuation?.totalGovtCharges || 0)
                                    )}
                                    accent
                                />
                                <TouchableOpacity
                                    style={[
                                        styles.sharePdfInline,
                                        { backgroundColor: "#0B1E3D" },
                                    ]}
                                    onPress={handleGeneratePDF}
                                    disabled={generatingPdf}
                                >
                                    {generatingPdf ? (
                                        <ActivityIndicator size="small" color="#FFFFFF" />
                                    ) : (
                                        <>
                                            <Ionicons name="share-outline" size={16} color="#60A5FA" />
                                            <Text style={styles.sharePdfInlineText}>
                                                Share Cost Sheet as PDF
                                            </Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                            </View>
                        )}
                        </>
                        )}

                        <DetailCard style={{ marginTop: 14 }}>
                            <DetailSectionHeader
                                title="Negotiation History"
                                icon="git-compare-outline"
                                color="#F59E0B"
                                count={deal.negotiationRounds?.length || 0}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() => router.push(`/add-offer?dealId=${id}`)}
                                        style={styles.headerAddPill}
                                    >
                                        <Text style={styles.headerAddPillText}>+ New Offer</Text>
                                    </TouchableOpacity>
                                }
                            />

                            {!deal.negotiationRounds || deal.negotiationRounds.length === 0 ? (
                                <DetailEmptyBox icon="git-compare-outline" message="No offers recorded yet." />
                            ) : (
                                deal.negotiationRounds.map((round: any, i: number) => (
                                    <View
                                        key={i}
                                        style={[
                                            styles.offerRound,
                                            {
                                                backgroundColor: isDark
                                                    ? "rgba(255,255,255,0.03)"
                                                    : "#F8FAFC",
                                                borderColor: theme.border,
                                            },
                                        ]}
                                    >
                                        <View style={styles.offerHeader}>
                                            <Text style={[styles.offerRoundLabel, { color: "#2563EB" }]}>
                                                ROUND {round.round || i + 1}
                                            </Text>
                                            <Text style={[styles.offerDate, { color: theme.textSecondary }]}>
                                                {new Date(round.date).toLocaleDateString()}
                                            </Text>
                                        </View>
                                        <View style={styles.offerDataRow}>
                                            <View>
                                                <Text style={[styles.offerLabel, { color: theme.textSecondary }]}>
                                                    PROSPECT OFFER
                                                </Text>
                                                <Text style={[styles.offerValue, { color: theme.text }]}>
                                                    {fmt(round.buyerOffer)}
                                                </Text>
                                            </View>
                                            <View style={{ alignItems: "flex-end" }}>
                                                <Text style={[styles.offerLabel, { color: theme.textSecondary }]}>
                                                    COUNTER OFFER
                                                </Text>
                                                <Text style={[styles.offerValue, { color: theme.text }]}>
                                                    {fmt(round.ownerCounter)}
                                                </Text>
                                            </View>
                                        </View>
                                        <View
                                            style={{
                                                marginTop: 10,
                                                flexDirection: "row",
                                                justifyContent: "space-between",
                                                alignItems: "center",
                                            }}
                                        >
                                            <View
                                                style={{
                                                    paddingHorizontal: 8,
                                                    paddingVertical: 3,
                                                    borderRadius: 6,
                                                    backgroundColor:
                                                        round.status === "Accepted" ? "#10B98118" : "#F59E0B18",
                                                }}
                                            >
                                                <Text
                                                    style={{
                                                        fontSize: 9.5,
                                                        fontWeight: "800",
                                                        color:
                                                            round.status === "Accepted"
                                                                ? "#059669"
                                                                : "#D97706",
                                                    }}
                                                >
                                                    {String(round.status || "PENDING").toUpperCase()}
                                                </Text>
                                            </View>
                                            <Text
                                                style={{
                                                    fontSize: 11.5,
                                                    color: theme.textSecondary,
                                                    fontStyle: "italic",
                                                }}
                                            >
                                                By: {round.offerBy || "Prospect"}
                                            </Text>
                                        </View>
                                        {!!round.notes && (
                                            <Text
                                                style={{
                                                    fontSize: 12,
                                                    color: theme.textSecondary,
                                                    marginTop: 8,
                                                    padding: 10,
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#FFFFFF",
                                                    borderRadius: 8,
                                                }}
                                            >
                                                {round.notes}
                                            </Text>
                                        )}
                                    </View>
                                ))
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 4. Marketing & Broadcast */}
                <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* Promote Studio Card (6 Social Platforms + 11 Portals) */}
                        <DetailCard>
                            <DetailSectionHeader
                                title="Promote Studio (Social & Portals)"
                                icon="share-social-outline"
                                color="#7C3AED"
                            />
                            <Text style={{ color: theme.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
                                Publish AI-written listings with Anti-Poaching Privacy Guard to Facebook, Instagram,
                                LinkedIn, Google Business, YouTube, X, or syndicate across 11 Indian property portals.
                            </Text>
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
                                {["Facebook", "Instagram", "LinkedIn", "Google Business", "YouTube", "X / 11 Portals"].map((ch) => (
                                    <View
                                        key={ch}
                                        style={{
                                            backgroundColor: "#7C3AED15",
                                            paddingHorizontal: 9,
                                            paddingVertical: 4,
                                            borderRadius: 8,
                                        }}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: "800", color: "#7C3AED" }}>{ch}</Text>
                                    </View>
                                ))}
                            </View>
                            <TouchableOpacity
                                style={[styles.primaryBtn, { backgroundColor: "#7C3AED", flexDirection: "row", justifyContent: "center", gap: 8 }]}
                                onPress={() => router.push(`/promote-studio?dealId=${id}&type=Deal`)}
                                activeOpacity={0.85}
                            >
                                <Ionicons name="megaphone-outline" size={18} color="#FFFFFF" />
                                <Text style={styles.primaryBtnText}>Open Promote Studio</Text>
                            </TouchableOpacity>
                        </DetailCard>

                        {!deal.broadcastMetadata?.isReady ? (
                            <DetailCard style={{ alignItems: "center", padding: 28 }}>
                                <View style={[styles.sectionIconBox, { width: 52, height: 52, borderRadius: 16, backgroundColor: "#2563EB15", marginBottom: 14 }]}>
                                    <Ionicons name="shield-checkmark-outline" size={28} color="#2563EB" />
                                </View>
                                <Text style={[styles.cardTitle, { color: theme.text, textAlign: "center", marginBottom: 6 }]}>
                                    Ready for Broadcast?
                                </Text>
                                <Text
                                    style={{
                                        color: theme.textSecondary,
                                        textAlign: "center",
                                        marginBottom: 22,
                                        fontSize: 13.5,
                                        lineHeight: 20,
                                    }}
                                >
                                    Sanitize this deal to remove sensitive owner information and create a
                                    professional broker-ready listing.
                                </Text>
                                <TouchableOpacity
                                    style={[styles.primaryBtn, { backgroundColor: "#0B1E3D", width: "100%" }]}
                                    onPress={handleSanitize}
                                    disabled={sanitizing}
                                >
                                    {sanitizing ? (
                                        <ActivityIndicator color="#fff" />
                                    ) : (
                                        <Text style={styles.primaryBtnText}>Sanitize & Prepare</Text>
                                    )}
                                </TouchableOpacity>
                            </DetailCard>
                        ) : (
                            <View>
                                <DetailCard>
                                    <DetailSectionHeader
                                        title="Broadcast Preview"
                                        icon="megaphone-outline"
                                        color="#2563EB"
                                        rightElement={
                                            <TouchableOpacity onPress={handleSanitize} style={styles.headerAddPill}>
                                                <Ionicons name="refresh" size={16} color="#2563EB" />
                                            </TouchableOpacity>
                                        }
                                    />
                                    <View style={[styles.navyMiniPill, { backgroundColor: "#0B1E3D", alignSelf: "flex-start", marginBottom: 12 }]}>
                                        <Text style={styles.navyMiniPillText}>ID: {deal.shareableId}</Text>
                                    </View>

                                    <View
                                        style={[
                                            styles.previewContainer,
                                            {
                                                backgroundColor: isDark
                                                    ? "rgba(255,255,255,0.03)"
                                                    : "#F8FAFC",
                                                borderColor: theme.border,
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.previewTitle, { color: theme.text }]}>
                                            {deal.broadcastMetadata.title}
                                        </Text>
                                        <Text style={[styles.previewPrice, { color: "#2563EB" }]}>
                                            {deal.broadcastMetadata.price}
                                        </Text>
                                        <View style={styles.previewLocationRow}>
                                            <Ionicons name="location" size={14} color="#EF4444" />
                                            <Text style={[styles.previewLocation, { color: theme.textSecondary }]}>
                                                {deal.broadcastMetadata.location}
                                            </Text>
                                        </View>
                                        <Text style={[styles.previewDesc, { color: theme.textSecondary }]}>
                                            {deal.broadcastMetadata.description}
                                        </Text>

                                        <View
                                            style={{
                                                flexDirection: "row",
                                                flexWrap: "wrap",
                                                gap: 8,
                                                marginTop: 12,
                                            }}
                                        >
                                            {deal.broadcastMetadata.features?.map((f: string, i: number) => (
                                                <View
                                                    key={i}
                                                    style={{
                                                        backgroundColor: "#2563EB15",
                                                        paddingHorizontal: 8,
                                                        paddingVertical: 4,
                                                        borderRadius: 6,
                                                    }}
                                                >
                                                    <Text
                                                        style={{
                                                            color: "#2563EB",
                                                            fontSize: 10,
                                                            fontWeight: "800",
                                                        }}
                                                    >
                                                        {f.toUpperCase()}
                                                    </Text>
                                                </View>
                                            ))}
                                        </View>
                                    </View>

                                    <View style={{ marginTop: 16 }}>
                                        <Link href={`/marketing-broadcast?dealId=${id}`} asChild>
                                            <TouchableOpacity
                                                style={StyleSheet.flatten([styles.primaryBtn, { backgroundColor: "#0B1E3D", flexDirection: "row", justifyContent: "center", gap: 8 }])}
                                            >
                                                <Ionicons name="megaphone-outline" size={18} color="#60A5FA" />
                                                <Text style={styles.primaryBtnText}>
                                                    Launch Broadcast Campaign
                                                </Text>
                                            </TouchableOpacity>
                                        </Link>
                                    </View>
                                </DetailCard>

                                {analytics && analytics.total > 0 && (
                                    <DetailCard>
                                        <DetailSectionHeader
                                            title="Real-time Performance"
                                            icon="stats-chart-outline"
                                            color="#10B981"
                                        />
                                        <View style={styles.statsGrid}>
                                            <View style={styles.statBox}>
                                                <Text style={[styles.statVal, { color: theme.text }]}>
                                                    {analytics.total}
                                                </Text>
                                                <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                                                    REACH
                                                </Text>
                                            </View>
                                            <View style={styles.statBox}>
                                                <Text style={[styles.statVal, { color: "#10B981" }]}>
                                                    {analytics.delivered}
                                                </Text>
                                                <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                                                    DELIVERED
                                                </Text>
                                            </View>
                                            <View style={styles.statBox}>
                                                <Text style={[styles.statVal, { color: "#2563EB" }]}>
                                                    {analytics.read}
                                                </Text>
                                                <Text style={[styles.statLabel, { color: theme.textSecondary }]}>
                                                    READ
                                                </Text>
                                            </View>
                                        </View>

                                        <View style={{ marginTop: 18, gap: 10 }}>
                                            <View>
                                                <View
                                                    style={{
                                                        flexDirection: "row",
                                                        justifyContent: "space-between",
                                                        marginBottom: 4,
                                                    }}
                                                >
                                                    <Text
                                                        style={{
                                                            fontSize: 11,
                                                            fontWeight: "700",
                                                            color: theme.textSecondary,
                                                        }}
                                                    >
                                                        DELIVERY RATE
                                                    </Text>
                                                    <Text
                                                        style={{
                                                            fontSize: 11,
                                                            fontWeight: "800",
                                                            color: theme.text,
                                                        }}
                                                    >
                                                        {Math.round(
                                                            (analytics.delivered / analytics.total) * 100
                                                        )}
                                                        %
                                                    </Text>
                                                </View>
                                                <View
                                                    style={{
                                                        height: 6,
                                                        backgroundColor: theme.border,
                                                        borderRadius: 3,
                                                        overflow: "hidden",
                                                    }}
                                                >
                                                    <View
                                                        style={{
                                                            width: `${(analytics.delivered / analytics.total) * 100}%`,
                                                            height: "100%",
                                                            backgroundColor: "#10B981",
                                                        }}
                                                    />
                                                </View>
                                            </View>
                                            <View>
                                                <View
                                                    style={{
                                                        flexDirection: "row",
                                                        justifyContent: "space-between",
                                                        marginBottom: 4,
                                                    }}
                                                >
                                                    <Text
                                                        style={{
                                                            fontSize: 11,
                                                            fontWeight: "700",
                                                            color: theme.textSecondary,
                                                        }}
                                                    >
                                                        ENGAGEMENT (READ)
                                                    </Text>
                                                    <Text
                                                        style={{
                                                            fontSize: 11,
                                                            fontWeight: "800",
                                                            color: theme.text,
                                                        }}
                                                    >
                                                        {Math.round((analytics.read / analytics.total) * 100)}%
                                                    </Text>
                                                </View>
                                                <View
                                                    style={{
                                                        height: 6,
                                                        backgroundColor: theme.border,
                                                        borderRadius: 3,
                                                        overflow: "hidden",
                                                    }}
                                                >
                                                    <View
                                                        style={{
                                                            width: `${(analytics.read / analytics.total) * 100}%`,
                                                            height: "100%",
                                                            backgroundColor: "#2563EB",
                                                        }}
                                                    />
                                                </View>
                                            </View>
                                        </View>
                                    </DetailCard>
                                )}
                            </View>
                        )}

                        {/* Social Post History */}
                        {(() => {
                            const socialPosts = (Array.isArray(activities) ? activities : []).filter((a: any) =>
                                String(a?.type || "").toLowerCase().includes("social")
                            );
                            return (
                                <DetailCard>
                                    <DetailSectionHeader
                                        title="Social Post History"
                                        icon="share-outline"
                                        color="#EC4899"
                                        count={socialPosts.length}
                                    />
                                    {socialPosts.length === 0 ? (
                                        <DetailEmptyBox
                                            icon="share-outline"
                                            message="No social posts published yet for this deal."
                                        />
                                    ) : (
                                        socialPosts.slice(0, 8).map((post: any, idx: number) => {
                                            const plat = String(post?.metadata?.details?.platform || post?.details?.platform || "Social").toUpperCase();
                                            const postTime = post?.timestamp || post?.createdAt;
                                            return (
                                                <View
                                                    key={post._id || idx}
                                                    style={{
                                                        paddingVertical: 10,
                                                        borderBottomWidth: idx < socialPosts.length - 1 ? 1 : 0,
                                                        borderBottomColor: theme.border,
                                                        gap: 4,
                                                    }}
                                                >
                                                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                                                        <Text style={{ fontSize: 12, fontWeight: "800", color: "#EC4899" }}>{plat}</Text>
                                                        {!!postTime && (
                                                            <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                                                                {new Date(postTime).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                                                            </Text>
                                                        )}
                                                    </View>
                                                    <Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }} numberOfLines={1}>
                                                        {post.title || post.subject || "Published Social Post"}
                                                    </Text>
                                                    {!!post.description && (
                                                        <Text style={{ fontSize: 12, color: theme.textSecondary }} numberOfLines={2}>
                                                            {post.description}
                                                        </Text>
                                                    )}
                                                </View>
                                            );
                                        })
                                    )}
                                </DetailCard>
                            );
                        })()}

                        <LiveBroadcastBoard dealId={String(id || "")} />
                    </ScrollView>
                </LazyDetailTab>

                {/* 5. Location */}
                <LazyDetailTab active={shouldRenderTab(5)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <LocationIntelligenceSection
                            item={deal}
                            linkedInventory={deal.inventoryId}
                            onEditLocation={
                                deal.inventoryId?._id
                                    ? () => router.push(`/add-inventory?id=${deal.inventoryId._id}&step=2`)
                                    : undefined
                            }
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 6. Authority */}
                <LazyDetailTab active={shouldRenderTab(6)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <AuthorityVerificationSection
                            inventory={
                                deal.inventoryId && typeof deal.inventoryId === "object"
                                    ? deal.inventoryId
                                    : deal.inventoryId
                                    ? {
                                          _id: String(deal.inventoryId),
                                          unitNo: deal.unitNo,
                                          projectName: deal.projectName,
                                      }
                                    : null
                            }
                            onRefresh={fetchData}
                            onManageOwners={
                                deal.inventoryId?._id || deal.inventoryId
                                    ? () =>
                                          router.push(
                                              `/manage-owners?id=${deal.inventoryId?._id || deal.inventoryId}&type=Inventory`
                                          )
                                    : undefined
                            }
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 6. Match (Unified Match Center) */}
                <LazyDetailTab active={shouldRenderTab(7)} width={appWidth} style={styles.tabContent} error={tabErrors.match} onRetry={() => fetchData(true)}>
                    <UnifiedMatchCenter
                        mode="deal"
                        entityId={String(id || "")}
                        entity={deal}
                        matches={matchingLeads}
                        excluded={matchExcluded}
                        suggestions={matchSuggestions}
                        loading={matchLoading}
                        onRefreshMatches={refreshMatches}
                        onPostDispatch={() => refreshMatches()}
                    />
                </LazyDetailTab>

                {/* 7. Owner */}
                <LazyDetailTab active={shouldRenderTab(8)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            {(() => {
                                const invOwners = Array.isArray(deal.inventoryId?.owners)
                                    ? deal.inventoryId.owners
                                    : [];
                                const hydratedOwners = invOwners.map((o: any) => {
                                    if (typeof o === "string") {
                                        if (
                                            deal.owner &&
                                            typeof deal.owner === "object" &&
                                            String((deal.owner as any)._id || (deal.owner as any).id) === o
                                        ) {
                                            return deal.owner;
                                        }
                                        if (
                                            deal.partyStructure?.owner &&
                                            typeof deal.partyStructure.owner === "object" &&
                                            String(deal.partyStructure.owner._id || deal.partyStructure.owner.id) === o
                                        ) {
                                            return deal.partyStructure.owner;
                                        }
                                    }
                                    return o;
                                });
                                const finalOwners =
                                    hydratedOwners.length > 0
                                        ? hydratedOwners
                                        : deal.partyStructure?.owner
                                        ? [deal.partyStructure.owner]
                                        : deal.owner
                                        ? [deal.owner]
                                        : [];
                                const invAssociates = Array.isArray(deal.inventoryId?.associates)
                                    ? deal.inventoryId.associates.filter(Boolean)
                                    : [];
                                const associates =
                                    invAssociates.length > 0
                                        ? invAssociates
                                        : deal.associatedContact
                                        ? [
                                              {
                                                  contact: deal.associatedContact,
                                                  relationship:
                                                      (deal as any).associatedContactRelation ||
                                                      (deal as any).relationship ||
                                                      (deal.associatedContact as any)?.relationship,
                                              },
                                          ]
                                        : [];

                                return (
                                    <>
                                        <DetailSectionHeader
                                            title="Ownership Group"
                                            icon="person-circle-outline"
                                            color="#2563EB"
                                            count={finalOwners.length + associates.length}
                                        />
                                        <OwnershipListContent
                                            owners={finalOwners}
                                            associates={associates}
                                            getLookupValue={getLookupValue}
                                            findUser={findUser}
                                            onPressContact={(contactId) =>
                                                router.push(`/contact-detail?id=${contactId}`)
                                            }
                                            onCallPhone={(phone, contactName) =>
                                                trackCall(phone, id!, "Deal", contactName)
                                            }
                                            emptyMessage="No owners linked."
                                        />
                                    </>
                                );
                            })()}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 8. History */}
                <LazyDetailTab active={shouldRenderTab(9)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            {(() => {
                                const historyList =
                                    deal.inventoryId?.ownerHistory ||
                                    (deal as any).ownerHistory ||
                                    [];
                                const currentOwners =
                                    Array.isArray(deal.inventoryId?.owners) && deal.inventoryId.owners.length > 0
                                        ? deal.inventoryId.owners
                                        : deal.partyStructure?.owner
                                        ? [deal.partyStructure.owner]
                                        : deal.owner
                                        ? [deal.owner]
                                        : [];
                                const previousHistoryCount = filterPreviousOwnerHistory(
                                    historyList,
                                    currentOwners,
                                    getLookupValue,
                                    findUser
                                ).length;
                                return (
                                    <>
                                        <DetailSectionHeader
                                            title="Title History"
                                            icon="time-outline"
                                            color="#10B981"
                                            count={previousHistoryCount}
                                        />
                                        <OwnershipHistoryList
                                            ownerHistory={historyList}
                                            currentOwners={currentOwners}
                                            getLookupValue={getLookupValue}
                                            findUser={findUser}
                                            onCallPhone={(phone, contactName) =>
                                                trackCall(phone, id!, "Deal", contactName)
                                            }
                                            emptyMessage="No previous owner recorded."
                                        />
                                    </>
                                );
                            })()}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 9. Resources (Documents) */}
                <LazyDetailTab active={shouldRenderTab(10)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Documents"
                                icon="document-text-outline"
                                color="#2563EB"
                                count={phase11Docs?.length || 0}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() => router.push(`/add-document?id=${id}&type=Deal`)}
                                        style={styles.headerAddPill}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Add</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {!phase11Docs || phase11Docs.length === 0 ? (
                                <DetailEmptyBox
                                    icon="document-text-outline"
                                    message="No documents uploaded."
                                />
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
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                        >
                                            <View
                                                style={[
                                                    styles.docIconBox,
                                                    { backgroundColor: docTint + "15" },
                                                ]}
                                            >
                                                <Ionicons
                                                    name={lifecycle.iconName}
                                                    size={18}
                                                    color={docTint}
                                                />
                                            </View>
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Document"}
                                                </Text>
                                                {(lifecycle.statusHint || docNo) && (
                                                    <Text
                                                        style={[
                                                            styles.docMeta,
                                                            {
                                                                color:
                                                                    lifecycle.tintColor ||
                                                                    theme.textSecondary,
                                                            },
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
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>
            </ScrollView>

            {/* Lead-Style Floating "+" Action Button */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: "#5B5CE6", shadowColor: "#5B5CE6" }]}
                onPress={() => setIsActionModalVisible(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Quick add action"
            >
                <Ionicons name="add" size={28} color="#fff" />
            </TouchableOpacity>

            <QuickAddActionModal
                visible={isActionModalVisible}
                onClose={() => setIsActionModalVisible(false)}
                title="Deal Command Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity",
                        subtitle: "Record a call, meeting, follow-up, or task",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Deal`),
                    },
                    {
                        key: "media",
                        label: "Media Vault",
                        subtitle: "Upload photos or videos to linked property",
                        icon: "cloud-upload-outline",
                        color: "#3B82F6",
                        onPress: () => {
                            const invId = deal?.inventoryId?._id || deal?.inventoryId;
                            if (!invId || invId === "undefined") {
                                Alert.alert(
                                    "Missing Connection",
                                    "This deal is not linked to any inventory item. Media cannot be uploaded."
                                );
                                return;
                            }
                            router.push(`/upload-media?id=${invId}`);
                        },
                    },
                    {
                        key: "documents",
                        label: "Documents",
                        subtitle: "Open deal document checklist & uploads",
                        icon: "document-attach-outline",
                        color: "#0EA5E9",
                        onPress: () => router.push(`/documents?dealId=${id}`),
                    },
                    {
                        key: "party",
                        label: "Add Party",
                        subtitle: "Link a buyer, seller, or contact to this deal",
                        icon: "person-add-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-contact?dealId=${id}`),
                    },
                    {
                        key: "location",
                        label: "Location",
                        subtitle: "Manage property geography & coordinates",
                        icon: "navigate-outline",
                        color: "#EF4444",
                        onPress: () => router.push(`/geography?dealId=${id}`),
                    },
                    {
                        key: "quote",
                        label: generatingPdf ? "Generating Quote..." : "Generate Cost Sheet PDF",
                        subtitle: "Export Net Landed Cost breakdown",
                        icon: "document-text-outline",
                        color: "#10B981",
                        onPress: handleGeneratePDF,
                    },
                    {
                        key: "verify",
                        label: "Verify Deal",
                        subtitle: "Mark deal facts & pricing verified",
                        icon: "shield-checkmark-outline",
                        color: "#0284C7",
                        onPress: async () => {
                            try {
                                await verifyDeal(String(id));
                                Alert.alert("Verified", "Deal marked as verified.");
                            } catch (err: any) {
                                Alert.alert("Verification Failed", err?.response?.data?.message || "Could not verify deal.");
                            }
                        },
                    },
                    {
                        key: "close-deal",
                        label: "Close Deal (Checklist)",
                        subtitle: "Submit NOC, keys & closing settlement",
                        icon: "checkmark-done-circle-outline",
                        color: "#059669",
                        onPress: () => {
                            Alert.alert(
                                "Confirm Deal Closing",
                                "Confirm NOC, original documents, keys handover, and final payment received?",
                                [
                                    { text: "Cancel", style: "cancel" },
                                    {
                                        text: "Close Deal",
                                        onPress: async () => {
                                            try {
                                                await closeDeal(String(id), {
                                                    closingDate: new Date().toISOString().split("T")[0],
                                                    checklist: {
                                                        noc: true,
                                                        originalDocuments: true,
                                                        keysHandedOver: true,
                                                        finalPaymentReceived: true,
                                                    },
                                                    remarks: "Closed via Mobile CRM",
                                                });
                                                Alert.alert("Deal Closed", "Deal closed successfully.");
                                            } catch (err: any) {
                                                Alert.alert("Close Failed", err?.response?.data?.message || "Could not close deal.");
                                            }
                                        },
                                    },
                                ]
                            );
                        },
                    },
                    ...(String(resolvedIntent || "").toLowerCase().includes("rent") || String(resolvedIntent || "").toLowerCase().includes("lease")
                        ? [{
                            key: "sync-mandate",
                            label: "Sync Rental Mandate",
                            subtitle: "Create/sync rental operations mandate",
                            icon: "key-outline" as const,
                            color: "#7C3AED",
                            onPress: async () => {
                                try {
                                    await syncDealRentalMandate(String(id), {
                                        mandateType: deal?.rentalConfig?.mandateType || "Exclusive",
                                        mandateExpiryDays: deal?.rentalConfig?.mandateExpiryDays || 15,
                                        consentMethod: deal?.rentalConfig?.consentMethod || "Digital",
                                    });
                                    await fetchData();
                                    emitSyncEvent(SyncEvents.DEAL_UPDATED, { id: String(id) });
                                    Alert.alert("Synced", "Rental mandate synced for this deal.");
                                } catch (err: any) {
                                    Alert.alert("Sync Failed", err?.response?.data?.message || err?.response?.data?.error || "Could not sync rental mandate.");
                                }
                            },
                        }, {
                            key: "activate-mandate",
                            label: "Sync & Activate Mandate (Go Live)",
                            subtitle: "Activate rental mandate & mark property Live",
                            icon: "checkmark-circle-outline" as const,
                            color: "#16A34A",
                            onPress: async () => {
                                try {
                                    await syncDealRentalMandate(String(id), {
                                        autoActivate: true,
                                        mandateType: deal?.rentalConfig?.mandateType || "Exclusive",
                                        mandateExpiryDays: deal?.rentalConfig?.mandateExpiryDays || 15,
                                        consentMethod: deal?.rentalConfig?.consentMethod || "Digital",
                                    });
                                    await fetchData();
                                    emitSyncEvent(SyncEvents.DEAL_UPDATED, { id: String(id) });
                                    Alert.alert("Mandate Live", "Rental mandate activated and property is now Live for booking.");
                                } catch (err: any) {
                                    Alert.alert("Activation Failed", err?.response?.data?.message || err?.response?.data?.error || "Could not activate rental mandate.");
                                }
                            },
                        }]
                        : []),
                    ...(!isEntityLost(deal, stageLabel) && String(stageLabel || "").toLowerCase() !== "closed won"
                        ? [{
                            key: "mark_lost",
                            label: "Mark Lost",
                            subtitle: "Close deal with lost reason & competitor details",
                            icon: "close-circle-outline" as const,
                            color: "#EF4444",
                            onPress: () => setShowMarkLostModal(true),
                        }]
                        : []),
                ]}
            />

            {/* Stage Intel Modal (matching Lead Details) */}
            <Modal
                visible={!!selectedStageIntel}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedStageIntel(null)}
            >
                <View style={styles.modalOverlay}>
                    <View
                        style={[
                            styles.stageModalContent,
                            { backgroundColor: theme.card, maxHeight: "80%" },
                        ]}
                    >
                        {selectedStageIntel && (
                            <>
                                <View style={styles.stageModalHeader}>
                                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                                        <View
                                            style={{
                                                width: 12,
                                                height: 12,
                                                borderRadius: 6,
                                                backgroundColor: selectedStageIntel.color,
                                            }}
                                        />
                                        <Text style={[styles.stageModalTitle, { color: theme.text }]}>
                                            {selectedStageIntel.label} Stage Journey
                                        </Text>
                                    </View>
                                    <TouchableOpacity onPress={() => setSelectedStageIntel(null)}>
                                        <Ionicons name="close" size={24} color={theme.textLight} />
                                    </TouchableOpacity>
                                </View>

                                <View style={{ flexDirection: "row", gap: 24, marginBottom: 14 }}>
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

                                <ScrollView showsVerticalScrollIndicator={false}>
                                    {selectedStageIntel.activities.length === 0 ? (
                                        <DetailEmptyBox
                                            icon="flag-outline"
                                            message="No recorded activities for this stage."
                                        />
                                    ) : (
                                        selectedStageIntel.activities.map((act: any, i: number) => (
                                            <View
                                                key={i}
                                                style={{
                                                    paddingVertical: 10,
                                                    borderBottomWidth: 1,
                                                    borderBottomColor: theme.border,
                                                }}
                                            >
                                                <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.text }}>
                                                    {act.title || act.subject || act.type}
                                                </Text>
                                                {!!act.description && (
                                                    <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>
                                                        {act.description}
                                                    </Text>
                                                )}
                                            </View>
                                        ))
                                    )}
                                </ScrollView>
                            </>
                        )}
                    </View>
                </View>
            </Modal>

            <TerminalClosureModal
                visible={showMarkLostModal}
                entityType="Deal"
                entityLabel={`${unitNo}${projectName && projectName !== "—" ? ` • ${projectName}` : ""}`}
                submitting={lifecycleSubmitting}
                onClose={() => setShowMarkLostModal(false)}
                onSubmit={async (payload) => {
                    if (!id) return;
                    setLifecycleSubmitting(true);
                    try {
                        const res = await markDealAsLost(String(id), payload);
                        if (res?.data) setDeal(res.data);
                        emitSyncEvent(SyncEvents.DEAL_UPDATED, { id: String(id) });
                        setShowMarkLostModal(false);
                        await fetchData(true);
                        const cancelled = res?.cascade?.cancelledActivitiesCount || 0;
                        Alert.alert(
                            "Deal Marked Closed Lost",
                            cancelled > 0
                                ? `Deal marked Closed Lost, inventory unlocked if available, and ${cancelled} pending task(s) cancelled.`
                                : "Deal marked Closed Lost and inventory unlocked if available."
                        );
                    } catch (e: any) {
                        Alert.alert("Error", e?.response?.data?.error || e?.message || "Failed to mark deal as lost.");
                    } finally {
                        setLifecycleSubmitting(false);
                    }
                }}
            />

            <RevivalPromptModal
                visible={showReviveModal}
                entityType="Deal"
                submitting={lifecycleSubmitting}
                onClose={() => setShowReviveModal(false)}
                onSubmit={async (reason) => {
                    if (!id) return;
                    setLifecycleSubmitting(true);
                    try {
                        const res = await reviveDeal(String(id), { targetStage: "Open", reason });
                        if (res?.data) setDeal(res.data);
                        emitSyncEvent(SyncEvents.DEAL_UPDATED, { id: String(id) });
                        setShowReviveModal(false);
                        await fetchData(true);
                        Alert.alert("Deal Revived", "Deal moved back to Open stage.");
                    } catch (e: any) {
                        Alert.alert("Revival Blocked", e?.response?.data?.error || e?.message || "Unable to revive deal.");
                    } finally {
                        setLifecycleSubmitting(false);
                    }
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    noData: { fontSize: 16, fontWeight: "700" },
    tabContent: { flex: 1 },
    innerScroll: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 110 },
    cardTitle: { fontSize: 15.5, fontWeight: "700", marginBottom: 14 },

    bulkSendBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 9,
    },
    bulkSendBtnText: { color: "#fff", fontSize: 11.5, fontWeight: "800" },

    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: { color: "#2563EB", fontSize: 12, fontWeight: "700" },

    sectionIconBox: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },

    navyInsightBanner: {
        backgroundColor: "#0B1E3D",
        borderRadius: 16,
        padding: 16,
        marginBottom: 14,
    },
    navyInsightTop: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        marginBottom: 8,
    },
    insightIconBox: {
        width: 32,
        height: 32,
        borderRadius: 9,
        alignItems: "center",
        justifyContent: "center",
    },
    navyInsightScore: {
        fontSize: 14.5,
        fontWeight: "800",
    },
    navyInsightText: {
        fontSize: 13,
        color: "#E2E8F0",
        lineHeight: 19,
        fontWeight: "500",
    },

    costSheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
    },
    costSheetContent: {
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderTopWidth: 0,
        marginTop: -12,
        paddingTop: 22,
        borderTopLeftRadius: 0,
        borderTopRightRadius: 0,
    },
    divider: { height: 1, marginVertical: 10 },
    sharePdfInline: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        marginTop: 14,
        paddingVertical: 12,
        borderRadius: 12,
    },
    sharePdfInlineText: { fontSize: 13, fontWeight: "800", color: "#FFFFFF" },

    offerRound: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 10,
    },
    offerHeader: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
    offerRoundLabel: { fontSize: 10.5, fontWeight: "800" },
    offerDate: { fontSize: 11, fontWeight: "600" },
    offerDataRow: { flexDirection: "row", justifyContent: "space-between" },
    offerLabel: { fontSize: 9, fontWeight: "700", textTransform: "uppercase", marginBottom: 2 },
    offerValue: { fontSize: 14.5, fontWeight: "800" },

    navyMiniPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    navyMiniPillText: { color: "#FFFFFF", fontSize: 10.5, fontWeight: "800" },

    previewContainer: { padding: 14, borderRadius: 14, borderWidth: 1 },
    previewTitle: { fontSize: 15.5, fontWeight: "800", marginBottom: 4 },
    previewPrice: { fontSize: 17, fontWeight: "900", marginBottom: 4 },
    previewLocationRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 },
    previewLocation: { fontSize: 12, fontWeight: "600" },
    previewDesc: { fontSize: 13, lineHeight: 19 },
    primaryBtn: { padding: 14, borderRadius: 12, alignItems: "center" },
    primaryBtnText: { color: "#fff", fontWeight: "800", fontSize: 14 },

    statsGrid: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
    statBox: { alignItems: "center", flex: 1 },
    statVal: { fontSize: 21, fontWeight: "900" },
    statLabel: { fontSize: 10, fontWeight: "800", marginTop: 2 },

    googleMapsBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 13,
        borderRadius: 12,
        marginTop: 14,
    },
    googleMapsBtnText: { color: "#fff", fontSize: 14, fontWeight: "800" },

    matchCardItem: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 10,
    },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 14.5, fontWeight: "800", marginBottom: 2 },

    partyCard: {
        padding: 14,
        borderRadius: 14,
        borderWidth: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginBottom: 10,
    },

    timelineItem: { borderLeftWidth: 2, marginLeft: 10, paddingLeft: 20, paddingBottom: 22 },
    timelineDot: { width: 11, height: 11, borderRadius: 5.5, position: "absolute", left: -6.5, top: 2 },
    timelineBody: { marginTop: -2 },
    timelineDate: { fontSize: 11, fontWeight: "600" },
    timelineSubject: { fontSize: 14, fontWeight: "700", marginBottom: 2 },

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
    docInfo: { flex: 1 },
    docName: { fontSize: 13.5, fontWeight: "700" },
    docMeta: { fontSize: 11.5, marginTop: 2 },
    docActionPill: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },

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

    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    stageModalContent: { borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, paddingBottom: 34 },
    stageModalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    stageModalTitle: { fontSize: 17, fontWeight: "800" },

    msgModal: { width: "90%", alignSelf: "center", borderRadius: 24, padding: 22, elevation: 10 },
    msgTitle: { fontSize: 18, fontWeight: "900", marginBottom: 4 },
    msgSub: { fontSize: 13, fontWeight: "600" },
    channelItem: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
    },
    channelIconBox: {
        width: 38,
        height: 38,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
        marginRight: 12,
    },
    channelLabel: { flex: 1, fontSize: 14, fontWeight: "700" },
    sendConfirmBtn: { paddingVertical: 15, borderRadius: 14, alignItems: "center" },
    sendConfirmText: { color: "#fff", fontSize: 15, fontWeight: "800" },
});
