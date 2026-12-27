import React, { useState, useEffect, useCallback } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    ActivityIndicator, Alert, Linking, Platform
} from "react-native";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
    getActivityById,
    updateActivity,
    deleteActivity,
    getSiteVisitJourneyLink,
    resendSiteVisitJourney,
    Activity,
} from "@/services/activities.service";
import { shareContent } from "@/utils/share";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

const TYPE_COLORS: Record<string, string> = {
    "Call": "#3B82F6",
    "Meeting": "#8B5CF6",
    "Site Visit": "#10B981",
    "Task": "#F59E0B",
    "Email": "#64748B"
};

export default function ActivityDetailScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams();
    const [activity, setActivity] = useState<Activity | null>(null);
    const [loading, setLoading] = useState(true);
    const [updating, setUpdating] = useState(false);
    const [journeyLoading, setJourneyLoading] = useState(false);
    const [journeyUrl, setJourneyUrl] = useState<string | null>(null);

    const handleShareJourneyLink = async (rotate = false) => {
        if (!activity?._id) return;
        setJourneyLoading(true);
        try {
            const res = await getSiteVisitJourneyLink(activity._id, rotate);
            const data = res?.data || res;
            const link = data?.url || data?.journeyUrl || data?.link;
            if (link) {
                setJourneyUrl(link);
                await shareContent({
                    title: "Site Visit Journey",
                    message: `Live Site Visit Itinerary & Navigation:\n${link}`,
                    url: link,
                });
            } else {
                Alert.alert("Journey Link", res?.message || "Journey link generated.");
            }
        } catch (err: any) {
            Alert.alert("Journey Link Error", err?.response?.data?.message || "Could not generate Site Visit Journey link.");
        } finally {
            setJourneyLoading(false);
        }
    };

    const handleResendJourney = async () => {
        if (!activity?._id) return;
        setJourneyLoading(true);
        try {
            const res = await resendSiteVisitJourney(activity._id);
            Alert.alert("Sent", res?.message || "Site Visit journey link resent to client.");
        } catch (err: any) {
            Alert.alert("Resend Failed", err?.response?.data?.message || "Could not resend journey link.");
        } finally {
            setJourneyLoading(false);
        }
    };

    const fetchActivity = async () => {
        try {
            const res = await getActivityById(id as string);
            const data = res.data ?? res;
            if (data) {
                setActivity(data);
            } else {
                Alert.alert("Error", "Activity not found");
                router.back();
            }
        } catch (e) {
            console.error(e);
            Alert.alert("Error", "Failed to fetch activity");
            if (router.canGoBack()) {
                router.back();
            } else {
                router.replace("/(tabs)/activities");
            }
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

    if (!activity) return null;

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
                    {activity.details?.meetingLocation && (
                        <View style={styles.infoRow}>
                            <Ionicons name="location-outline" size={18} color={ft.mutedText} />
                            <Text style={[styles.infoText, { color: ft.primaryText }]}>{activity.details.meetingLocation}</Text>
                        </View>
                    )}
                </FormCard>

                {activity.type === "Site Visit" && (
                    <FormCard>
                        <FormSectionHeader title="Client Site Visit Journey" icon="navigate-circle-outline" color="#10B981" />
                        <Text style={[styles.descriptionText, { color: ft.secondaryText, marginBottom: 12 }]}>
                            Share a live property itinerary & feedback link with your client for this site visit.
                        </Text>
                        {journeyUrl ? (
                            <Text style={{ fontSize: 12, color: ft.accentBlue, fontWeight: "700", marginBottom: 10 }} selectable>
                                {journeyUrl}
                            </Text>
                        ) : null}
                        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                            <TouchableOpacity
                                onPress={() => handleShareJourneyLink(false)}
                                disabled={journeyLoading}
                                style={{ flex: 1, minWidth: 120, backgroundColor: "#10B981", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}
                            >
                                <Ionicons name="share-social-outline" size={16} color="#FFFFFF" />
                                <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 12 }}>Share Journey</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleResendJourney}
                                disabled={journeyLoading}
                                style={{ flex: 1, minWidth: 110, backgroundColor: ft.accentSoft, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}
                            >
                                <Ionicons name="logo-whatsapp" size={16} color={ft.accentBlue} />
                                <Text style={{ color: ft.accentBlue, fontWeight: "800", fontSize: 12 }}>Resend WA</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => handleShareJourneyLink(true)}
                                disabled={journeyLoading}
                                style={{ backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4 }}
                            >
                                <Ionicons name="refresh-outline" size={15} color={ft.secondaryText} />
                                <Text style={{ color: ft.secondaryText, fontWeight: "700", fontSize: 12 }}>Rotate</Text>
                            </TouchableOpacity>
                        </View>
                    </FormCard>
                )}

                {activity.description && (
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
    center: { flex: 1, justifyContent: "center", alignItems: "center" }
});
