import React, { useState, useEffect, useCallback } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    ActivityIndicator, Alert, Linking, Platform, Modal, TextInput, Pressable
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
    getActivityById,
    updateActivity,
    deleteActivity,
    getSiteVisitJourneyLink,
    resendSiteVisitJourney,
    revokeSiteVisitJourneyLink,
    rescheduleSiteVisit,
    cancelSiteVisit,
    Activity,
} from "@/services/activities.service";
import { shareContent } from "@/utils/share";
import { extractActivityRecordingUrl } from "@/utils/callAudio";
import { CallRecordingPlayer } from "@/components/common/CallRecordingPlayer";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

const TYPE_COLORS: Record<string, string> = {
    "Call": "#3B82F6",
    "Meeting": "#8B5CF6",
    "Site Visit": "#10B981",
    "Task": "#F59E0B",
    "Email": "#64748B"
};

function getSiteVisitLifecycleStatus(act: Activity) {
    const details = act.details || {};
    if (act.status === "Cancelled") {
        return { label: "Cancelled", color: "#EF4444", bg: "rgba(239, 68, 68, 0.12)", icon: "ban-outline" as const };
    }
    if (details.journeyRevoked) {
        return { label: "Link Revoked", color: "#EF4444", bg: "rgba(239, 68, 68, 0.12)", icon: "close-circle-outline" as const };
    }
    if (details.rescheduleRequested || details.confirmationStatus === "RESCHEDULE_REQUESTED") {
        return { label: "Reschedule Requested", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.14)", icon: "calendar-outline" as const };
    }
    if (details.journeyOpened) {
        return { label: "Journey Opened", color: "#8B5CF6", bg: "rgba(139, 92, 246, 0.14)", icon: "eye-outline" as const };
    }
    const deliveryStatus = String(details.journeyDeliveryStatus || "").toUpperCase();
    const dispatchStatus = String(details.journeyDispatchStatus || "").toUpperCase();
    if (deliveryStatus === "READ") {
        return { label: "Journey Read", color: "#059669", bg: "rgba(5, 150, 105, 0.14)", icon: "checkmark-done-outline" as const };
    }
    if (deliveryStatus === "DELIVERED" || (!deliveryStatus && details.journeyShared)) {
        return { label: "Journey Delivered", color: "#10B981", bg: "rgba(16, 185, 129, 0.14)", icon: "checkmark-done-outline" as const };
    }
    if (deliveryStatus === "SENT" || dispatchStatus === "SENT") {
        return { label: "Journey Sent", color: "#06B6D4", bg: "rgba(6, 182, 212, 0.14)", icon: "paper-plane-outline" as const };
    }
    if (dispatchStatus === "ACCEPTED") {
        return { label: "Journey Accepted", color: "#0284C7", bg: "rgba(2, 132, 199, 0.14)", icon: "time-outline" as const };
    }
    if (details.confirmationStatus === "CONFIRMED_JOURNEY_PENDING" || (details.customerConfirmed && dispatchStatus === "FAILED")) {
        return { label: "Confirmed · Journey Pending", color: "#D97706", bg: "rgba(217, 119, 6, 0.14)", icon: "alert-circle-outline" as const };
    }
    if (details.customerConfirmed || details.confirmationStatus === "CONFIRMED") {
        return { label: "Confirmed", color: "#10B981", bg: "rgba(16, 185, 129, 0.14)", icon: "checkmark-circle-outline" as const };
    }
    return { label: "Awaiting Confirmation", color: "#64748B", bg: "rgba(100, 116, 139, 0.12)", icon: "hourglass-outline" as const };
}

