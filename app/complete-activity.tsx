import React, { useState, useEffect } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    ScrollView, ActivityIndicator, Alert, Platform, SafeAreaView
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { completeActivity, getActivityById } from "@/services/activities.service";
import { safeApiCallSingle } from "@/services/api.helpers";
import { syncDealStage } from "@/services/stageEngine.service";
import { applyOptimisticSwrPatch } from "@/hooks/usePaginatedSearch";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

const CALL_OUTCOMES = ["Connected", "No Answer", "Busy", "Wrong Number", "Left Voicemail"];
const MEETING_OUTCOMES = ["Conducted", "Rescheduled", "Cancelled", "No Show"];
const SITE_VISIT_OUTCOMES = ["Conducted", "Rescheduled", "Postponed", "Cancelled", "Did Not Visit"];
const MAIL_STATUSES = ["Sent", "Delivered", "Read", "Replied", "Bounced", "Undelivered", "Clicked", "Opened", "Ignored"];

export default function CompleteActivityScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<{
        id: string;
        actType: string;
        entityName?: string;
    }>();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [formData, setFormData] = useState<any>({
        status: "Completed",
        completionDate: new Date().toISOString().split("T")[0],
        completionTime: new Date().toTimeString().slice(0, 5),
        direction: "Outgoing",
        callOutcome: "",
        completionResult: "",
        clientFeedback: "",
        meetingOutcomeStatus: "",
        visitedProperties: [] as any[]
    });

    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [pickerDate, setPickerDate] = useState(new Date());

    useEffect(() => {
        loadActivity();
    }, []);

    const loadActivity = async () => {
        if (!params.id) return;
        setLoading(true);
        const res = await safeApiCallSingle<any>(() => getActivityById(params.id));
        if (!res.error && res.data) {
            setFormData((prev: any) => ({
                ...prev,
                ...res.data,
                status: "Completed", // Force status to completed for this screen
                details: res.data.details || {}
            }));
            if (res.data.details?.visitedProperties) {
                setFormData((prev: any) => ({
                    ...prev,
                    visitedProperties: res.data.details.visitedProperties.map((p: any) => ({ ...p, result: p.result || "", feedback: p.feedback || "" }))
                }));
            }
        }
        setLoading(false);
    };

    const handleSave = async () => {
        console.log("[CompleteActivity] handleSave pressed");
        setSaving(true);
        const primaryOutcome = formData.callOutcome || formData.meetingOutcomeStatus || formData.completionResult || "Completed";
        const completionPayload = {
            outcome: primaryOutcome,
            outcomeReason: formData.outcomeReason || "",
            completionNotes: formData.clientFeedback,
            stageFormData: {
                direction: formData.direction,
                completionDate: formData.completionDate,
                completionTime: formData.completionTime,
                meetingOutcomeStatus: formData.meetingOutcomeStatus || primaryOutcome,
                callOutcome: formData.callOutcome,
                visitedProperties: formData.visitedProperties,
                clientFeedback: formData.clientFeedback,
            }
        };

        const res = await safeApiCallSingle<any>(() => completeActivity(params.id, completionPayload));
        setSaving(false);

        if (!res.error) {
            const respBody = res.raw || res.data || {};
            if (respBody.requiresForm) {
                const missing = Array.isArray(respBody.missingFields) ? respBody.missingFields.join(", ") : "required stage fields";
                Alert.alert("Additional Info Required", `Activity completed, but stage transition requires: ${missing}`);
                return;
            }
            if (respBody.sequenceGuardBlocked) {
                Alert.alert("Sequence Guard Notice", respBody.message || "Stage transition blocked by Sequence Guard.");
                return;
            }

            const { emitSyncEvent, SyncEvents } = require("@/utils/sync-events");
            applyOptimisticSwrPatch("@cache_activities_list_default_v1", params.id, {
                status: "Completed",
                outcome: primaryOutcome,
            });
            emitSyncEvent(SyncEvents.ACTIVITY_COMPLETED, { id: params.id, entityId: formData.entityId || formData.relatedTo?.[0]?.id });
            emitSyncEvent(SyncEvents.LEAD_UPDATED, { id: formData.entityId || formData.relatedTo?.[0]?.id });

            if (respBody?.stageChanged) {
                console.log(`[StageEngine] Backend triggered stage change: ${respBody.prevStage} -> ${respBody.newStage}`);
            }

            Alert.alert("Success", "Outcome logged successfully", [
                { text: "OK", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)/activities") }
            ]);
        } else {
            Alert.alert("Error", res.error || "Failed to log outcome");
        }
    };

    const getFormTitle = () => {
        switch (params.actType) {
            case "Call": return "Call Outcome";
            case "Meeting": return "Meeting Completion";
            case "Site Visit": return "Site Visit Completion";
            case "Email": return "Email Completion";
            case "Task": return "Task Completion";
            default: return "Complete Activity";
        }
    };

    const ft = useFormTheme();

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlueSolid} />
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title={getFormTitle()}
                subtitle={params.entityName || "Complete CRM Activity"}
                badgeLabel={String(params.actType || "ACTIVITY").toUpperCase()}
                onBack={() => {
                    console.log("[CompleteActivity] Close pressed");
                    if (router.canGoBack()) {
                        router.back();
                    } else {
                        router.replace("/(tabs)/activities");
                    }
                }}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
                <Text style={[styles.entitySub, { color: ft.secondaryText }]}>Logged for: {params.entityName || "Related Entity"}</Text>

                {/* Call Form */}
                {params.actType === "Call" && (
                    <Section title="Connectivity Outcome" color="#10B981">
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Direction</Text>
                        <View style={styles.toggleRow}>
                            {["Incoming", "Outgoing"].map(d => {
                                const active = formData.direction === d;
                                return (
                                    <TouchableOpacity
                                        key={d}
                                        style={[
                                            styles.toggleBtn,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentSoft, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setFormData((p: any) => ({ ...p, direction: d }))}
                                    >
                                        <Text style={[styles.toggleText, { color: ft.secondaryText }, active && { color: ft.accentBlue, fontWeight: "700" }]}>{d}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 16 }]}>Call Status</Text>
                        <View style={styles.chipGrid}>
                            {CALL_OUTCOMES.map(co => {
                                const active = formData.callOutcome === co;
                                return (
                                    <TouchableOpacity
                                        key={co}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setFormData((p: any) => ({ ...p, callOutcome: co }))}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.activeChipText]}>{co}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 16 }]}>Outcome Remarks</Text>
                        <TextInput
                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, height: 100, textAlignVertical: 'top' }]}
                            multiline
                            value={formData.clientFeedback}
                            onChangeText={t => setFormData((p: any) => ({ ...p, clientFeedback: t }))}
                            placeholder="Brief notes about the call..."
                            placeholderTextColor={ft.mutedText}
                        />
                    </Section>
                )}

                {/* Meeting Form */}
                {params.actType === "Meeting" && (
                    <Section title="Meeting Results" color="#A21CAF">
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Status</Text>
                        <View style={styles.chipGrid}>
                            {MEETING_OUTCOMES.map(mo => {
                                const active = formData.meetingOutcomeStatus === mo;
                                return (
                                    <TouchableOpacity
                                        key={mo}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setFormData((p: any) => ({ ...p, meetingOutcomeStatus: mo }))}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.activeChipText]}>{mo}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <View style={styles.row}>
                            <View style={{ flex: 1, marginRight: 8 }}>
                                <Text style={[styles.label, { color: ft.secondaryText }]}>Conducted Date</Text>
                                <TouchableOpacity style={[styles.datePicker, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]} onPress={() => setShowDatePicker(true)}>
                                    <Text style={[styles.dateText, { color: ft.primaryText }]}>{formData.completionDate}</Text>
                                    <Ionicons name="calendar-outline" size={18} color={ft.accentBlue} />
                                </TouchableOpacity>
                            </View>
                            <View style={{ flex: 1, marginLeft: 8 }}>
                                <Text style={[styles.label, { color: ft.secondaryText }]}>Conducted Time</Text>
                                <TouchableOpacity style={[styles.datePicker, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]} onPress={() => setShowTimePicker(true)}>
                                    <Text style={[styles.dateText, { color: ft.primaryText }]}>{formData.completionTime}</Text>
                                    <Ionicons name="time-outline" size={18} color={ft.accentBlue} />
                                </TouchableOpacity>
                            </View>
                        </View>

                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 16 }]}>Meeting Summary</Text>
                        <TextInput
                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, height: 100, textAlignVertical: 'top' }]}
                            multiline
                            value={formData.clientFeedback}
                            onChangeText={t => setFormData((p: any) => ({ ...p, clientFeedback: t }))}
                            placeholder="Summarize the client reaction..."
                            placeholderTextColor={ft.mutedText}
                        />
                    </Section>
                )}

                {/* Site Visit Form */}
                {params.actType === "Site Visit" && (
                    <Section title="Visit Log" color="#166534">
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Log Status</Text>
                        <View style={styles.chipGrid}>
                            {SITE_VISIT_OUTCOMES.map(so => {
                                const active = formData.meetingOutcomeStatus === so;
                                return (
                                    <TouchableOpacity
                                        key={so}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setFormData((p: any) => ({ ...p, meetingOutcomeStatus: so }))}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.activeChipText]}>{so}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {formData.meetingOutcomeStatus === "Conducted" && formData.visitedProperties?.map((prop: any, idx: number) => (
                            <View key={idx} style={[styles.propLogCard, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                                <Text style={[styles.propTitle, { color: ft.primaryText }]}>{prop.project} {prop.unitNo ? `- ${prop.unitNo}` : ""}</Text>
                                <TextInput
                                    style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, height: 60, marginTop: 8 }]}
                                    multiline
                                    value={prop.feedback}
                                    onChangeText={t => {
                                        const n = [...formData.visitedProperties];
                                        n[idx].feedback = t;
                                        setFormData((p: any) => ({ ...p, visitedProperties: n }));
                                    }}
                                    placeholder="Property specific feedback..."
                                    placeholderTextColor={ft.mutedText}
                                />
                            </View>
                        ))}
                    </Section>
                )}

                {/* Email Form */}
                {params.actType === "Email" && (
                    <Section title="Email Delivery Status" color="#2563EB">
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Mail Outcome</Text>
                        <View style={styles.chipGrid}>
                            {MAIL_STATUSES.map(ms => {
                                const active = formData.completionResult === ms;
                                return (
                                    <TouchableOpacity
                                        key={ms}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid },
                                        ]}
                                        onPress={() => setFormData((p: any) => ({ ...p, completionResult: ms }))}
                                    >
                                        <Text style={[styles.chipText, { color: ft.secondaryText }, active && styles.activeChipText]}>{ms}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 16 }]}>Email Notes</Text>
                        <TextInput
                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, height: 100, textAlignVertical: 'top' }]}
                            multiline
                            value={formData.clientFeedback}
                            onChangeText={t => setFormData((p: any) => ({ ...p, clientFeedback: t }))}
                            placeholder="Response summary..."
                            placeholderTextColor={ft.mutedText}
                        />
                    </Section>
                )}

                {/* Task Form */}
                {params.actType === "Task" && (
                    <Section title="Execution Report" color="#5B21B6">
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Completion Date</Text>
                        <TouchableOpacity style={[styles.datePicker, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]} onPress={() => setShowDatePicker(true)}>
                            <Text style={[styles.dateText, { color: ft.primaryText }]}>{formData.completionDate}</Text>
                            <Ionicons name="calendar-outline" size={18} color={ft.accentBlue} />
                        </TouchableOpacity>

                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 16 }]}>Execution Remarks</Text>
                        <TextInput
                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, height: 120, textAlignVertical: 'top' }]}
                            multiline
                            value={formData.clientFeedback}
                            onChangeText={t => setFormData((p: any) => ({ ...p, clientFeedback: t }))}
                            placeholder="What exactly was completed?"
                            placeholderTextColor={ft.mutedText}
                        />
                    </Section>
                )}

                <View style={{ height: 40 }} />
            </ScrollView>

            <FormStickyFooter
                primaryLabel="Complete Activity"
                onPrimaryPress={handleSave}
                primaryLoading={saving}
            />

            {showDatePicker && (
                <DateTimePicker
                    value={pickerDate}
                    mode="date"
                    display="default"
                    onChange={(e, d) => {
                        setShowDatePicker(false);
                        if (d) setFormData((p: any) => ({ ...p, completionDate: d.toISOString().split("T")[0] }));
                    }}
                />
            )}

            {showTimePicker && (
                <DateTimePicker
                    value={pickerDate}
                    mode="time"
                    display="default"
                    onChange={(e, d) => {
                        setShowTimePicker(false);
                        if (d) setFormData((p: any) => ({ ...p, completionTime: d.toTimeString().slice(0, 5) }));
                    }}
                />
            )}
        </View>
    );
}

