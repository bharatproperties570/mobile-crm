import React, { useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Linking,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTheme } from "@/context/ThemeContext";
import api from "@/services/api";
import {
    createCuratedPortfolio,
    MatchTuneParams,
    pinLeadMatch,
    snoozeLeadMatch,
} from "@/services/leads.service";
import { DetailCard, DetailEmptyBox, DetailSectionHeader } from "@/components/detail/DetailPrimitives";
import { shareContent } from "@/utils/share";

export interface MatchEngineWeights {
    location: number;
    type: number;
    budget: number;
    size: number;
}

export interface MatchTuneState {
    budgetFlexibility: number;
    sizeFlexibility: number;
    showOtherCities: boolean;
    weights: MatchEngineWeights;
}

export const DEFAULT_MATCH_TUNE: MatchTuneState = {
    budgetFlexibility: 20,
    sizeFlexibility: 20,
    showOtherCities: false,
    weights: {
        location: 30,
        type: 25,
        budget: 25,
        size: 20,
    },
};

export type MatchSuggestionItem =
    | string
    | {
          type?: string;
          icon?: string;
          severity?: string;
          title?: string;
          message?: string;
          action?: string;
      };

export interface UnifiedMatchCenterProps {
    mode: "deal" | "lead";
    entityId: string;
    entity?: any;
    matches: any[];
    excluded?: any[];
    suggestions?: MatchSuggestionItem[];
    loading?: boolean;
    onRefreshMatches?: (tune?: MatchTuneParams) => Promise<void> | void;
    onPostDispatch?: () => Promise<void> | void;
    emptyTitle?: string;
    emptySubtitle?: string;
}

type MatchFilterTab = "all" | "preferred" | "excluded";
type DispatchChannelKey = "whatsapp" | "email" | "sms" | "rcs";
interface FeedbackBannerState {
    type: "error" | "success" | "info";
    title: string;
    message: string;
}

const FLEX_PRESETS = [0, 10, 20, 35, 50];

function notifyNativeAlert(title: string, message: string) {
    if (Platform.OS !== "web") {
        Alert.alert(title, message);
    }
}

export function analyzeManualDispatchResponse(
    data: any,
    selectedChannels: DispatchChannelKey[]
): { ok: boolean; partial: boolean; title: string; message: string } {
    if (data && data.success === false) {
        return {
            ok: false,
            partial: false,
            title: "Dispatch Failed",
            message: String(data.error || data.message || "Unable to complete dispatch."),
        };
    }

    const rawEntries = Array.isArray(data?.results) ? data.results : [];
    const channelResults = rawEntries.flatMap((entry: any) =>
        Array.isArray(entry?.results) ? entry.results : entry?.channel ? [entry] : []
    );

    if (channelResults.length > 0) {
        const succeeded = channelResults.filter(
            (r: any) => r?.status === "success" || r?.status === "simulated_success"
        );
        const failed = channelResults.filter(
            (r: any) => r?.status !== "success" && r?.status !== "simulated_success"
        );

        const formatFailure = (r: any) =>
            `${String(r?.channel || "CHANNEL").toUpperCase()}: ${r?.error || r?.status || "failed"}`;

        if (succeeded.length === 0) {
            return {
                ok: false,
                partial: false,
                title: "Dispatch Failed",
                message:
                    failed.map(formatFailure).join(" • ") ||
                    "No selected communication channel could deliver this match.",
            };
        }

        const okList = Array.from(
            new Set(succeeded.map((r: any) => String(r?.channel || "").toUpperCase()).filter(Boolean))
        ).join(", ");

        if (failed.length > 0) {
            return {
                ok: true,
                partial: true,
                title: "Partially Dispatched",
                message: `Sent via ${okList}. Failed/skipped: ${failed.map(formatFailure).join(" • ")}`,
            };
        }

        return {
            ok: true,
            partial: false,
            title: "Dispatched",
            message: data?.message || `Successfully dispatched via ${okList}.`,
        };
    }

    if (data?.success === true) {
        return {
            ok: true,
            partial: false,
            title: "Dispatched",
            message:
                data?.message ||
                `Successfully dispatched via ${selectedChannels.map((c) => c.toUpperCase()).join(", ")}.`,
        };
    }

    return {
        ok: false,
        partial: false,
        title: "Dispatch Failed",
        message: String(data?.error || data?.message || "Unexpected response from dispatch service."),
    };
}

const CHANNEL_OPTIONS: {
    key: DispatchChannelKey;
    label: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    color: string;
}[] = [
    { key: "whatsapp", label: "WhatsApp API", icon: "logo-whatsapp", color: "#22C55E" },
    { key: "email", label: "Email", icon: "mail-outline", color: "#3B82F6" },
    { key: "sms", label: "SMS", icon: "chatbubble-ellipses-outline", color: "#F59E0B" },
    { key: "rcs", label: "RCS", icon: "sparkles-outline", color: "#8B5CF6" },
];

function extractLookupLabel(value: any): string {
    if (!value) return "";
    if (Array.isArray(value)) {
        return value.map((item) => extractLookupLabel(item)).filter(Boolean).join(", ");
    }
    if (typeof value === "object") {
        const raw = String(
            value.lookup_value || value.fullName || value.name || value.label || value.text || value.title || ""
        ).trim();
        return /^[a-f0-9]{24}$/i.test(raw) ? "" : raw;
    }
    const clean = String(value).trim();
    if (!clean || clean === "undefined" || clean === "null" || clean === "—" || /^[a-f0-9]{24}$/i.test(clean)) return "";
    return clean;
}

function extractSuggestionDisplay(raw: any): { title: string; message: string } | null {
    if (!raw) return null;
    if (typeof raw === "string") {
        const clean = raw.trim();
        return clean ? { title: "", message: clean } : null;
    }
    if (typeof raw === "object") {
        const title = typeof raw.title === "string" ? raw.title.trim() : "";
        const message = typeof raw.message === "string" ? raw.message.trim() : "";
        const action = typeof raw.action === "string" ? raw.action.trim() : "";
        if (!title && !message && !action) return null;
        return { title, message: message || action };
    }
    return { title: "", message: String(raw) };
}

function formatBreakdownMetric(raw: any): { primary: string; hint: string } {
    if (raw === undefined || raw === null) return { primary: "—", hint: "" };
    if (typeof raw === "object") {
        const earned = Number(raw.earned ?? raw.score ?? 0);
        const max = Number(raw.max ?? 0);
        const label = typeof raw.label === "string" ? raw.label.trim() : "";
        if (Number.isFinite(max) && max > 0 && Number.isFinite(earned)) {
            return { primary: `${Math.round((earned / max) * 100)}%`, hint: label };
        }
        if (Number.isFinite(earned)) {
            return { primary: `${Math.round(earned)} pts`, hint: label };
        }
        return { primary: "—", hint: label };
    }
    const num = Number(raw);
    return Number.isFinite(num) ? { primary: `${Math.round(num)}%`, hint: "" } : { primary: "—", hint: "" };
}

function formatIndianBudget(rawValue: any): string {
    if (rawValue === null || rawValue === undefined || rawValue === "") return "";
    const num = Number(rawValue);
    if (!Number.isFinite(num) || num <= 0) return String(rawValue);
    if (num >= 10000000) return `₹${(num / 10000000).toFixed(2).replace(/\.00$/, "")} Cr`;
    if (num >= 100000) return `₹${(num / 100000).toFixed(2).replace(/\.00$/, "")} L`;
    return `₹${num.toLocaleString("en-IN")}`;
}

function resolveMatchScore(item: any): number {
    const raw = item?.score ?? item?.matchPercentage ?? item?.matchScore ?? item?.rawScore ?? 0;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(100, Math.round(num)));
}

function getScoreBadgeColors(score: number, isDark: boolean) {
    if (score >= 85) {
        return {
            bg: isDark ? "rgba(16, 185, 129, 0.16)" : "#ECFDF5",
            border: isDark ? "rgba(16, 185, 129, 0.36)" : "#A7F3D0",
            text: isDark ? "#34D399" : "#047857",
        };
    }
    if (score >= 65) {
        return {
            bg: isDark ? "rgba(37, 99, 235, 0.16)" : "#EFF6FF",
            border: isDark ? "rgba(96, 165, 250, 0.36)" : "#BFDBFE",
            text: isDark ? "#60A5FA" : "#1D4ED8",
        };
    }
    return {
        bg: isDark ? "rgba(245, 158, 11, 0.16)" : "#FFFBEB",
        border: isDark ? "rgba(251, 191, 36, 0.35)" : "#FDE68A",
        text: isDark ? "#FBBF24" : "#B45309",
    };
}

function resolveItemTitle(item: any, mode: "deal" | "lead"): string {
    if (mode === "deal") {
        const fullName = `${item?.firstName || ""} ${item?.lastName || ""}`.trim();
        return fullName || item?.contactDetails?.name || item?.name || "CRM Lead";
    }
    const unitNo = item?.unitNo || item?.unitNumber || item?.inventoryId?.unitNo || "Unit";
    const project = extractLookupLabel(item?.projectName || item?.projectId?.name) || "Property";
    return `${unitNo} • ${project}`;
}

