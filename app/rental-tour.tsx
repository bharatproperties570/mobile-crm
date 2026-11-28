import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, Alert, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { usePermissions } from "@/hooks/usePermissions";
import { captureCurrentGps } from "@/utils/fieldMedia";
import {
    getMobileFieldSummary,
    updateVisitStopProgress,
    applyVisitSelection,
    revealRentalContact,
} from "@/services/rentalField.service";

export default function RentalTourScreen() {
    const router = useRouter();
    const { batchId: pBatchId } = useLocalSearchParams<{ batchId?: string }>();
    const { canRentalField } = usePermissions();

    const [batch, setBatch] = useState<any>(null);
    const [revealedPhones, setRevealedPhones] = useState<Record<string, string>>({});
    const [proposedRent, setProposedRent] = useState("");
    const [busyId, setBusyId] = useState("");

    const loadBatch = async () => {
        try {
            const summary = await getMobileFieldSummary();
            const list = summary?.todayVisitBatches || [];
            setBatch(list.find((b: any) => String(b._id) === String(pBatchId)) || list[0] || null);
        } catch {}
    };

    useEffect(() => { loadBatch(); }, [pBatchId]);

    if (!canRentalField("visitTours")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.centerBox}>
                    <Text style={styles.title}>Access Restricted</Text>
                    <Text style={styles.sub}>Your role does not permit Rental Visit Tours.</Text>
                    <TouchableOpacity style={styles.btn} onPress={() => router.back()}><Text style={styles.btnTxt}>Go Back</Text></TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const handleNavigateStop = (prop: any) => {
        const coords = prop?.geoPoint?.coordinates;
        if (Array.isArray(coords) && coords.length === 2) {
            Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${coords[1]},${coords[0]}`);
        } else {
            const q = encodeURIComponent(`${prop?.projectName || ""} ${prop?.city || ""}`.trim());
            Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`);
        }
    };

    const handleReveal = async (contactId: string) => {
        if (!canRentalField("contactReveal")) {
            Alert.alert("Permission Denied", "User Management has not granted Audited Contact Reveal to your role.");
            return;
        }
        setBusyId(`rev_${contactId}`);
        try {
            const data = await revealRentalContact(contactId, "Mobile Field Visit Coordination");
            if (data?.phone) {
                setRevealedPhones((p) => ({ ...p, [contactId]: data.phone }));
                Alert.alert("Revealed (Audit Logged)", `Phone: ${data.phone}`);
            }
        } catch (err: any) {
            Alert.alert("Reveal Denied", err?.response?.data?.message || err?.message || "Cannot reveal");
        } finally {
            setBusyId("");
        }
    };

    const handleCheckInAndRate = async (stop: any) => {
        setBusyId(stop._id);
        try {
            const gps = await captureCurrentGps();
            const res = await updateVisitStopProgress(
                batch._id,
                stop._id,
                `Visit Check-In · ${stop.propertyId?.projectName || "Property"}`,
                {
                    status: "Visited",
                    gpsCheckIn: gps || undefined,
                    tenantFeedback: { rating: 5, interested: true, interestLevel: "Hot", remarks: "Checked in on RM mobile tour" },
                }
            );
            Alert.alert(res.queued ? "Queued Offline" : "Check-In Saved", "Stop marked Visited with feedback.");
            await loadBatch();
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err?.message || "Failed");
        } finally {
            setBusyId("");
        }
    };

    const handleApply = async (stop: any) => {
        const propertyId = stop.propertyId?._id || stop.propertyId;
        if (!propertyId) return;
        setBusyId(`apply_${stop._id}`);
        try {
            await applyVisitSelection(batch._id, {
                selectedPropertyId: propertyId,
                proposedRent: Number(proposedRent || stop.propertyId?.rentPrice?.value || 30000),
                remarks: "Applied by RM on Site Visit Tour",
            });
            Alert.alert("Application Submitted", "Sent for Owner approval.");
            await loadBatch();
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err?.message || "Application failed");
        } finally {
            setBusyId("");
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color="#F8FAFC" /></TouchableOpacity>
                <Text style={styles.topTitle}>RM Visit Tour {batch?.batchNumber || ""}</Text>
                <View style={{ width: 22 }} />
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                {!batch ? (
                    <Text style={styles.sub}>No active visit batch scheduled right now.</Text>
                ) : (
                    <>
                        <View style={styles.card}>
                            <Text style={styles.title}>Lead: {batch.tenantLeadId?.firstName} {batch.tenantLeadId?.lastName}</Text>
                            <Text style={styles.sub}>
                                Masked Phone: {revealedPhones[batch.tenantLeadId?._id] || batch.tenantLeadId?.mobile || "XXXXXX"}
                            </Text>
                            <TextInput
                                style={styles.input}
                                placeholder="Proposed Rent ₹ (optional)"
                                placeholderTextColor="#64748B"
                                keyboardType="numeric"
                                value={proposedRent}
                                onChangeText={setProposedRent}
                            />
                        </View>
                        {(batch.visits || []).map((stop: any, idx: number) => {
                            const ownerId = stop.ownerContactId?._id || stop.ownerContactId;
                            const revPhone = ownerId ? revealedPhones[ownerId] : "";
                            return (
                                <View key={stop._id || idx} style={styles.card}>
                                    <Text style={styles.title}>Stop {stop.sequence || idx + 1}: {stop.propertyId?.projectName || "Property"} {stop.propertyId?.unitNo || ""}</Text>
                                    <Text style={styles.sub}>Status: {stop.status} · Key Hand: {stop.ownerConfirmed ? "Owner Confirmed" : "Pending"}</Text>
                                    <View style={styles.btnRow}>
                                        <TouchableOpacity style={[styles.smallBtn, { backgroundColor: "#0284C7" }]} onPress={() => handleNavigateStop(stop.propertyId)}>
                                            <Text style={styles.btnTxt}>Navigate</Text>
                                        </TouchableOpacity>
                                        {ownerId && canRentalField("contactReveal") && (
                                            <TouchableOpacity style={[styles.smallBtn, { backgroundColor: "#334155" }]} onPress={() => revPhone ? Linking.openURL(`tel:${revPhone}`) : handleReveal(ownerId)}>
                                                <Text style={styles.btnTxt}>{revPhone ? `Call ${revPhone}` : "Reveal Owner"}</Text>
                                            </TouchableOpacity>
                                        )}
                                        <TouchableOpacity disabled={busyId === stop._id} style={[styles.smallBtn, { backgroundColor: "#16A34A" }]} onPress={() => handleCheckInAndRate(stop)}>
                                            <Text style={styles.btnTxt}>GPS Check-In & Rate</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity disabled={busyId === `apply_${stop._id}`} style={[styles.smallBtn, { backgroundColor: "#7C3AED" }]} onPress={() => handleApply(stop)}>
                                            <Text style={styles.btnTxt}>Select & Apply</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            );
                        })}
                    </>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#0F172A" },
    topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderBottomColor: "#1E293B" },
    topTitle: { color: "#F8FAFC", fontSize: 16, fontWeight: "800" },
    scroll: { padding: 16, paddingBottom: 40 },
    card: { backgroundColor: "#1E293B", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#334155" },
    title: { color: "#F8FAFC", fontSize: 15, fontWeight: "800" },
    sub: { color: "#94A3B8", fontSize: 12, marginTop: 4, marginBottom: 10 },
    input: { backgroundColor: "#0F172A", color: "#F8FAFC", borderRadius: 10, padding: 10, borderWidth: 1, borderColor: "#334155" },
    btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    btn: { backgroundColor: "#1D4ED8", padding: 12, borderRadius: 10 },
    btnTxt: { color: "#fff", fontSize: 12, fontWeight: "800" },
    centerBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
});