export default function ActivityDetailScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams();
    const [activity, setActivity] = useState<Activity | null>(null);
    const [loading, setLoading] = useState(true);
    const [notFoundError, setNotFoundError] = useState<string | null>(null);
    const [updating, setUpdating] = useState(false);
    const [journeyLoading, setJourneyLoading] = useState(false);
    const [journeyUrl, setJourneyUrl] = useState<string | null>(null);

    // Reschedule & Cancel modal states for Site Visit
    const [rescheduleModalVisible, setRescheduleModalVisible] = useState(false);
    const [reschedDate, setReschedDate] = useState(new Date().toISOString().split("T")[0]);
    const [reschedTime, setReschedTime] = useState("11:00");
    const [reschedReason, setReschedReason] = useState("");
    const [showReschedDatePicker, setShowReschedDatePicker] = useState(false);
    const [showReschedTimePicker, setShowReschedTimePicker] = useState(false);

    const [cancelModalVisible, setCancelModalVisible] = useState(false);
    const [cancelReason, setCancelReason] = useState("");

    const resolveJourneyUrl = async (rotate = false): Promise<string | null> => {
        if (!activity?._id) return null;
        if (!rotate && journeyUrl) return journeyUrl;
        if (!rotate && activity.details?.journeyUrl) return activity.details.journeyUrl;
        const res = await getSiteVisitJourneyLink(activity._id, rotate);
        const data = res?.data || res;
        const link = data?.url || data?.journeyUrl || data?.link || null;
        if (link) setJourneyUrl(link);
        return link;
    };

    const handleShareJourneyLink = async (rotate = false) => {
        if (!activity?._id) return;
        setJourneyLoading(true);
        try {
            const link = await resolveJourneyUrl(rotate);
            if (link) {
                await shareContent({
                    title: "Site Visit Journey",
                    message: `Live Site Visit Itinerary & Navigation:\n${link}`,
                    url: link,
                });
                if (rotate) {
                    Alert.alert("Link Rotated", "Previous journey link has been invalidated and new link shared.");
                }
            } else {
                Alert.alert("Journey Link", "Journey link generated.");
            }
        } catch (err: any) {
            Alert.alert("Journey Link Error", err?.response?.data?.message || "Could not generate Site Visit Journey link.");
        } finally {
            setJourneyLoading(false);
        }
    };

    const handlePreviewJourney = async () => {
        if (!activity?._id) return;
        setJourneyLoading(true);
        try {
            const link = await resolveJourneyUrl(false);
            if (link) {
                Linking.openURL(link);
            } else {
                Alert.alert("Unavailable", "No active journey link available for this site visit.");
            }
        } catch (err: any) {
            Alert.alert("Preview Error", err?.response?.data?.message || "Could not open journey link.");
        } finally {
            setJourneyLoading(false);
        }
    };

    const handleResendJourney = async () => {
        if (!activity?._id) return;
        setJourneyLoading(true);
        try {
            const res = await resendSiteVisitJourney(activity._id);
            Alert.alert(res?.success ? "Sent" : "Queued / Pending", res?.message || "Site Visit journey link dispatched to client.");
            fetchActivity();
        } catch (err: any) {
            Alert.alert("Resend Failed", err?.response?.data?.message || "Could not resend journey link.");
        } finally {
            setJourneyLoading(false);
        }
    };

    const handleRevokeJourney = async () => {
        if (!activity?._id) return;
        const doRevoke = async () => {
            setJourneyLoading(true);
            try {
                const res = await revokeSiteVisitJourneyLink(activity._id!, "Revoked from Mobile CRM");
                setJourneyUrl(null);
                Alert.alert("Revoked", res?.message || "Journey link revoked successfully.");
                fetchActivity();
            } catch (err: any) {
                Alert.alert("Revoke Failed", err?.response?.data?.message || "Could not revoke journey link.");
            } finally {
                setJourneyLoading(false);
            }
        };
        if (Platform.OS === "web" && typeof window !== "undefined") {
            if (window.confirm("Revoke client access to this Site Visit Journey link?")) await doRevoke();
            return;
        }
        Alert.alert("Revoke Journey Link?", "Client will no longer be able to open the current itinerary link.", [
            { text: "Cancel", style: "cancel" },
            { text: "Revoke", style: "destructive", onPress: doRevoke },
        ]);
    };

    const openRescheduleModal = () => {
        if (!activity) return;
        const dStr = activity.dueDate ? new Date(activity.dueDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
        setReschedDate(dStr);
        setReschedTime(activity.dueTime || "11:00");
        setReschedReason("");
        setRescheduleModalVisible(true);
    };

    const handleConfirmReschedule = async () => {
        if (!activity?._id) return;
        if (!reschedDate.trim() || !reschedTime.trim() || !reschedReason.trim()) {
            Alert.alert("Required", "Please enter new date, time, and reschedule reason.");
            return;
        }
        setUpdating(true);
        try {
            const res = await rescheduleSiteVisit(activity._id, {
                newDate: reschedDate.trim(),
                newTime: reschedTime.trim(),
                reason: reschedReason.trim(),
            });
            setRescheduleModalVisible(false);
            Alert.alert("Rescheduled", res?.message || "Site visit rescheduled successfully.");
            fetchActivity();
        } catch (err: any) {
            Alert.alert("Reschedule Failed", err?.response?.data?.message || "Could not reschedule site visit.");
        } finally {
            setUpdating(false);
        }
    };

    const handleConfirmCancelVisit = async () => {
        if (!activity?._id) return;
        if (!cancelReason.trim()) {
            Alert.alert("Required", "Cancellation reason is mandatory.");
            return;
        }
        setUpdating(true);
        try {
            const res = await cancelSiteVisit(activity._id, { reason: cancelReason.trim() });
            setCancelModalVisible(false);
            setCancelReason("");
            Alert.alert("Cancelled", res?.message || "Site visit cancelled successfully.");
            fetchActivity();
        } catch (err: any) {
            Alert.alert("Cancel Failed", err?.response?.data?.message || "Could not cancel site visit.");
        } finally {
            setUpdating(false);
        }
    };

    const fetchActivity = async () => {
        try {
            setNotFoundError(null);
            const res = await getActivityById(id as string);
            const data = res?.data ?? res;
            if (data && data._id) {
                setActivity(data);
            } else {
                setNotFoundError("Activity record not found or may have been removed.");
            }
        } catch (e: any) {
            const msg = e?.response?.data?.error || e?.response?.data?.message || e?.message || "Activity not found or access denied.";
            setNotFoundError(msg);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchActivity();
    }, [id]);

    useFocusEffect(
        useCallback(() => {
            fetchActivity();
        }, [id])
    );

    const resolveActivityPhone = () => {
        if (!activity) return "";
        const related = (activity as any).relatedTo?.[0];
        const participant = (activity as any).participants?.[0];
        return (
            (activity as any).contactPhone ||
            participant?.mobile ||
            participant?.phone ||
            related?.mobile ||
            related?.phone ||
            (activity as any).mobile ||
            ""
        );
    };

    const handleCall = () => {
        const mobile = resolveActivityPhone();
        if (!mobile) return Alert.alert("Error", "No mobile number available");
        Linking.openURL(`tel:${mobile}`);
    };

    const handleWhatsApp = () => {
        const mobile = resolveActivityPhone();
        if (!mobile) return Alert.alert("Error", "No mobile number available");
        const cleanMobile = String(mobile).replace(/\D/g, "");
        const url = `whatsapp://send?phone=${cleanMobile.startsWith("+") ? cleanMobile : "+" + (cleanMobile.length === 10 ? "91" + cleanMobile : cleanMobile)}`;
        Linking.openURL(url).catch(() => Alert.alert("Error", "WhatsApp is not installed"));
    };

    const handleToggleStatus = async () => {
        if (!activity) return;
        if (activity.status !== "Completed" && activity._id) {
            router.push({ pathname: "/outcome", params: { id: activity._id } });
            return;
        }
        setUpdating(true);
        try {
            const newStatus = activity.status === "Completed" ? "Pending" : "Completed";
            await updateActivity(activity._id!, { status: newStatus });
            setActivity({ ...activity, status: newStatus });
        } catch (e) {
            Alert.alert("Error", "Failed to update status");
        } finally {
            setUpdating(false);
        }
    };

    const executeDelete = async () => {
        try {
            await deleteActivity(id as string);
            router.back();
        } catch (e) {
            Alert.alert("Error", "Failed to delete activity");
        }
    };

    const handleDelete = async () => {
        if (Platform.OS === "web" && typeof window !== "undefined") {
            if (window.confirm("Are you sure you want to delete this activity?")) {
                await executeDelete();
            }
            return;
        }
        Alert.alert("Delete", "Are you sure you want to delete this activity?", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: executeDelete,
            },
        ]);
    };

    const ft = useFormTheme();

    if (loading) {
        return <View style={[styles.center, { backgroundColor: ft.pageBg }]}><ActivityIndicator size="large" color={ft.accentBlue} /></View>;
    }

    if (!activity) {
        return (
            <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
                <FormHeroHeader
                    title="Activity Unavailable"
                    subtitle="Record not found or deleted"
                    badgeLabel="404"
                    badgeColor="#EF4444"
                    onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/activities")}
                />
                <View style={[styles.center, { padding: 24 }]}>
                    <Ionicons name="document-text-outline" size={44} color={ft.mutedText} />
                    <Text style={{ fontSize: 17, fontWeight: "800", color: ft.primaryText, marginTop: 12, textAlign: "center" }}>
                        Activity Not Found
                    </Text>
                    <Text style={{ fontSize: 13, color: ft.mutedText, marginTop: 6, textAlign: "center", lineHeight: 19 }}>
                        {notFoundError || "This timeline entry is not an editable activity or may have been deleted."}
                    </Text>
                    <TouchableOpacity
                        onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/activities")}
                        style={{ marginTop: 18, backgroundColor: ft.accentBlueSolid, paddingHorizontal: 20, paddingVertical: 11, borderRadius: 10 }}
                    >
                        <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>Go Back</Text>
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    const color = TYPE_COLORS[activity.type] || "#2563EB";

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title={activity.type || "Activity Details"}
                subtitle={`${activity.status} • ${activity.priority} Priority`}
                badgeLabel={String(activity.status || "LOG").toUpperCase()}
                badgeColor={color}
                onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/activities")}
                rightActionLabel="Edit"
                onRightAction={() => router.push({ pathname: "/add-activity", params: { id: activity._id } })}
            />

            <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
                <FormCard>
                    <FormSectionHeader title={activity.subject || "Activity"} icon="calendar-outline" color={color} />
                    <View style={styles.infoRow}>
                        <Ionicons name="calendar-outline" size={18} color={ft.mutedText} />
                        <Text style={[styles.infoText, { color: ft.primaryText }]}>{new Date(activity.dueDate).toLocaleDateString()}</Text>
                    </View>
                    <View style={styles.infoRow}>
                        <Ionicons name="time-outline" size={18} color={ft.mutedText} />
                        <Text style={[styles.infoText, { color: ft.primaryText }]}>{activity.dueTime}</Text>
                    </View>
                    {Boolean(activity.details?.meetingLocation) && (
                        <View style={styles.infoRow}>
                            <Ionicons name="location-outline" size={18} color={ft.mutedText} />
                            <Text style={[styles.infoText, { color: ft.primaryText }]}>{activity.details.meetingLocation}</Text>
                        </View>
                    )}
                </FormCard>

                {(() => {
                    const recUrl = extractActivityRecordingUrl(activity);
                    if (!recUrl) return null;
                    return (
                        <FormCard>
                            <FormSectionHeader title="Call Recording / Voice Memo" icon="musical-notes-outline" color="#2563EB" />
                            <CallRecordingPlayer
                                recordingUrl={recUrl}
                                label={activity.type === "Call" ? "Call Recording (Google Drive / CRM)" : "Voice Note"}
                                accentColor={ft.accentBlue}
                                isDark={ft.isDark}
                            />
                        </FormCard>
                    );
                })()}

                {(activity.details?.aiSummary || activity.details?.aiSentiment) ? (
                    <FormCard>
                        <FormSectionHeader
                            title="AI Call Intelligence"
                            icon="sparkles-outline"
                            color="#6366F1"
                            rightElement={
                                activity.details?.aiSentiment ? (
                                    <View style={{ backgroundColor: "rgba(99,102,241,0.14)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                                        <Text style={{ fontSize: 11, fontWeight: "800", color: "#6366F1" }}>
                                            {activity.details.aiSentiment}
                                            {typeof activity.details.aiIntentScore === "number" ? ` · ${activity.details.aiIntentScore}% Intent` : ""}
                                        </Text>
                                    </View>
                                ) : undefined
                            }
                        />
                        {activity.details?.aiSummary ? (
                            <Text style={[styles.descriptionText, { color: ft.primaryText, marginBottom: 8 }]}>
                                {activity.details.aiSummary}
                            </Text>
                        ) : null}
                        {Array.isArray(activity.details?.keyPhrases) && activity.details.keyPhrases.length > 0 ? (
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                                {activity.details.keyPhrases.slice(0, 6).map((phrase: string, idx: number) => (
                                    <View
                                        key={`kp-${idx}`}
                                        style={{
                                            paddingHorizontal: 8,
                                            paddingVertical: 4,
                                            borderRadius: 8,
                                            backgroundColor: ft.subBoxBg,
                                            borderWidth: 1,
                                            borderColor: ft.cardBorder,
                                        }}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: "600", color: ft.secondaryText }}>{phrase}</Text>
                                    </View>
                                ))}
                            </View>
                        ) : null}
                    </FormCard>
                ) : null}

                {activity.type === "Site Visit" && (() => {
                    const lifecycle = getSiteVisitLifecycleStatus(activity);
                    const visitedProps = Array.isArray(activity.details?.visitedProperties)
                        ? activity.details.visitedProperties
                        : (Array.isArray((activity as any).visitedProperties) ? (activity as any).visitedProperties : []);
                    const canModifySchedule = activity.status !== "Completed" && activity.status !== "Cancelled";

                    return (
                        <FormCard>
                            <FormSectionHeader
                                title="Client Journey Tracker"
                                icon="navigate-circle-outline"
                                color="#10B981"
                                rightElement={
                                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: lifecycle.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>
                                        <Ionicons name={lifecycle.icon} size={13} color={lifecycle.color} />
                                        <Text style={{ fontSize: 11, fontWeight: "800", color: lifecycle.color }}>{lifecycle.label}</Text>
                                    </View>
                                }
                            />

                            {activity.details?.lastRescheduledReason ? (
                                <Text style={{ fontSize: 12, color: "#D97706", fontWeight: "600", marginBottom: 8 }}>
                                    Rescheduled: {activity.details.lastRescheduledReason}
                                </Text>
                            ) : null}
                            {activity.details?.cancelReason ? (
                                <Text style={{ fontSize: 12, color: "#EF4444", fontWeight: "600", marginBottom: 8 }}>
                                    Cancelled: {activity.details.cancelReason}
                                </Text>
                            ) : null}

                            {visitedProps.length > 0 && (
                                <View style={{ gap: 8, marginBottom: 14 }}>
                                    {visitedProps.map((prop: any, idx: number) => {
                                        const st = String(prop.status || "READY").toUpperCase();
                                        const isSubmitted = st === "FEEDBACK_SUBMITTED" || Boolean(prop.clientRating);
                                        const isSkipped = st === "SKIPPED" || st === "REFUSED";
                                        const isNavigated = !isSkipped && st === "NAVIGATED";
                                        const isLocked = !isSkipped && st === "LOCKED";

                                        const badgeColor = isSubmitted ? "#10B981" : isSkipped ? "#64748B" : isNavigated ? "#0284C7" : isLocked ? "#64748B" : "#D97706";
                                        const badgeText = isSubmitted
                                            ? `⭐ ${prop.clientRating || 5}/5 Received`
                                            : isSkipped
                                                ? "⏭️ Skipped"
                                                : isNavigated
                                                    ? "🧭 Navigating"
                                                    : isLocked
                                                        ? "🔒 Locked"
                                                        : "🟢 Ready to Visit";

                                        const fmtTime = (val?: string | Date) => {
                                            if (!val) return "";
                                            const d = new Date(val);
                                            return isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                                        };

                                        return (
                                            <View
                                                key={`${prop.inventoryId || prop.property || prop.unitNo || "stop"}-${idx}`}
                                                style={{
                                                    padding: 10,
                                                    borderRadius: 10,
                                                    backgroundColor: ft.subBoxBg,
                                                    borderWidth: 1,
                                                    borderColor: ft.cardBorder,
                                                    gap: 6,
                                                }}
                                            >
                                                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 10, fontWeight: "800", color: ft.mutedText }}>STOP {idx + 1}</Text>
                                                        <Text style={{ fontSize: 13, fontWeight: "700", color: ft.primaryText }} numberOfLines={1}>
                                                            {prop.project || "Project"}{prop.block ? ` · ${prop.block}` : ""}{prop.property || prop.unitNo ? ` - Unit ${prop.property || prop.unitNo}` : ""}
                                                        </Text>
                                                        {prop.result || prop.clientInterest || prop.nextAction ? (
                                                            <Text style={{ fontSize: 11, color: ft.secondaryText, marginTop: 2 }}>
                                                                {[prop.result, prop.clientInterest, prop.nextAction && prop.nextAction !== "None" ? prop.nextAction : ""].filter(Boolean).join(" • ")}
                                                            </Text>
                                                        ) : null}
                                                    </View>
                                                    <View style={{ alignItems: "flex-end" }}>
                                                        <Text style={{ fontSize: 11, fontWeight: "800", color: badgeColor }}>{badgeText}</Text>
                                                        {prop.revisitRequested ? (
                                                            <Text style={{ fontSize: 10, fontWeight: "700", color: "#F59E0B", marginTop: 2 }}>Revisit Requested</Text>
                                                        ) : null}
                                                    </View>
                                                </View>

                                                {(prop.clientComments || (isSkipped && prop.skippedReason) || prop.arrivedAt || prop.navigatedAt || prop.feedbackAt || prop.skippedAt) ? (
                                                    <View style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: ft.cardBorder, gap: 3 }}>
                                                        {prop.clientComments ? (
                                                            <Text style={{ fontSize: 11, color: ft.accentBlue, fontWeight: "600" }}>
                                                                💬 "{prop.clientComments}"
                                                            </Text>
                                                        ) : null}
                                                        {isSkipped && prop.skippedReason ? (
                                                            <Text style={{ fontSize: 11, color: "#D97706", fontWeight: "600" }}>
                                                                Reason: {prop.skippedReason}
                                                            </Text>
                                                        ) : null}
                                                        {prop.arrivedAt ? (
                                                            <Text style={{ fontSize: 10, color: "#059669", fontWeight: "700" }}>
                                                                📍 GPS Arrived{typeof prop.arrivalDistanceMeters === "number" ? ` (${prop.arrivalDistanceMeters}m)` : ""} · {fmtTime(prop.arrivedAt)}
                                                            </Text>
                                                        ) : null}
                                                        {!prop.arrivedAt && prop.navigatedAt ? (
                                                            <Text style={{ fontSize: 10, color: ft.mutedText }}>
                                                                🧭 Navigated · {fmtTime(prop.navigatedAt)}
                                                            </Text>
                                                        ) : null}
                                                        {prop.feedbackAt ? (
                                                            <Text style={{ fontSize: 10, color: ft.mutedText }}>
                                                                🕒 Rated · {fmtTime(prop.feedbackAt)}
                                                            </Text>
                                                        ) : null}
                                                        {isSkipped && prop.skippedAt ? (
                                                            <Text style={{ fontSize: 10, color: ft.mutedText }}>
                                                                🕒 Skipped · {fmtTime(prop.skippedAt)}
                                                            </Text>
                                                        ) : null}
                                                    </View>
                                                ) : null}
                                            </View>
                                        );
                                    })}
                                </View>
                            )}

                            {journeyUrl ? (
                                <Text style={{ fontSize: 12, color: ft.accentBlue, fontWeight: "700", marginBottom: 10 }} selectable>
                                    {journeyUrl}
                                </Text>
                            ) : null}

                            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                                <TouchableOpacity
                                    onPress={() => handleShareJourneyLink(false)}
                                    disabled={journeyLoading || activity.status === "Cancelled"}
                                    style={{ flex: 1, minWidth: 110, backgroundColor: "#10B981", paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, opacity: activity.status === "Cancelled" ? 0.5 : 1 }}
                                >
                                    <Ionicons name="share-social-outline" size={15} color="#FFFFFF" />
                                    <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 12 }}>Share</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={handlePreviewJourney}
                                    disabled={journeyLoading || activity.status === "Cancelled"}
                                    style={{ flex: 1, minWidth: 100, backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 }}
                                >
                                    <Ionicons name="open-outline" size={15} color={ft.accentBlue} />
                                    <Text style={{ color: ft.accentBlue, fontWeight: "800", fontSize: 12 }}>Preview</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={handleResendJourney}
                                    disabled={journeyLoading || !canModifySchedule}
                                    style={{ flex: 1, minWidth: 110, backgroundColor: ft.accentSoft, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, opacity: !canModifySchedule ? 0.5 : 1 }}
                                >
                                    <Ionicons name="logo-whatsapp" size={15} color={ft.accentBlue} />
                                    <Text style={{ color: ft.accentBlue, fontWeight: "800", fontSize: 12 }}>Resend WA</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                                <TouchableOpacity
                                    onPress={() => handleShareJourneyLink(true)}
                                    disabled={journeyLoading || activity.status === "Cancelled"}
                                    style={{ backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4 }}
                                >
                                    <Ionicons name="refresh-outline" size={14} color={ft.secondaryText} />
                                    <Text style={{ color: ft.secondaryText, fontWeight: "700", fontSize: 11 }}>Rotate Link</Text>
                                </TouchableOpacity>
                                {!activity.details?.journeyRevoked && activity.status !== "Cancelled" && (
                                    <TouchableOpacity
                                        onPress={handleRevokeJourney}
                                        disabled={journeyLoading}
                                        style={{ backgroundColor: "rgba(239,68,68,0.1)", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)", paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4 }}
                                    >
                                        <Ionicons name="shield-outline" size={14} color="#EF4444" />
                                        <Text style={{ color: "#EF4444", fontWeight: "700", fontSize: 11 }}>Revoke Link</Text>
                                    </TouchableOpacity>
                                )}
                                {canModifySchedule && (
                                    <>
                                        <TouchableOpacity
                                            onPress={openRescheduleModal}
                                            disabled={updating}
                                            style={{ backgroundColor: "rgba(245,158,11,0.12)", borderWidth: 1, borderColor: "rgba(245,158,11,0.3)", paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4 }}
                                        >
                                            <Ionicons name="calendar-outline" size={14} color="#D97706" />
                                            <Text style={{ color: "#D97706", fontWeight: "800", fontSize: 11 }}>Reschedule</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => { setCancelReason(""); setCancelModalVisible(true); }}
                                            disabled={updating}
                                            style={{ backgroundColor: "rgba(239,68,68,0.1)", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)", paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4 }}
                                        >
                                            <Ionicons name="ban-outline" size={14} color="#DC2626" />
                                            <Text style={{ color: "#DC2626", fontWeight: "800", fontSize: 11 }}>Cancel Visit</Text>
                                        </TouchableOpacity>
                                    </>
                                )}
                            </View>
                        </FormCard>
                    );
                })()}

                {Boolean(activity.description && String(activity.description).trim()) && (
                    <FormCard>
                        <FormSectionHeader title="Notes" icon="create-outline" color="#F59E0B" />
                        <Text style={[styles.descriptionText, { color: ft.secondaryText }]}>{activity.description}</Text>
                    </FormCard>
                )}

                <FormCard>
                    <FormSectionHeader title="Related To" icon="link-outline" color="#7C3AED" />
                    <View style={[styles.relateCard, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                        <View style={[styles.relateIcon, { backgroundColor: ft.accentSoft }]}>
                            <Ionicons name={activity.entityType === "Lead" ? "person-add" : "person"} size={22} color={ft.accentBlue} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.relateName, { color: ft.primaryText }]}>
                                {(activity as any).relatedTo?.[0]?.name || activity.entityType + " Detail"}
                            </Text>
                            {(activity as any).relatedTo?.[0]?.mobile ? (
                                <Text style={[styles.relateSub, { color: ft.mutedText }]}>{(activity as any).relatedTo[0].mobile}</Text>
                            ) : (
                                <Text style={[styles.relateSub, { color: ft.mutedText }]}>Tap to view related hub</Text>
                            )}
                        </View>

                        {Boolean(resolveActivityPhone()) && (
                            <View style={styles.relateActions}>
                                <TouchableOpacity style={[styles.miniActionBtn, { backgroundColor: ft.accentSoft }]} onPress={handleCall}>
                                    <Ionicons name="call" size={18} color={ft.accentBlue} />
                                </TouchableOpacity>
                                <TouchableOpacity style={[styles.miniActionBtn, { backgroundColor: '#DCFCE7' }]} onPress={handleWhatsApp}>
                                    <Ionicons name="logo-whatsapp" size={18} color="#166534" />
                                </TouchableOpacity>
                            </View>
                        )}

                        <TouchableOpacity
                            onPress={() => {
                                const rawType = String(activity.entityType || "").toLowerCase();
                                const routeMap: Record<string, string> = {
                                    lead: "/lead-detail",
                                    deal: "/deal-detail",
                                    contact: "/contact-detail",
                                    inventory: "/inventory-detail",
                                    project: "/project-detail",
                                    company: "/company-detail",
                                    developer: "/company-detail",
                                };
                                const route = routeMap[rawType];
                                if (!route || !activity.entityId) {
                                    Alert.alert("Unavailable", "No linked detail view for this activity.");
                                    return;
                                }
                                router.push({ pathname: route as any, params: { id: activity.entityId } });
                            }}
                            style={{ marginLeft: 10 }}
                        >
                            <Ionicons name="chevron-forward" size={20} color={ft.mutedText} />
                        </TouchableOpacity>
                    </View>
                </FormCard>
            </ScrollView>

            <FormStickyFooter
                primaryLabel={activity.status === 'Completed' ? "Mark as Pending" : "Complete Activity"}
                onPrimaryPress={handleToggleStatus}
                primaryLoading={updating}
                primaryDisabled={updating}
                primaryIcon={activity.status === 'Completed' ? "refresh" : "checkmark-circle"}
                secondaryLabel="Delete"
                onSecondaryPress={handleDelete}
            />

            {/* Reschedule Site Visit Modal */}
            <Modal visible={rescheduleModalVisible} transparent animationType="fade" onRequestClose={() => setRescheduleModalVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setRescheduleModalVisible(false)}>
                    <Pressable style={[styles.modalCard, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]} onPress={() => {}}>
                        <Text style={[styles.modalTitle, { color: ft.primaryText }]}>Reschedule Site Visit</Text>
                        <Text style={{ fontSize: 12, color: ft.mutedText, marginBottom: 12 }}>
                            Updates schedule, resets H-24/H-2 reminders, and records audit history.
                        </Text>
                        <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalLabel, { color: ft.secondaryText }]}>Date (YYYY-MM-DD)</Text>
                                {Platform.OS === "web" ? (
                                    <TextInput
                                        style={[styles.modalInput, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                        value={reschedDate}
                                        onChangeText={setReschedDate}
                                        placeholder="2026-12-28"
                                        placeholderTextColor={ft.mutedText}
                                    />
                                ) : (
                                    <TouchableOpacity
                                        style={[styles.modalInput, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, justifyContent: "center" }]}
                                        onPress={() => setShowReschedDatePicker(true)}
                                    >
                                        <Text style={{ color: ft.primaryText, fontWeight: "700" }}>{reschedDate}</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.modalLabel, { color: ft.secondaryText }]}>Time (HH:mm)</Text>
                                {Platform.OS === "web" ? (
                                    <TextInput
                                        style={[styles.modalInput, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                        value={reschedTime}
                                        onChangeText={setReschedTime}
                                        placeholder="11:00"
                                        placeholderTextColor={ft.mutedText}
                                    />
                                ) : (
                                    <TouchableOpacity
                                        style={[styles.modalInput, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, justifyContent: "center" }]}
                                        onPress={() => setShowReschedTimePicker(true)}
                                    >
                                        <Text style={{ color: ft.primaryText, fontWeight: "700" }}>{reschedTime}</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        </View>
                        {showReschedDatePicker && (
                            <DateTimePicker
                                value={new Date(reschedDate || Date.now())}
                                mode="date"
                                display="default"
                                onChange={(e, d) => {
                                    setShowReschedDatePicker(false);
                                    if (e.type === "set" && d) setReschedDate(d.toISOString().split("T")[0]);
                                }}
                            />
                        )}
                        {showReschedTimePicker && (
                            <DateTimePicker
                                value={new Date()}
                                mode="time"
                                display="default"
                                onChange={(e, d) => {
                                    setShowReschedTimePicker(false);
                                    if (e.type === "set" && d) setReschedTime(d.toTimeString().slice(0, 5));
                                }}
                            />
                        )}
                        <Text style={[styles.modalLabel, { color: ft.secondaryText }]}>Reason (Required)</Text>
                        <TextInput
                            style={[styles.modalInput, { height: 76, textAlignVertical: "top", backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, marginBottom: 14 }]}
                            multiline
                            value={reschedReason}
                            onChangeText={setReschedReason}
                            placeholder="e.g. Client requested tomorrow afternoon slot"
                            placeholderTextColor={ft.mutedText}
                        />
                        <View style={{ flexDirection: "row", gap: 10 }}>
                            <TouchableOpacity
                                onPress={() => setRescheduleModalVisible(false)}
                                style={[styles.modalBtn, { backgroundColor: ft.subBoxBg }]}
                            >
                                <Text style={{ color: ft.secondaryText, fontWeight: "700" }}>Close</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleConfirmReschedule}
                                disabled={updating}
                                style={[styles.modalBtn, { backgroundColor: "#D97706" }]}
                            >
                                {updating ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={{ color: "#FFFFFF", fontWeight: "800" }}>Confirm Reschedule</Text>}
                            </TouchableOpacity>
                        </View>
                    </Pressable>
                </Pressable>
            </Modal>

            {/* Cancel Site Visit Modal */}
            <Modal visible={cancelModalVisible} transparent animationType="fade" onRequestClose={() => setCancelModalVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setCancelModalVisible(false)}>
                    <Pressable style={[styles.modalCard, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]} onPress={() => {}}>
                        <Text style={[styles.modalTitle, { color: "#DC2626" }]}>Cancel Site Visit</Text>
                        <Text style={{ fontSize: 12, color: ft.mutedText, marginBottom: 12 }}>
                            Cancels this site visit and automatically revokes the client journey link.
                        </Text>
                        <Text style={[styles.modalLabel, { color: ft.secondaryText }]}>Cancellation Reason (Required)</Text>
                        <TextInput
                            style={[styles.modalInput, { height: 80, textAlignVertical: "top", backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, marginBottom: 14 }]}
                            multiline
                            value={cancelReason}
                            onChangeText={setCancelReason}
                            placeholder="e.g. Client postponed purchase decision"
                            placeholderTextColor={ft.mutedText}
                        />
                        <View style={{ flexDirection: "row", gap: 10 }}>
                            <TouchableOpacity
                                onPress={() => setCancelModalVisible(false)}
                                style={[styles.modalBtn, { backgroundColor: ft.subBoxBg }]}
                            >
                                <Text style={{ color: ft.secondaryText, fontWeight: "700" }}>Keep Visit</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleConfirmCancelVisit}
                                disabled={updating}
                                style={[styles.modalBtn, { backgroundColor: "#DC2626" }]}
                            >
                                {updating ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={{ color: "#FFFFFF", fontWeight: "800" }}>Cancel Site Visit</Text>}
                            </TouchableOpacity>
                        </View>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#fff" },
    header: { paddingHorizontal: 20, paddingTop: 60, paddingBottom: 30, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
    headerTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 },
    headerActions: { flexDirection: "row", alignItems: "center" },
    headerContent: {},
    typeLabel: { fontSize: 13, fontWeight: "700", color: "rgba(255,255,255,0.8)", textTransform: "uppercase", letterSpacing: 1 },
    subject: { fontSize: 28, fontWeight: "800", color: "#fff", marginTop: 4 },
    statusRow: { flexDirection: "row", alignItems: "center", marginTop: 12 },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, marginRight: 10 },
    statusPending: { backgroundColor: "rgba(255,255,255,0.2)" },
    statusCompleted: { backgroundColor: "#ECFDF5" },
    statusText: { fontSize: 12, fontWeight: "700", color: "#fff" },
    priorityText: { fontSize: 14, color: "rgba(255,255,255,0.9)", fontWeight: "600" },
    content: { flex: 1, padding: 20 },
    section: { marginBottom: 32 },
    sectionTitle: { fontSize: 16, fontWeight: "800", color: "#1E293B", marginBottom: 16 },
    infoRow: { flexDirection: "row", alignItems: "center", marginBottom: 16, gap: 12 },
    infoText: { fontSize: 15, color: "#475569", fontWeight: "500" },
    descriptionText: { fontSize: 15, color: "#475569", lineHeight: 22 },
    relateCard: { flexDirection: "row", alignItems: "center", backgroundColor: "#F8FAFC", padding: 16, borderRadius: 16, borderWidth: 1, borderColor: "#E2E8F0" },
    relateIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: "#EEF2FF", justifyContent: "center", alignItems: "center", marginRight: 16 },
    relateName: { fontSize: 16, fontWeight: "700", color: "#1E293B" },
    relateSub: { fontSize: 13, color: "#64748B", marginTop: 2 },
    footer: { padding: 20, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
    mainBtn: { height: 56, borderRadius: 16, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 10 },
    btnCompleted: { backgroundColor: "#10B981" },
    btnPending: { backgroundColor: "#F59E0B" },
    btnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
    relateActions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    miniActionBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: "#EEF2FF", justifyContent: "center", alignItems: "center" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "center", padding: 20 },
    modalCard: { borderRadius: 16, padding: 18, borderWidth: 1 },
    modalTitle: { fontSize: 17, fontWeight: "800", marginBottom: 4 },
    modalLabel: { fontSize: 12, fontWeight: "700", marginBottom: 6 },
    modalInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
    modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