export function UnifiedMatchCenter({
    mode,
    entityId,
    entity,
    matches,
    excluded = [],
    suggestions = [],
    loading = false,
    onRefreshMatches,
    onPostDispatch,
    emptyTitle,
    emptySubtitle,
}: UnifiedMatchCenterProps) {
    const router = useRouter();
    const { theme, isDarkMode: isDark } = useTheme();

    const [filterTab, setFilterTab] = useState<MatchFilterTab>("all");
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [expandedScoreId, setExpandedScoreId] = useState<string | null>(null);
    const [tune, setTune] = useState<MatchTuneState>(DEFAULT_MATCH_TUNE);
    const [draftTune, setDraftTune] = useState<MatchTuneState>(DEFAULT_MATCH_TUNE);
    const [tuneModalVisible, setTuneModalVisible] = useState(false);

    // Enterprise Dispatch Strategy Modal State
    const [dispatchModalVisible, setDispatchModalVisible] = useState(false);
    const [singleTargetId, setSingleTargetId] = useState<string | null>(null);
    const [selectedChannels, setSelectedChannels] = useState<DispatchChannelKey[]>([
        "whatsapp",
        "email",
    ]);
    const [hidePrice, setHidePrice] = useState(false);
    const [hideUnit, setHideUnit] = useState(false);
    const [hideLocation, setHideLocation] = useState(false);
    const [sending, setSending] = useState(false);
    const [sharingPortfolio, setSharingPortfolio] = useState(false);
    const [pinnedIds, setPinnedIds] = useState<Record<string, boolean>>({});
    const [busyActionId, setBusyActionId] = useState<string | null>(null);
    const [modalFeedback, setModalFeedback] = useState<FeedbackBannerState | null>(null);
    const [toastFeedback, setToastFeedback] = useState<FeedbackBannerState | null>(null);

    const safeMatches = Array.isArray(matches) ? matches : [];
    const safeExcluded = Array.isArray(excluded) ? excluded : [];
    const safeSuggestions = Array.isArray(suggestions) ? suggestions.filter(Boolean) : [];

    const preferredMatches = useMemo(
        () => safeMatches.filter((m) => Boolean(m?.isPreferredMatch) || resolveMatchScore(m) >= 75),
        [safeMatches]
    );

    const visibleItems = useMemo(() => {
        if (filterTab === "preferred") return preferredMatches;
        if (filterTab === "excluded") return safeExcluded;
        return safeMatches;
    }, [filterTab, preferredMatches, safeExcluded, safeMatches]);

    const dispatchTargetIds = useMemo(() => {
        if (singleTargetId) return [singleTargetId];
        return selectedIds;
    }, [singleTargetId, selectedIds]);

    const dispatchTargetSummaries = useMemo(() => {
        if (dispatchTargetIds.length === 0) return [];
        return dispatchTargetIds
            .map((targetId) => {
                const found = safeMatches.find((m: any, idx: number) => String(m?._id || idx) === targetId);
                return found ? resolveItemTitle(found, mode) : null;
            })
            .filter((t): t is string => Boolean(t));
    }, [dispatchTargetIds, safeMatches, mode]);

    const toggleSelectId = (id: string) => {
        if (!id) return;
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const toggleChannel = (channel: DispatchChannelKey) => {
        setModalFeedback(null);
        setSelectedChannels((prev) =>
            prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel]
        );
    };

    const openTuneModal = () => {
        setDraftTune({
            ...tune,
            weights: { ...tune.weights },
        });
        setTuneModalVisible(true);
    };

    const buildApiTuneParams = (next: MatchTuneState): MatchTuneParams => {
        const base: MatchTuneParams = {
            budgetFlexibility: next.budgetFlexibility,
            sizeFlexibility: next.sizeFlexibility,
            showOtherCities: next.showOtherCities,
        };
        if (mode === "lead") {
            base.weights = { ...next.weights };
        }
        return base;
    };

    const applyTuneSettings = async () => {
        setTune(draftTune);
        setTuneModalVisible(false);
        await Promise.resolve(onRefreshMatches?.(buildApiTuneParams(draftTune)));
    };

    const resetTuneDefaults = async () => {
        setDraftTune(DEFAULT_MATCH_TUNE);
        setTune(DEFAULT_MATCH_TUNE);
        setTuneModalVisible(false);
        await Promise.resolve(onRefreshMatches?.(buildApiTuneParams(DEFAULT_MATCH_TUNE)));
    };

    const toggleOtherCitiesQuick = async () => {
        const next: MatchTuneState = {
            ...tune,
            showOtherCities: !tune.showOtherCities,
        };
        setTune(next);
        await Promise.resolve(onRefreshMatches?.(buildApiTuneParams(next)));
    };

    const closeDispatchModal = () => {
        if (sending) return;
        setDispatchModalVisible(false);
        setSingleTargetId(null);
        setModalFeedback(null);
    };

    const openDispatchForIds = (overrideId?: string) => {
        setSingleTargetId(overrideId || null);
        setModalFeedback(null);
        setDispatchModalVisible(true);
    };

    const handleSendDispatch = async () => {
        if (!entityId) {
            const msg = "Missing lead or deal identifier. Please reload and try again.";
            setModalFeedback({ type: "error", title: "Invalid Record", message: msg });
            notifyNativeAlert("Invalid Record", msg);
            return;
        }
        if (dispatchTargetIds.length === 0) {
            const msg = "Please select at least one item to dispatch.";
            setModalFeedback({ type: "error", title: "Select Match", message: msg });
            notifyNativeAlert("Select Match", msg);
            return;
        }
        if (selectedChannels.length === 0) {
            const msg = "Please select at least one communication channel.";
            setModalFeedback({ type: "error", title: "Select Channel", message: msg });
            notifyNativeAlert("Select Channel", msg);
            return;
        }

        setModalFeedback(null);
        setSending(true);
        try {
            const toggles = {
                whatsapp: selectedChannels.includes("whatsapp"),
                email: selectedChannels.includes("email"),
                sms: selectedChannels.includes("sms"),
                rcs: selectedChannels.includes("rcs"),
            };

            const payload =
                mode === "deal"
                    ? {
                          dealId: entityId,
                          leadIds: dispatchTargetIds,
                          toggles,
                          hidePrice,
                          hideUnit,
                          hideLocation,
                      }
                    : {
                          leadId: entityId,
                          dealIds: dispatchTargetIds,
                          toggles,
                          hidePrice,
                          hideUnit,
                          hideLocation,
                      };

            const res = await api.post("/marketing/send-manual", payload);
            const outcome = analyzeManualDispatchResponse(res?.data, selectedChannels);
            if (outcome.ok) {
                setDispatchModalVisible(false);
                setModalFeedback(null);
                if (!singleTargetId) setSelectedIds([]);
                setSingleTargetId(null);
                await Promise.resolve(onPostDispatch?.());
                setToastFeedback({
                    type: outcome.partial ? "info" : "success",
                    title: outcome.title,
                    message: outcome.message,
                });
                notifyNativeAlert(outcome.title, outcome.message);
            } else {
                setModalFeedback({ type: "error", title: outcome.title, message: outcome.message });
                notifyNativeAlert(outcome.title, outcome.message);
            }
        } catch (err: any) {
            const msg =
                err?.response?.data?.error ||
                err?.response?.data?.message ||
                err?.message ||
                "Failed to dispatch matches.";
            setModalFeedback({ type: "error", title: "Dispatch Error", message: msg });
            notifyNativeAlert("Dispatch Error", msg);
        } finally {
            setSending(false);
        }
    };

    const buildLocalDispatchContent = () => {
        const selectedMatches = dispatchTargetIds
            .map((targetId) => safeMatches.find((m: any, idx: number) => String(m?._id || idx) === targetId))
            .filter(Boolean);

        const formatDealLine = (d: any, index: number) => {
            const project = extractLookupLabel(d?.projectName || d?.projectId?.name || d?.inventoryId?.projectName) || "Property";
            const unit = d?.unitNo || d?.unitNumber || d?.inventoryId?.unitNo || "";
            const block = extractLookupLabel(d?.block || d?.inventoryId?.block);
            const location = extractLookupLabel(d?.location || d?.locCity || d?.inventoryId?.location);
            const size = extractLookupLabel(d?.sizeLabel || d?.sizeConfig || d?.inventoryId?.sizeLabel) || (d?.size ? `${d.size} ${d.sizeUnit || ""}`.trim() : "");
            const price = formatIndianBudget(d?.price || d?.expectedPrice);
            const parts = [
                `${index + 1}. *${project}*${!hideUnit && unit ? ` (Unit ${unit})` : ""}`,
                !hideLocation && (block || location) ? `📍 ${[block, location].filter(Boolean).join(", ")}` : "",
                size ? `📐 ${size}` : "",
                !hidePrice && price ? `💰 ${price}` : "",
            ].filter(Boolean);
            return parts.join("\n   ");
        };

        if (mode === "lead") {
            const clientName = entity
                ? `${entity.firstName || ""} ${entity.lastName || ""}`.trim() || entity.name || "Sir/Ma'am"
                : "Sir/Ma'am";
            const phone = String(entity?.mobile || entity?.phones?.[0]?.number || "").trim();
            const emailAddr = String(entity?.email || entity?.emails?.[0]?.address || "").trim();
            const lines = selectedMatches.map((m, idx) => formatDealLine(m, idx));
            const subject = `Curated Property Matches for ${clientName} — Bharat Properties`;
            const message = [
                `Namaste ${clientName} 👋`,
                ``,
                `Based on your property requirement, here ${lines.length > 1 ? "are top curated options" : "is a curated property option"} for you:`,
                ``,
                ...lines,
                ``,
                `Please let us know when you'd like to schedule a site visit.`,
                `— Bharat Properties`,
            ].join("\n");
            return { phone, email: emailAddr, subject, message, count: selectedMatches.length || 1 };
        }

        // Deal mode: sending this deal to selected lead(s)
        const targetLead = selectedMatches[0] || {};
        const clientName =
            `${targetLead?.firstName || ""} ${targetLead?.lastName || ""}`.trim() ||
            targetLead?.contactDetails?.name ||
            targetLead?.name ||
            "Sir/Ma'am";
        const phone = String(targetLead?.mobile || targetLead?.contactDetails?.mobile || targetLead?.phones?.[0]?.number || "").trim();
        const emailAddr = String(targetLead?.email || targetLead?.contactDetails?.email || targetLead?.emails?.[0]?.address || "").trim();
        const dealBlock = formatDealLine(entity || {}, 0);
        const subject = `Property Opportunity — Bharat Properties`;
        const message = [
            `Namaste ${clientName} 👋`,
            ``,
            `Here is a matching property option from Bharat Properties:`,
            ``,
            dealBlock,
            ``,
            `Let us know if you would like a guided site visit.`,
            `— Bharat Properties`,
        ].join("\n");
        return { phone, email: emailAddr, subject, message, count: selectedMatches.length || 1 };
    };

    const handleLocalDeviceSend = async (channel: "whatsapp" | "email" | "sms") => {
        if (dispatchTargetIds.length === 0) {
            const msg = "Please select at least one match first.";
            setModalFeedback({ type: "error", title: "Select Match", message: msg });
            notifyNativeAlert("Select Match", msg);
            return;
        }
        const { phone, email: emailAddr, subject, message, count } = buildLocalDispatchContent();
        try {
            if (channel === "whatsapp") {
                const digits = phone.replace(/\D/g, "").slice(-10);
                if (!digits) {
                    Alert.alert("Missing Phone", "No valid mobile number available for Phone WhatsApp.");
                    return;
                }
                const url = `https://wa.me/91${digits}?text=${encodeURIComponent(message)}`;
                await Linking.openURL(url);
            } else if (channel === "email") {
                if (!emailAddr) {
                    Alert.alert("Missing Email", "No valid email address available for this client.");
                    return;
                }
                const url = `mailto:${encodeURIComponent(emailAddr)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
                await Linking.openURL(url);
            } else {
                const digits = phone.replace(/\D/g, "").slice(-10);
                if (!digits) {
                    Alert.alert("Missing Phone", "No valid mobile number available for Phone SMS.");
                    return;
                }
                const sep = Platform.OS === "ios" ? "&" : "?";
                await Linking.openURL(`sms:+91${digits}${sep}body=${encodeURIComponent(message)}`);
            }

            // Best-effort CRM Activity timeline log for local device outreach
            Promise.resolve(
                api.post("/activities", {
                    type: channel === "whatsapp" ? "WhatsApp" : channel === "email" ? "Email" : "SMS",
                    subject: `Shared ${count} Match${count > 1 ? "es" : ""} via Phone ${channel === "whatsapp" ? "WhatsApp" : channel.toUpperCase()}`,
                    entityType: mode === "deal" ? "Deal" : "Lead",
                    entityId,
                    status: "Completed",
                    outcome: "Sent",
                    description: message,
                    dueDate: new Date().toISOString().split("T")[0],
                    details: {
                        direction: "Outgoing",
                        platform: `Phone ${channel}`,
                        phoneNumber: phone || undefined,
                        email: emailAddr || undefined,
                        hidePrice,
                        hideUnit,
                        hideLocation,
                    },
                })
            ).catch(() => {});

            setDispatchModalVisible(false);
            setToastFeedback({
                type: "success",
                title: "Opened Phone App",
                message: `Pre-filled match details in ${channel === "whatsapp" ? "WhatsApp" : channel.toUpperCase()}.`,
            });
        } catch (err: any) {
            Alert.alert("Unable to Open App", err?.message || "Could not launch device app.");
        }
    };

    const handleSharePortfolio = async () => {
        if (mode !== "lead") return;
        if (dispatchTargetIds.length === 0) {
            const msg = "Please select at least one matched property first.";
            setModalFeedback({ type: "error", title: "Select Match", message: msg });
            notifyNativeAlert("Select Match", msg);
            return;
        }
        setModalFeedback(null);
        setSharingPortfolio(true);
        try {
            const leadTitleName = entity
                ? `${entity.firstName || ""} ${entity.lastName || ""}`.trim() || "Client"
                : "Client";
            const resolvedInventoryIds = dispatchTargetIds
                .map((targetId) => {
                    const matched = safeMatches.find(
                        (m: any, idx: number) => String(m?._id || idx) === targetId
                    );
                    const inv = matched?.inventoryId?._id || matched?.inventoryId;
                    return inv ? String(inv) : "";
                })
                .filter(Boolean);

            const res = await createCuratedPortfolio({
                leadId: entityId,
                dealIds: dispatchTargetIds,
                ...(resolvedInventoryIds.length > 0 ? { inventoryIds: resolvedInventoryIds } : {}),
                title: `Curated Properties for ${leadTitleName}`,
            });
            const token = res?.data?.token || res?.token;
            const url =
                res?.data?.shareUrl ||
                res?.data?.url ||
                res?.shareUrl ||
                res?.url ||
                (token ? `https://bharatproperties.co/p/${token}` : "");
            if (!url) {
                throw new Error("Portfolio link could not be generated.");
            }
            const shared = await shareContent({
                title: "Curated Property Portfolio",
                message: `Curated Property Portfolio: ${url}`,
                url,
            });
            if (!shared) {
                const msg = "Unable to share portfolio link on this device.";
                setModalFeedback({ type: "error", title: "Unavailable", message: msg });
                notifyNativeAlert("Unavailable", msg);
            } else {
                setModalFeedback({
                    type: "success",
                    title: "Portfolio Link Ready",
                    message: Platform.OS === "web" ? `Copied link to clipboard: ${url}` : `Shared link: ${url}`,
                });
            }
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.response?.data?.error || err?.message || "Failed to generate link.";
            setModalFeedback({ type: "error", title: "Portfolio Error", message: msg });
            notifyNativeAlert("Portfolio Error", msg);
        } finally {
            setSharingPortfolio(false);
        }
    };

    const handleScheduleVisit = () => {
        const selectedMatches = dispatchTargetIds
            .map((targetId) => safeMatches.find((m: any, idx: number) => String(m?._id || idx) === targetId))
            .filter(Boolean);

        const toVisitStop = (item: any) => {
            const proj =
                extractLookupLabel(item?.projectName || item?.projectId?.name || item?.inventoryId?.projectName) || "";
            const blk =
                extractLookupLabel(item?.block || item?.inventoryId?.block || item?.location) || "General";
            const unit = String(
                item?.unitNo || item?.unitNumber || item?.inventoryId?.unitNo || item?.inventoryId?.unitNumber || ""
            ).trim();
            const invId = item?.inventoryId?._id || (typeof item?.inventoryId === "string" ? item.inventoryId : undefined);
            const dealId = mode === "lead" ? item?._id : entityId;

            return {
                project: proj,
                block: blk,
                unitNo: unit,
                property: unit,
                ...(invId ? { inventoryId: String(invId) } : {}),
                ...(dealId ? { dealId: String(dealId) } : {}),
                result: "",
                feedback: "",
                interestLevel: "Warm",
                nextAction: "None",
            };
        };

        const prefillProperties =
            mode === "lead"
                ? selectedMatches.map(toVisitStop).filter((p) => p.project || p.unitNo)
                : entity
                  ? [toVisitStop(entity)].filter((p) => p.project || p.unitNo)
                  : [];

        const summaryNote =
            prefillProperties.length > 0
                ? `Site visit for ${prefillProperties.length} matched ${mode === "deal" ? "property" : "property(s)"}`
                : dispatchTargetIds.length > 0
                  ? `Site visit for ${dispatchTargetIds.length} matched ${mode === "deal" ? "lead(s)" : "property(s)"}`
                  : "Site visit from Match Center";

        router.push({
            pathname: "/add-activity",
            params: {
                id: entityId,
                type: mode === "deal" ? "Deal" : "Lead",
                actType: "Site Visit",
                entityType: mode === "deal" ? "Deal" : "Lead",
                entityId,
                activityType: "Site Visit",
                visitedProperties: JSON.stringify(prefillProperties),
                notes: summaryNote,
            },
        } as any);
    };

    const handlePinMatch = async (item: any) => {
        const invId = String(item?.inventoryId?._id || item?.inventoryId || item?._id || "");
        if (!invId || !entityId) return;
        setBusyActionId(invId);
        try {
            await pinLeadMatch(entityId, invId);
            setPinnedIds((prev) => ({ ...prev, [invId]: !prev[invId] }));
            Alert.alert("Pinned", "Match pinned for priority follow-up.");
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || "Could not pin match.");
        } finally {
            setBusyActionId(null);
        }
    };

    const handleSnoozeMatch = async (item: any) => {
        const invId = String(item?.inventoryId?._id || item?.inventoryId || item?._id || "");
        if (!invId || !entityId) return;
        setBusyActionId(invId);
        try {
            await snoozeLeadMatch(invId, { leadId: entityId, days: 7 });
            await Promise.resolve(onRefreshMatches?.(buildApiTuneParams(tune)));
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || "Could not snooze match.");
        } finally {
            setBusyActionId(null);
        }
    };

    const adjustWeight = (key: keyof MatchEngineWeights, delta: number) => {
        setDraftTune((prev) => ({
            ...prev,
            weights: {
                ...prev.weights,
                [key]: Math.max(0, Math.min(100, prev.weights[key] + delta)),
            },
        }));
    };

    const cardSurface = isDark ? theme.card : "#FFFFFF";
    const subSurface = isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC";
    const subtleBorder = isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0";

    return (
        <View style={styles.root}>
            {toastFeedback && (
                <View
                    style={[
                        styles.feedbackBanner,
                        styles.rootToastBanner,
                        toastFeedback.type === "error"
                            ? styles.feedbackError
                            : toastFeedback.type === "info"
                              ? styles.feedbackInfo
                              : styles.feedbackSuccess,
                    ]}
                    accessibilityRole="alert"
                >
                    <Ionicons
                        name={
                            toastFeedback.type === "error"
                                ? "alert-circle-outline"
                                : toastFeedback.type === "info"
                                  ? "information-circle-outline"
                                  : "checkmark-circle-outline"
                        }
                        size={18}
                        color={
                            toastFeedback.type === "error"
                                ? "#DC2626"
                                : toastFeedback.type === "info"
                                  ? "#D97706"
                                  : "#059669"
                        }
                    />
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.feedbackTitle, { color: theme.text }]}>
                            {toastFeedback.title}
                        </Text>
                        <Text style={[styles.feedbackMessage, { color: theme.textSecondary }]}>
                            {toastFeedback.message}
                        </Text>
                    </View>
                    <TouchableOpacity
                        onPress={() => setToastFeedback(null)}
                        accessibilityRole="button"
                        accessibilityLabel="Dismiss notification"
                    >
                        <Ionicons name="close" size={16} color={theme.textSecondary} />
                    </TouchableOpacity>
                </View>
            )}
            <ScrollView
                contentContainerStyle={[
                    styles.scrollContent,
                    selectedIds.length > 0 && { paddingBottom: 88 },
                ]}
                showsVerticalScrollIndicator={false}
            >
                <DetailCard>
                    <DetailSectionHeader
                        title={mode === "deal" ? "Matched Leads" : "Intelligent Deal Matches"}
                        icon="sparkles-outline"
                        color="#2563EB"
                        count={safeMatches.length}
                        rightElement={
                            <View style={styles.headerActionsRow}>
                                <TouchableOpacity
                                    style={[
                                        styles.tuneBtn,
                                        {
                                            backgroundColor: isDark ? "rgba(59,130,246,0.14)" : "#EFF6FF",
                                            borderColor: isDark ? "rgba(96,165,250,0.3)" : "#BFDBFE",
                                        },
                                    ]}
                                    onPress={openTuneModal}
                                    accessibilityRole="button"
                                    accessibilityLabel="Tune Match Engine"
                                >
                                    <Ionicons name="options-outline" size={14} color="#2563EB" />
                                    <Text style={styles.tuneBtnText}>Tune</Text>
                                </TouchableOpacity>
                                {selectedIds.length > 0 && (
                                    <TouchableOpacity
                                        style={styles.headerBulkBtn}
                                        onPress={() => openDispatchForIds()}
                                        accessibilityRole="button"
                                        accessibilityLabel="Dispatch Selected Matches"
                                    >
                                        <Ionicons name="flash" size={12} color="#60A5FA" />
                                        <Text style={styles.headerBulkBtnText}>
                                            Send ({selectedIds.length})
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        }
                    />

                    {/* Web-CRM Parity Intelligence & Filter Strip */}
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.filterStrip}
                    >
                        {(
                            [
                                { key: "all", label: `All (${safeMatches.length})` },
                                { key: "preferred", label: `Preferred (${preferredMatches.length})` },
                                { key: "excluded", label: `Excluded (${safeExcluded.length})` },
                            ] as { key: MatchFilterTab; label: string }[]
                        ).map((chip) => {
                            const active = filterTab === chip.key;
                            return (
                                <TouchableOpacity
                                    key={chip.key}
                                    style={[
                                        styles.filterChip,
                                        {
                                            backgroundColor: active
                                                ? "#2563EB"
                                                : subSurface,
                                            borderColor: active ? "#2563EB" : subtleBorder,
                                        },
                                    ]}
                                    onPress={() => setFilterTab(chip.key)}
                                >
                                    <Text
                                        style={[
                                            styles.filterChipText,
                                            { color: active ? "#FFFFFF" : theme.textSecondary },
                                        ]}
                                    >
                                        {chip.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}

                        <TouchableOpacity
                            style={[
                                styles.filterChip,
                                {
                                    backgroundColor: tune.showOtherCities
                                        ? isDark
                                            ? "rgba(139, 92, 246, 0.2)"
                                            : "#F3E8FF"
                                        : subSurface,
                                    borderColor: tune.showOtherCities ? "#8B5CF6" : subtleBorder,
                                },
                            ]}
                            onPress={toggleOtherCitiesQuick}
                            accessibilityRole="switch"
                            accessibilityState={{ checked: tune.showOtherCities }}
                        >
                            <Ionicons
                                name="globe-outline"
                                size={12}
                                color={tune.showOtherCities ? "#8B5CF6" : theme.textSecondary}
                            />
                            <Text
                                style={[
                                    styles.filterChipText,
                                    {
                                        color: tune.showOtherCities
                                            ? isDark
                                                ? "#C4B5FD"
                                                : "#6D28D9"
                                            : theme.textSecondary,
                                    },
                                ]}
                            >
                                Other Cities
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>

                    {/* Active Tune Summary Pill Row */}
                    {(tune.budgetFlexibility !== 20 || tune.sizeFlexibility !== 20 || tune.showOtherCities) && (
                        <View style={styles.activeTuneStrip}>
                            <Ionicons name="sparkles-outline" size={12} color="#2563EB" />
                            <Text style={[styles.activeTuneText, { color: theme.textSecondary }]}>
                                Flex: Budget ±{tune.budgetFlexibility}% • Size ±{tune.sizeFlexibility}%
                                {tune.showOtherCities ? " • Cross-City ON" : ""}
                            </Text>
                        </View>
                    )}

                    {/* Smart Engine Suggestions */}
                    {(() => {
                        const firstSuggestion = safeSuggestions
                            .map(extractSuggestionDisplay)
                            .find(Boolean);
                        if (!firstSuggestion) return null;
                        return (
                            <View
                                style={[
                                    styles.suggestionBanner,
                                    {
                                        backgroundColor: isDark ? "rgba(245,158,11,0.1)" : "#FFFBEB",
                                        borderColor: isDark ? "rgba(251,191,36,0.28)" : "#FDE68A",
                                    },
                                ]}
                            >
                                <Ionicons name="bulb-outline" size={15} color="#D97706" />
                                <View style={{ flex: 1 }}>
                                    {!!firstSuggestion.title && (
                                        <Text
                                            style={[
                                                styles.suggestionText,
                                                { fontWeight: "800", color: isDark ? "#FCD34D" : "#92400E" },
                                            ]}
                                        >
                                            {firstSuggestion.title}
                                        </Text>
                                    )}
                                    {!!firstSuggestion.message && (
                                        <Text
                                            style={[
                                                styles.suggestionText,
                                                { color: isDark ? "#FDE68A" : "#92400E" },
                                            ]}
                                        >
                                            {firstSuggestion.message}
                                        </Text>
                                    )}
                                </View>
                            </View>
                        );
                    })()}

                    {loading ? (
                        <View style={styles.loadingWrap}>
                            <ActivityIndicator size="small" color={theme.primary} />
                            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
                                Computing real-time matches...
                            </Text>
                        </View>
                    ) : filterTab === "excluded" ? (
                        safeExcluded.length === 0 ? (
                            <DetailEmptyBox
                                icon="shield-checkmark-outline"
                                message="No excluded candidates. All evaluated candidates matched core criteria."
                            />
                        ) : (
                            safeExcluded.map((item: any, idx: number) => (
                                <View
                                    key={String(item?._id || idx)}
                                    style={[
                                        styles.excludedCard,
                                        { backgroundColor: subSurface, borderColor: subtleBorder },
                                    ]}
                                >
                                    <View style={styles.excludedHeader}>
                                        <Text style={[styles.excludedName, { color: theme.text }]}>
                                            {resolveItemTitle(item, mode)}
                                        </Text>
                                        <View style={styles.excludedBadge}>
                                            <Text style={styles.excludedBadgeText}>EXCLUDED</Text>
                                        </View>
                                    </View>
                                    <Text style={[styles.excludedReason, { color: theme.textSecondary }]}>
                                        {extractLookupLabel(item?.excludeReason) || "Filtered out by strict match constraints"}
                                    </Text>
                                </View>
                            ))
                        )
                    ) : visibleItems.length === 0 ? (
                        <DetailEmptyBox
                            icon="git-compare-outline"
                            message={
                                emptyTitle ||
                                emptySubtitle ||
                                (filterTab === "preferred"
                                    ? "No preferred matches yet. Try adjusting flexibility in Tune."
                                    : mode === "deal"
                                      ? "No active leads match right now. Try adjusting flexibility in Tune."
                                      : "No matching deals found. Try expanding flexibility or Other Cities.")
                            }
                        />
                    ) : (
                        visibleItems.map((item: any, index: number) => {
                            const itemId = String(item?._id || index);
                            const isSelected = selectedIds.includes(itemId);
                            const score = resolveMatchScore(item);
                            const scoreColors = getScoreBadgeColors(score, isDark);
                            const title = resolveItemTitle(item, mode);
                            const isPreferred = Boolean(item?.isPreferredMatch) || score >= 75;
                            const breakdown = item?.scoreBreakdown;
                            const isBreakdownOpen = expandedScoreId === itemId;
                            const details: string[] = Array.isArray(item?.matchDetails)
                                ? item.matchDetails.map((d: any) => extractLookupLabel(d)).filter(Boolean)
                                : [];

                            const stageText = extractLookupLabel(item?.stage) || (mode === "deal" ? "Incoming" : "Open");
                            const mobileText =
                                item?.mobile ||
                                item?.phone ||
                                item?.contactDetails?.mobile ||
                                item?.contactDetails?.phones?.[0]?.number ||
                                item?.email ||
                                "";
                            const budgetMin = formatIndianBudget(item?.budgetMin ?? item?.minBudget);
                            const budgetMax = formatIndianBudget(item?.budgetMax ?? item?.maxBudget);
                            const budgetRange =
                                budgetMin && budgetMax
                                    ? `${budgetMin} – ${budgetMax}`
                                    : budgetMax || budgetMin || "Flexible Budget";
                            const priceText = formatIndianBudget(item?.price || item?.quotePrice) || "Price on Request";
                            const locationText = extractLookupLabel(item?.location || item?.sector || item?.city);
                            const sizeText = extractLookupLabel(item?.size || item?.sizeConfig);
                            const invKey = String(item?.inventoryId?._id || item?.inventoryId || itemId);
                            const isPinned = Boolean(pinnedIds[invKey] || item?.isPinned);

                            return (
                                <View
                                    key={itemId}
                                    style={[
                                        styles.matchCard,
                                        {
                                            backgroundColor: cardSurface,
                                            borderColor: isSelected
                                                ? "#2563EB"
                                                : isPreferred && isDark
                                                  ? "rgba(59,130,246,0.28)"
                                                  : isPreferred
                                                    ? "#DBEAFE"
                                                    : subtleBorder,
                                        },
                                    ]}
                                >
                                    <View style={styles.cardTopRow}>
                                        <TouchableOpacity
                                            style={[
                                                styles.checkbox,
                                                {
                                                    backgroundColor: isSelected ? "#2563EB" : "transparent",
                                                    borderColor: isSelected ? "#2563EB" : theme.textSecondary,
                                                },
                                            ]}
                                            onPress={() => toggleSelectId(itemId)}
                                            accessibilityRole="checkbox"
                                            accessibilityState={{ checked: isSelected }}
                                            accessibilityLabel={`Select ${title}`}
                                        >
                                            {isSelected && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                                        </TouchableOpacity>

                                        <TouchableOpacity
                                            style={styles.cardMainTap}
                                            activeOpacity={0.75}
                                            onPress={() =>
                                                router.push(
                                                    (mode === "deal"
                                                        ? `/lead-detail?id=${itemId}`
                                                        : `/deal-detail?id=${itemId}`) as any
                                                )
                                            }
                                        >
                                            <View style={styles.titleRow}>
                                                <View style={styles.titleWrap}>
                                                    <Text
                                                        style={[styles.cardTitle, { color: theme.text }]}
                                                        numberOfLines={1}
                                                    >
                                                        {title}
                                                    </Text>
                                                    {isPreferred && (
                                                        <View style={styles.preferredPill}>
                                                            <Ionicons name="star" size={9} color="#D97706" />
                                                            <Text style={styles.preferredText}>PREFERRED</Text>
                                                        </View>
                                                    )}
                                                </View>

                                                <View style={styles.rightTopCluster}>
                                                    {/* Local Device Direct Send (Works Offline / Bypasses Meta Billing Limits) */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary, marginTop: 4 }]}>
                            OR SEND VIA PHONE APP (LOCAL)
                        </Text>
                        <View style={styles.localSendRow}>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(34,197,94,0.14)" : "#F0FDF4",
                                        borderColor: isDark ? "rgba(34,197,94,0.35)" : "#BBF7D0",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("whatsapp")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone WhatsApp"
                            >
                                <Ionicons name="logo-whatsapp" size={16} color="#16A34A" />
                                <Text style={[styles.localSendText, { color: isDark ? "#4ADE80" : "#15803D" }]}>
                                    Phone WA
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(59,130,246,0.14)" : "#EFF6FF",
                                        borderColor: isDark ? "rgba(59,130,246,0.35)" : "#BFDBFE",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("email")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone Email"
                            >
                                <Ionicons name="mail-outline" size={16} color="#2563EB" />
                                <Text style={[styles.localSendText, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                                    Phone Email
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(245,158,11,0.14)" : "#FFFBEB",
                                        borderColor: isDark ? "rgba(245,158,11,0.35)" : "#FDE68A",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("sms")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone SMS"
                            >
                                <Ionicons name="chatbox-outline" size={16} color="#D97706" />
                                <Text style={[styles.localSendText, { color: isDark ? "#FBBF24" : "#B45309" }]}>
                                    Phone SMS
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {mode === "lead" && (
                                                        <View
                                                            style={[
                                                                styles.stageMiniPill,
                                                                {
                                                                    backgroundColor: isDark
                                                                        ? "rgba(255,255,255,0.06)"
                                                                        : "#F1F5F9",
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={[
                                                                    styles.stageMiniText,
                                                                    { color: theme.textSecondary },
                                                                ]}
                                                            >
                                                                {stageText}
                                                            </Text>
                                                        </View>
                                                    )}
                                                    <TouchableOpacity
                                                        style={[
                                                            styles.scorePill,
                                                            {
                                                                backgroundColor: scoreColors.bg,
                                                                borderColor: scoreColors.border,
                                                            },
                                                        ]}
                                                        onPress={() =>
                                                            breakdown &&
                                                            setExpandedScoreId(isBreakdownOpen ? null : itemId)
                                                        }
                                                        disabled={!breakdown}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.scorePillText,
                                                                { color: scoreColors.text },
                                                            ]}
                                                        >
                                                            {score}% Match
                                                        </Text>
                                                        {breakdown && (
                                                            <Ionicons
                                                                name={
                                                                    isBreakdownOpen
                                                                        ? "chevron-up"
                                                                        : "chevron-down"
                                                                }
                                                                size={11}
                                                                color={scoreColors.text}
                                                            />
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            </View>

                                            {/* Subtitle & Primary Metrics */}
                                            <View style={styles.metaRow}>
                                                {mode === "deal" ? (
                                                    <>
                                                        <View
                                                            style={[
                                                                styles.stageMiniPill,
                                                                {
                                                                    backgroundColor: isDark
                                                                        ? "rgba(255,255,255,0.06)"
                                                                        : "#F1F5F9",
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={[
                                                                    styles.stageMiniText,
                                                                    { color: theme.textSecondary },
                                                                ]}
                                                            >
                                                                {stageText}
                                                            </Text>
                                                        </View>
                                                        <Text
                                                            style={[
                                                                styles.metaPrimary,
                                                                { color: isDark ? "#60A5FA" : "#0B1E3D" },
                                                            ]}
                                                        >
                                                            {budgetRange}
                                                        </Text>
                                                        {!!mobileText && (
                                                            <>
                                                                <Text
                                                                    style={[
                                                                        styles.metaSecondary,
                                                                        { color: theme.textSecondary },
                                                                    ]}
                                                                >
                                                                    •
                                                                </Text>
                                                                <Text
                                                                    style={[
                                                                        styles.metaSecondary,
                                                                        { color: theme.textSecondary },
                                                                    ]}
                                                                >
                                                                    {mobileText}
                                                                </Text>
                                                            </>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        <Text
                                                            style={[
                                                                styles.metaPrimary,
                                                                { color: isDark ? "#60A5FA" : "#0B1E3D" },
                                                            ]}
                                                        >
                                                            {priceText}
                                                        </Text>
                                                        {!!sizeText && (
                                                            <Text
                                                                style={[
                                                                    styles.metaSecondary,
                                                                    { color: theme.textSecondary },
                                                                ]}
                                                            >
                                                                • {sizeText}
                                                            </Text>
                                                        )}
                                                        {!!locationText && (
                                                            <Text
                                                                style={[
                                                                    styles.metaSecondary,
                                                                    { color: theme.textSecondary },
                                                                ]}
                                                                numberOfLines={1}
                                                            >
                                                                • {locationText}
                                                            </Text>
                                                        )}
                                                    </>
                                                )}
                                            </View>

                                            {/* Expandable Score Breakdown */}
                                            {isBreakdownOpen && breakdown && (
                                                <View
                                                    style={[
                                                        styles.breakdownBox,
                                                        { backgroundColor: subSurface, borderColor: subtleBorder },
                                                    ]}
                                                >
                                                    {(
                                                        [
                                                            { label: "Location", val: breakdown.location },
                                                            { label: "Type", val: breakdown.type },
                                                            { label: "Budget", val: breakdown.budget },
                                                            { label: "Size", val: breakdown.size },
                                                        ] as { label: string; val: any }[]
                                                    ).map((metric) => {
                                                        const formatted = formatBreakdownMetric(metric.val);
                                                        return (
                                                            <View key={metric.label} style={styles.breakdownItem}>
                                                                <Text
                                                                    style={[
                                                                        styles.breakdownLabel,
                                                                        { color: theme.textSecondary },
                                                                    ]}
                                                                >
                                                                    {metric.label}
                                                                </Text>
                                                                <Text
                                                                    style={[
                                                                        styles.breakdownValue,
                                                                        { color: theme.text },
                                                                    ]}
                                                                >
                                                                    {formatted.primary}
                                                                </Text>
                                                            </View>
                                                        );
                                                    })}
                                                </View>
                                            )}

                                            {/* Single-Line Horizontal Scrollable Match Reason Chips */}
                                            {details.length > 0 && (
                                                <ScrollView
                                                    horizontal
                                                    showsHorizontalScrollIndicator={false}
                                                    contentContainerStyle={styles.reasonChipsRow}
                                                >
                                                    {details.map((detail, idx) => (
                                                        <View
                                                            key={idx}
                                                            style={[
                                                                styles.reasonChip,
                                                                {
                                                                    backgroundColor: subSurface,
                                                                    borderColor: subtleBorder,
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={[
                                                                    styles.reasonChipText,
                                                                    { color: theme.textSecondary },
                                                                ]}
                                                            >
                                                                {detail}
                                                            </Text>
                                                        </View>
                                                    ))}
                                                </ScrollView>
                                            )}
                                        </TouchableOpacity>
                                    </View>

                                    {/* Card Footer Row: Dispatch Status + Quick Actions */}
                                    <View style={[styles.cardFooter, { borderTopColor: subtleBorder }]}>
                                        <View style={styles.footerLeft}>
                                            {item?.lastDispatch?.date ? (
                                                <View style={styles.sentPill}>
                                                    <Ionicons name="checkmark-done" size={11} color="#10B981" />
                                                    <Text style={styles.sentText}>
                                                        SENT:{" "}
                                                        {new Date(item.lastDispatch.date)
                                                            .toLocaleDateString("en-IN", {
                                                                day: "numeric",
                                                                month: "short",
                                                            })
                                                            .toUpperCase()}
                                                    </Text>
                                                </View>
                                            ) : (
                                                <Text style={[styles.notSentText, { color: theme.textSecondary }]}>
                                                    Not dispatched yet
                                                </Text>
                                            )}
                                        </View>

                                        <View style={styles.footerActions}>
                                            {/* Local Device Direct Send (Works Offline / Bypasses Meta Billing Limits) */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary, marginTop: 4 }]}>
                            OR SEND VIA PHONE APP (LOCAL)
                        </Text>
                        <View style={styles.localSendRow}>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(34,197,94,0.14)" : "#F0FDF4",
                                        borderColor: isDark ? "rgba(34,197,94,0.35)" : "#BBF7D0",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("whatsapp")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone WhatsApp"
                            >
                                <Ionicons name="logo-whatsapp" size={16} color="#16A34A" />
                                <Text style={[styles.localSendText, { color: isDark ? "#4ADE80" : "#15803D" }]}>
                                    Phone WA
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(59,130,246,0.14)" : "#EFF6FF",
                                        borderColor: isDark ? "rgba(59,130,246,0.35)" : "#BFDBFE",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("email")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone Email"
                            >
                                <Ionicons name="mail-outline" size={16} color="#2563EB" />
                                <Text style={[styles.localSendText, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                                    Phone Email
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(245,158,11,0.14)" : "#FFFBEB",
                                        borderColor: isDark ? "rgba(245,158,11,0.35)" : "#FDE68A",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("sms")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone SMS"
                            >
                                <Ionicons name="chatbox-outline" size={16} color="#D97706" />
                                <Text style={[styles.localSendText, { color: isDark ? "#FBBF24" : "#B45309" }]}>
                                    Phone SMS
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {mode === "lead" && (
                                                <>
                                                    <TouchableOpacity
                                                        style={[
                                                            styles.miniActionBtn,
                                                            { borderColor: subtleBorder },
                                                            isPinned && {
                                                                backgroundColor: "rgba(245,158,11,0.14)",
                                                                borderColor: "#F59E0B",
                                                            },
                                                        ]}
                                                        onPress={() => handlePinMatch(item)}
                                                        disabled={busyActionId === invKey}
                                                        accessibilityLabel={`Pin ${title}`}
                                                    >
                                                        <Ionicons
                                                            name={isPinned ? "bookmark" : "bookmark-outline"}
                                                            size={12}
                                                            color={isPinned ? "#D97706" : theme.textSecondary}
                                                        />
                                                        <Text
                                                            style={[
                                                                styles.miniActionText,
                                                                {
                                                                    color: isPinned
                                                                        ? "#D97706"
                                                                        : theme.textSecondary,
                                                                },
                                                            ]}
                                                        >
                                                            {isPinned ? "Pinned" : "Pin"}
                                                        </Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.miniActionBtn, { borderColor: subtleBorder }]}
                                                        onPress={() => handleSnoozeMatch(item)}
                                                        disabled={busyActionId === invKey}
                                                        accessibilityLabel={`Snooze ${title}`}
                                                    >
                                                        <Ionicons
                                                            name="time-outline"
                                                            size={12}
                                                            color={theme.textSecondary}
                                                        />
                                                        <Text
                                                            style={[
                                                                styles.miniActionText,
                                                                { color: theme.textSecondary },
                                                            ]}
                                                        >
                                                            Snooze
                                                        </Text>
                                                    </TouchableOpacity>
                                                </>
                                            )}

                                            <TouchableOpacity
                                                style={styles.quickSendBtn}
                                                onPress={() => openDispatchForIds(itemId)}
                                                accessibilityLabel={`Send to ${title}`}
                                            >
                                                <Ionicons name="paper-plane-outline" size={12} color="#2563EB" />
                                                <Text style={styles.quickSendText}>Send</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                </View>
                            );
                        })
                    )}
                </DetailCard>
            </ScrollView>

            {/* Sticky Bottom Selection Action Bar */}
            {selectedIds.length > 0 && (
                <View
                    style={[
                        styles.stickyBar,
                        {
                            backgroundColor: isDark ? "#0F172A" : "#FFFFFF",
                            borderTopColor: subtleBorder,
                        },
                    ]}
                >
                    <TouchableOpacity
                        style={[styles.stickyClearBtn, { borderColor: subtleBorder }]}
                        onPress={() => setSelectedIds([])}
                    >
                        <Text style={[styles.stickyClearText, { color: theme.textSecondary }]}>Clear</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.stickyVisitBtn, { borderColor: subtleBorder }]}
                        onPress={handleScheduleVisit}
                    >
                        <Ionicons name="calendar-outline" size={14} color="#10B981" />
                        <Text style={[styles.stickyVisitText, { color: theme.text }]}>Visit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.stickySendBtn}
                        onPress={() => openDispatchForIds()}
                    >
                        <Ionicons name="flash" size={14} color="#FFFFFF" />
                        <Text style={styles.stickySendText}>Send ({selectedIds.length})</Text>
                    </TouchableOpacity>
                </View>
            )}

            {/* Tune Engine Modal */}
            {tuneModalVisible && (
            <Modal
                visible={tuneModalVisible}
                transparent
                animationType="slide"
                onRequestClose={() => setTuneModalVisible(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setTuneModalVisible(false)}>
                    <Pressable
                        style={[
                            styles.modalSheet,
                            { backgroundColor: isDark ? "#111827" : "#FFFFFF" },
                        ]}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                        <View style={styles.modalHeader}>
                            <View>
                                <Text style={[styles.modalTitle, { color: theme.text }]}>
                                    Tune Matching Engine
                                </Text>
                                <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
                                    Adjust live tolerance & weighting parameters
                                </Text>
                            </View>
                            <TouchableOpacity onPress={() => setTuneModalVisible(false)}>
                                <Ionicons name="close" size={22} color={theme.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary }]}>
                            BUDGET FLEXIBILITY (±{draftTune.budgetFlexibility}%)
                        </Text>
                        <View style={styles.presetRow}>
                            {FLEX_PRESETS.map((val) => {
                                const active = draftTune.budgetFlexibility === val;
                                return (
                                    <TouchableOpacity
                                        key={`budget-${val}`}
                                        style={[
                                            styles.presetChip,
                                            {
                                                backgroundColor: active ? "#2563EB" : subSurface,
                                                borderColor: active ? "#2563EB" : subtleBorder,
                                            },
                                        ]}
                                        onPress={() =>
                                            setDraftTune((prev) => ({ ...prev, budgetFlexibility: val }))
                                        }
                                        accessibilityRole="button"
                                        accessibilityLabel={`Budget ±${val}%`}
                                    >
                                        <Text
                                            style={[
                                                styles.presetChipText,
                                                { color: active ? "#FFFFFF" : theme.text },
                                            ]}
                                        >
                                            ±{val}%
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary }]}>
                            SIZE FLEXIBILITY (±{draftTune.sizeFlexibility}%)
                        </Text>
                        <View style={styles.presetRow}>
                            {FLEX_PRESETS.map((val) => {
                                const active = draftTune.sizeFlexibility === val;
                                return (
                                    <TouchableOpacity
                                        key={`size-${val}`}
                                        style={[
                                            styles.presetChip,
                                            {
                                                backgroundColor: active ? "#2563EB" : subSurface,
                                                borderColor: active ? "#2563EB" : subtleBorder,
                                            },
                                        ]}
                                        onPress={() =>
                                            setDraftTune((prev) => ({ ...prev, sizeFlexibility: val }))
                                        }
                                        accessibilityRole="button"
                                        accessibilityLabel={`Size ±${val}%`}
                                    >
                                        <Text
                                            style={[
                                                styles.presetChipText,
                                                { color: active ? "#FFFFFF" : theme.text },
                                            ]}
                                        >
                                            ±{val}%
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <View style={[styles.switchRow, { borderColor: subtleBorder }]}>
                            <View style={styles.switchLabelWrap}>
                                <Text style={[styles.switchTitle, { color: theme.text }]}>
                                    Show Other Cities
                                </Text>
                                <Text style={[styles.switchSub, { color: theme.textSecondary }]}>
                                    Include cross-city matches outside target city
                                </Text>
                            </View>
                            <Switch
                                value={draftTune.showOtherCities}
                                onValueChange={(v) =>
                                    setDraftTune((prev) => ({ ...prev, showOtherCities: v }))
                                }
                            />
                        </View>

                        {/* Local Device Direct Send (Works Offline / Bypasses Meta Billing Limits) */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary, marginTop: 4 }]}>
                            OR SEND VIA PHONE APP (LOCAL)
                        </Text>
                        <View style={styles.localSendRow}>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(34,197,94,0.14)" : "#F0FDF4",
                                        borderColor: isDark ? "rgba(34,197,94,0.35)" : "#BBF7D0",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("whatsapp")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone WhatsApp"
                            >
                                <Ionicons name="logo-whatsapp" size={16} color="#16A34A" />
                                <Text style={[styles.localSendText, { color: isDark ? "#4ADE80" : "#15803D" }]}>
                                    Phone WA
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(59,130,246,0.14)" : "#EFF6FF",
                                        borderColor: isDark ? "rgba(59,130,246,0.35)" : "#BFDBFE",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("email")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone Email"
                            >
                                <Ionicons name="mail-outline" size={16} color="#2563EB" />
                                <Text style={[styles.localSendText, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                                    Phone Email
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(245,158,11,0.14)" : "#FFFBEB",
                                        borderColor: isDark ? "rgba(245,158,11,0.35)" : "#FDE68A",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("sms")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone SMS"
                            >
                                <Ionicons name="chatbox-outline" size={16} color="#D97706" />
                                <Text style={[styles.localSendText, { color: isDark ? "#FBBF24" : "#B45309" }]}>
                                    Phone SMS
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {mode === "lead" && (
                            <>
                                <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary }]}>
                                    ENGINE WEIGHTING
                                </Text>
                                {(
                                    [
                                        { key: "location", label: "Location Priority" },
                                        { key: "type", label: "Property Type Priority" },
                                        { key: "budget", label: "Budget Priority" },
                                        { key: "size", label: "Size Priority" },
                                    ] as { key: keyof MatchEngineWeights; label: string }[]
                                ).map((w) => (
                                    <View key={w.key} style={styles.weightRow}>
                                        <Text style={[styles.weightLabel, { color: theme.text }]}>
                                            {w.label}
                                        </Text>
                                        <View style={styles.weightControls}>
                                            <TouchableOpacity
                                                style={[styles.stepperBtn, { borderColor: subtleBorder }]}
                                                onPress={() => adjustWeight(w.key, -5)}
                                            >
                                                <Text style={{ color: theme.text, fontWeight: "700" }}>-</Text>
                                            </TouchableOpacity>
                                            <Text style={[styles.weightVal, { color: theme.text }]}>
                                                {draftTune.weights[w.key]}%
                                            </Text>
                                            <TouchableOpacity
                                                style={[styles.stepperBtn, { borderColor: subtleBorder }]}
                                                onPress={() => adjustWeight(w.key, 5)}
                                            >
                                                <Text style={{ color: theme.text, fontWeight: "700" }}>+</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                ))}
                            </>
                        )}

                        <View style={styles.modalFooterRow}>
                            <TouchableOpacity
                                style={[styles.resetBtn, { borderColor: subtleBorder }]}
                                onPress={resetTuneDefaults}
                            >
                                <Text style={[styles.resetBtnText, { color: theme.textSecondary }]}>
                                    Reset Defaults
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.applyBtn} onPress={applyTuneSettings}>
                                <Text style={styles.applyBtnText}>Apply & Re-Sync</Text>
                            </TouchableOpacity>
                        </View>
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </Modal>
            )}

            {/* Enterprise 4-Channel Dispatch Strategy Modal */}
            {dispatchModalVisible && (
            <Modal
                visible={dispatchModalVisible}
                transparent
                animationType="fade"
                onRequestClose={closeDispatchModal}
            >
                <Pressable style={styles.modalBackdrop} onPress={closeDispatchModal}>
                    <Pressable
                        style={[
                            styles.modalSheet,
                            { backgroundColor: isDark ? "#111827" : "#FFFFFF" },
                        ]}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                        <View style={styles.modalHeader}>
                            <View style={{ flex: 1, paddingRight: 12 }}>
                                <Text style={[styles.modalTitle, { color: theme.text }]}>
                                    Dispatch Strategy
                                </Text>
                                <Text style={[styles.modalSubtitle, { color: theme.textSecondary }]}>
                                    Sending {dispatchTargetIds.length} matched{" "}
                                    {mode === "deal" ? "lead(s)" : "property(s)"}
                                    {dispatchTargetSummaries.length > 0
                                        ? ` • ${dispatchTargetSummaries.slice(0, 2).join(", ")}${dispatchTargetSummaries.length > 2 ? ` +${dispatchTargetSummaries.length - 2}` : ""}`
                                        : ""}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={closeDispatchModal}
                                accessibilityRole="button"
                                accessibilityLabel="Close Dispatch Strategy"
                            >
                                <Ionicons name="close" size={22} color={theme.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {modalFeedback && (
                            <View
                                style={[
                                    styles.feedbackBanner,
                                    modalFeedback.type === "error"
                                        ? styles.feedbackError
                                        : modalFeedback.type === "info"
                                          ? styles.feedbackInfo
                                          : styles.feedbackSuccess,
                                ]}
                                accessibilityRole="alert"
                            >
                                <Ionicons
                                    name={
                                        modalFeedback.type === "error"
                                            ? "alert-circle-outline"
                                            : modalFeedback.type === "info"
                                              ? "information-circle-outline"
                                              : "checkmark-circle-outline"
                                    }
                                    size={17}
                                    color={
                                        modalFeedback.type === "error"
                                            ? "#DC2626"
                                            : modalFeedback.type === "info"
                                              ? "#D97706"
                                              : "#059669"
                                    }
                                />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.feedbackTitle, { color: theme.text }]}>
                                        {modalFeedback.title}
                                    </Text>
                                    <Text style={[styles.feedbackMessage, { color: theme.textSecondary }]}>
                                        {modalFeedback.message}
                                    </Text>
                                    {modalFeedback.type === "error" && (
                                        <TouchableOpacity
                                            onPress={() => handleLocalDeviceSend("whatsapp")}
                                            style={{
                                                marginTop: 8,
                                                flexDirection: "row",
                                                alignItems: "center",
                                                gap: 5,
                                                alignSelf: "flex-start",
                                                backgroundColor: "#16A34A",
                                                paddingHorizontal: 10,
                                                paddingVertical: 5,
                                                borderRadius: 8,
                                            }}
                                            accessibilityRole="button"
                                            accessibilityLabel="Send via Phone WhatsApp Instead"
                                        >
                                            <Ionicons name="logo-whatsapp" size={13} color="#FFFFFF" />
                                            <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "800" }}>
                                                Send via Phone WhatsApp Instead
                                            </Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        )}

                        {/* Web-CRM Privacy Toggles */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary }]}>
                            PRIVACY & REDACTION
                        </Text>
                        <View
                            style={[
                                styles.privacyBox,
                                { backgroundColor: subSurface, borderColor: subtleBorder },
                            ]}
                        >
                            {(
                                [
                                    {
                                        key: "hidePrice",
                                        label: "Hide Exact Price / Budget",
                                        value: hidePrice,
                                        setter: setHidePrice,
                                    },
                                    {
                                        key: "hideUnit",
                                        label: "Hide Unit / Flat Number",
                                        value: hideUnit,
                                        setter: setHideUnit,
                                    },
                                    {
                                        key: "hideLocation",
                                        label: "Hide Exact Location / Block",
                                        value: hideLocation,
                                        setter: setHideLocation,
                                    },
                                ] as const
                            ).map((toggle) => (
                                <View key={toggle.key} style={styles.privacyRow}>
                                    <Text style={[styles.privacyLabel, { color: theme.text }]}>
                                        {toggle.label}
                                    </Text>
                                    <Switch
                                        value={toggle.value}
                                        onValueChange={toggle.setter}
                                        accessibilityLabel={toggle.label}
                                    />
                                </View>
                            ))}
                        </View>

                        {/* 4 Omnichannel Gateways */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary }]}>
                            SELECT CHANNELS
                        </Text>
                        <View style={styles.channelGrid}>
                            {CHANNEL_OPTIONS.map((ch) => {
                                const active = selectedChannels.includes(ch.key);
                                return (
                                    <TouchableOpacity
                                        key={ch.key}
                                        style={[
                                            styles.channelTile,
                                            {
                                                backgroundColor: active
                                                    ? `${ch.color}18`
                                                    : subSurface,
                                                borderColor: active ? ch.color : subtleBorder,
                                            },
                                        ]}
                                        onPress={() => toggleChannel(ch.key)}
                                        accessibilityRole="checkbox"
                                        accessibilityState={{ checked: active }}
                                        accessibilityLabel={ch.label}
                                    >
                                        <Ionicons
                                            name={ch.icon}
                                            size={18}
                                            color={active ? ch.color : theme.textSecondary}
                                        />
                                        <Text
                                            style={[
                                                styles.channelLabel,
                                                { color: active ? theme.text : theme.textSecondary },
                                            ]}
                                        >
                                            {ch.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* Local Device Direct Send (Works Offline / Bypasses Meta Billing Limits) */}
                        <Text style={[styles.tuneSectionLabel, { color: theme.textSecondary, marginTop: 4 }]}>
                            OR SEND VIA PHONE APP (LOCAL)
                        </Text>
                        <View style={styles.localSendRow}>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(34,197,94,0.14)" : "#F0FDF4",
                                        borderColor: isDark ? "rgba(34,197,94,0.35)" : "#BBF7D0",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("whatsapp")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone WhatsApp"
                            >
                                <Ionicons name="logo-whatsapp" size={16} color="#16A34A" />
                                <Text style={[styles.localSendText, { color: isDark ? "#4ADE80" : "#15803D" }]}>
                                    Phone WA
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(59,130,246,0.14)" : "#EFF6FF",
                                        borderColor: isDark ? "rgba(59,130,246,0.35)" : "#BFDBFE",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("email")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone Email"
                            >
                                <Ionicons name="mail-outline" size={16} color="#2563EB" />
                                <Text style={[styles.localSendText, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                                    Phone Email
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.localSendBtn,
                                    {
                                        backgroundColor: isDark ? "rgba(245,158,11,0.14)" : "#FFFBEB",
                                        borderColor: isDark ? "rgba(245,158,11,0.35)" : "#FDE68A",
                                    },
                                ]}
                                onPress={() => handleLocalDeviceSend("sms")}
                                accessibilityRole="button"
                                accessibilityLabel="Phone SMS"
                            >
                                <Ionicons name="chatbox-outline" size={16} color="#D97706" />
                                <Text style={[styles.localSendText, { color: isDark ? "#FBBF24" : "#B45309" }]}>
                                    Phone SMS
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {mode === "lead" && (
                            <TouchableOpacity
                                style={[
                                    styles.portfolioBtn,
                                    {
                                        backgroundColor: isDark
                                            ? "rgba(37,99,235,0.14)"
                                            : "#EFF6FF",
                                        borderColor: isDark
                                            ? "rgba(96,165,250,0.35)"
                                            : "#BFDBFE",
                                    },
                                ]}
                                onPress={handleSharePortfolio}
                                disabled={sharingPortfolio}
                            >
                                {sharingPortfolio ? (
                                    <ActivityIndicator size="small" color="#2563EB" />
                                ) : (
                                    <>
                                        <Ionicons name="link-outline" size={16} color="#2563EB" />
                                        <Text style={styles.portfolioBtnText}>
                                            Share Curated Portfolio Link
                                        </Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        )}

                        <View style={styles.modalFooterRow}>
                            <TouchableOpacity
                                style={[styles.resetBtn, { borderColor: subtleBorder }]}
                                onPress={closeDispatchModal}
                                disabled={sending}
                                accessibilityRole="button"
                                accessibilityLabel="Cancel Dispatch"
                            >
                                <Text style={[styles.resetBtnText, { color: theme.textSecondary }]}>
                                    Cancel
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.applyBtn, sending && { opacity: 0.7 }]}
                                onPress={handleSendDispatch}
                                disabled={sending}
                                accessibilityRole="button"
                                accessibilityLabel="Dispatch Now"
                            >
                                {sending ? (
                                    <ActivityIndicator size="small" color="#FFFFFF" />
                                ) : (
                                    <Text style={styles.applyBtnText}>Dispatch Now</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </Modal>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1 },
    scrollContent: { padding: 14, paddingBottom: 32 },
    headerActionsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    tuneBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1,
    },
    tuneBtnText: { color: "#2563EB", fontSize: 12, fontWeight: "700" },
    headerBulkBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "#0B1E3D",
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 10,
    },
    headerBulkBtnText: { color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" },
    filterStrip: { gap: 8, paddingVertical: 8 },
    filterChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 20,
        borderWidth: 1,
    },
    filterChipText: { fontSize: 12, fontWeight: "700" },
    activeTuneStrip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginBottom: 8,
    },
    activeTuneText: { fontSize: 11.5, fontWeight: "600" },
    suggestionBanner: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        marginBottom: 10,
    },
    suggestionText: { flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 17 },
    loadingWrap: { paddingVertical: 28, alignItems: "center", gap: 8 },
    loadingText: { fontSize: 12.5, fontWeight: "600" },
    excludedCard: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
    },
    excludedHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 4,
    },
    excludedName: { fontSize: 13.5, fontWeight: "700", flex: 1 },
    excludedBadge: {
        backgroundColor: "rgba(239,68,68,0.12)",
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
    },
    excludedBadgeText: { color: "#EF4444", fontSize: 10, fontWeight: "800" },
    excludedReason: { fontSize: 12, lineHeight: 16 },
    matchCard: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 12,
        marginBottom: 10,
    },
    cardTopRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    checkbox: {
        width: 20,
        height: 20,
        borderRadius: 6,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 2,
    },
    cardMainTap: { flex: 1 },
    titleRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 8,
    },
    titleWrap: { flex: 1, gap: 4 },
    cardTitle: { fontSize: 14.5, fontWeight: "800" },
    preferredPill: {
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        backgroundColor: "rgba(245,158,11,0.14)",
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    preferredText: { color: "#D97706", fontSize: 9.5, fontWeight: "800" },
    rightTopCluster: { alignItems: "flex-end", gap: 4 },
    stageMiniPill: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
    },
    stageMiniText: { fontSize: 10.5, fontWeight: "700" },
    scorePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 10,
        borderWidth: 1,
    },
    scorePillText: { fontSize: 11, fontWeight: "800" },
    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        marginTop: 6,
    },
    metaPrimary: { fontSize: 12.5, fontWeight: "800" },
    metaSecondary: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
    breakdownBox: {
        flexDirection: "row",
        justifyContent: "space-between",
        padding: 8,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 8,
    },
    breakdownItem: { alignItems: "center", flex: 1 },
    breakdownLabel: { fontSize: 10, fontWeight: "600" },
    breakdownValue: { fontSize: 12, fontWeight: "800", marginTop: 2 },
    reasonChipsRow: { gap: 6, marginTop: 8, paddingRight: 6 },
    reasonChip: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
    },
    reasonChipText: { fontSize: 11, fontWeight: "600" },
    cardFooter: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        borderTopWidth: 1,
        marginTop: 10,
        paddingTop: 8,
    },
    footerLeft: { flex: 1 },
    sentPill: { flexDirection: "row", alignItems: "center", gap: 4 },
    sentText: { fontSize: 10, color: "#10B981", fontWeight: "800" },
    notSentText: { fontSize: 10.5, fontWeight: "500" },
    footerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
    miniActionBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
    },
    miniActionText: { fontSize: 11, fontWeight: "700" },
    quickSendBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "rgba(37, 99, 235, 0.1)",
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 8,
    },
    quickSendText: { color: "#2563EB", fontSize: 11.5, fontWeight: "700" },
    stickyBar: {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderTopWidth: 1,
    },
    stickyClearBtn: {
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
    },
    stickyClearText: { fontSize: 12.5, fontWeight: "700" },
    stickyVisitBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
    },
    stickyVisitText: { fontSize: 12.5, fontWeight: "700" },
    stickySendBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        backgroundColor: "#2563EB",
        paddingVertical: 10,
        borderRadius: 10,
    },
    stickySendText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    modalBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.55)",
        justifyContent: "flex-end",
    },
    modalSheet: {
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        padding: 18,
        maxHeight: "88%",
        width: "100%",
        maxWidth: 540,
        alignSelf: "center",
    },
    feedbackBanner: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 10,
    },
    rootToastBanner: {
        marginHorizontal: 14,
        marginTop: 10,
        marginBottom: 0,
    },
    feedbackError: {
        backgroundColor: "rgba(239, 68, 68, 0.1)",
        borderColor: "rgba(239, 68, 68, 0.35)",
    },
    feedbackSuccess: {
        backgroundColor: "rgba(16, 185, 129, 0.1)",
        borderColor: "rgba(16, 185, 129, 0.35)",
    },
    feedbackInfo: {
        backgroundColor: "rgba(245, 158, 11, 0.1)",
        borderColor: "rgba(245, 158, 11, 0.35)",
    },
    feedbackTitle: { fontSize: 12.5, fontWeight: "800" },
    feedbackMessage: { fontSize: 12, fontWeight: "500", lineHeight: 16, marginTop: 1 },
    modalHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
        marginBottom: 14,
    },
    modalTitle: { fontSize: 17, fontWeight: "800" },
    modalSubtitle: { fontSize: 12.5, fontWeight: "500", marginTop: 2 },
    tuneSectionLabel: {
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 0.4,
        marginTop: 10,
        marginBottom: 8,
    },
    presetRow: { flexDirection: "row", gap: 8, marginBottom: 6 },
    presetChip: {
        flex: 1,
        alignItems: "center",
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
    },
    presetChipText: { fontSize: 12, fontWeight: "700" },
    switchRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 10,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        marginTop: 8,
    },
    switchLabelWrap: { flex: 1, paddingRight: 10 },
    switchTitle: { fontSize: 13.5, fontWeight: "700" },
    switchSub: { fontSize: 11.5, marginTop: 2 },
    weightRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 6,
    },
    weightLabel: { fontSize: 13, fontWeight: "600" },
    weightControls: { flexDirection: "row", alignItems: "center", gap: 10 },
    stepperBtn: {
        width: 28,
        height: 28,
        borderRadius: 8,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    weightVal: { minWidth: 38, textAlign: "center", fontSize: 13, fontWeight: "700" },
    privacyBox: {
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 4,
    },
    privacyRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 6,
    },
    privacyLabel: { fontSize: 13, fontWeight: "600" },
    channelGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
    channelTile: {
        width: "48%",
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    channelLabel: { fontSize: 12.5, fontWeight: "700" },
    localSendRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
    localSendBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 10,
        borderRadius: 11,
        borderWidth: 1,
    },
    localSendText: { fontSize: 12, fontWeight: "800" },
    portfolioBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 11,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
    },
    portfolioBtnText: { color: "#2563EB", fontSize: 13, fontWeight: "700" },
    modalFooterRow: { flexDirection: "row", gap: 10, marginTop: 14 },
    resetBtn: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    resetBtnText: { fontSize: 13, fontWeight: "700" },
    applyBtn: {
        flex: 1.4,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#2563EB",
        paddingVertical: 12,
        borderRadius: 12,
    },
    applyBtnText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
});