const Section = ({ title, children, color = "#2563EB" }: { title: string; children: React.ReactNode; color?: string }) => {
    const ft = useFormTheme();
    return (
        <FormCard>
            <FormSectionHeader title={title} icon="checkmark-done-outline" color={color} />
            {children}
        </FormCard>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#F8FAFC" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: {
        flexDirection: "row", justifyContent: "space-between", alignItems: "center",
        paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16,
        backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#F1F5F9"
    },
    headerTitle: { fontSize: 18, fontWeight: "900", color: "#1E293B" },
    saveBtn: { color: "#2563EB", fontWeight: "800", fontSize: 16 },
    iconBtn: { padding: 4 },
    content: { flex: 1, padding: 16 },
    entitySub: { fontSize: 13, color: "#64748B", fontWeight: "700", marginBottom: 14, textAlign: 'center' },
    section: { marginBottom: 18 },
    sectionLabel: { fontSize: 11, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1.1, marginBottom: 8, paddingLeft: 4 },
    sectionCard: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#E2E8F0" },
    label: { fontSize: 12, fontWeight: "700", color: "#475569", marginBottom: 8 },
    input: {
        backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#E2E8F0",
        borderRadius: 12, padding: 13, fontSize: 14, color: "#0F172A"
    },
    toggleRow: { flexDirection: "row", gap: 10 },
    toggleBtn: {
        flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0",
        backgroundColor: "#fff", alignItems: "center", justifyContent: "center"
    },
    activeToggle: { backgroundColor: "#EFF6FF", borderColor: "#2563EB" },
    toggleText: { fontSize: 14, fontWeight: "600", color: "#64748B" },
    activeToggleText: { color: "#2563EB", fontWeight: "700" },
    chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
        paddingHorizontal: 13, paddingVertical: 8, borderRadius: 12,
        borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#F8FAFC"
    },
    activeChip: { backgroundColor: "#0B1E3D", borderColor: "#0B1E3D" },
    chipText: { fontSize: 13, fontWeight: "600", color: "#64748B" },
    activeChipText: { color: "#fff" },
    row: { flexDirection: "row", marginTop: 16 },
    datePicker: {
        flexDirection: "row", justifyContent: "space-between", alignItems: "center",
        backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#E2E8F0",
        borderRadius: 12, padding: 12
    },
    dateText: { fontSize: 14, fontWeight: "600", color: "#1E293B" },
    propLogCard: {
        marginTop: 12, padding: 12, borderRadius: 12,
        backgroundColor: "#F0FDF4", borderWidth: 1, borderColor: "#DCFCE7"
    },
    propTitle: { fontSize: 13, fontWeight: "700", color: "#166534" }
});
