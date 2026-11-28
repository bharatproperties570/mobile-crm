import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import SignaturePad from "@/components/SignaturePad";
import { usePermissions } from "@/hooks/usePermissions";
import {
    getMobileFieldSummary,
    submitOwnerMandateConsent,
    confirmDealHeartbeat,
    dispatchPortalInvite,
} from "@/services/rentalField.service";

export default function RentalMandateConsentScreen() {
    const router = useRouter();
    const { mandateId: pMandateId, dealId: pDealId } = useLocalSearchParams<{ mandateId?: string; dealId?: string }>();
    const { canRentalField } = usePermissions();

    const [mandates, setMandates] = useState<any[]>([]);
    const [selected, setSelected] = useState<any>(null);
    const [sigRef, setSigRef] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        (async () => {
            try {
                const summary = await getMobileFieldSummary();
                const list = summary?.mandatesForConsentAndHeartbeat || [];
                setMandates(list);
                const match = list.find((m: any) => String(m._id) === String(pMandateId)) || list[0];
                setSelected(match || null);
            } catch {}
        })();
    }, [pMandateId]);

    if (!canRentalField("mandatesConsent")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.centerBox}>
                    <Text style={styles.title}>Access Restricted</Text>
                    <Text style={styles.sub}>Your role does not permit Mandate Consent & Heartbeat actions.</Text>
                    <TouchableOpacity style={styles.btn} onPress={() => router.back()}><Text style={styles.btnTxt}>Go Back</Text></TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const activeMandateId = selected?._id || pMandateId;
    const activeDealId = selected?.dealId?._id || selected?.dealId || pDealId;
    const ownerContactId = selected?.ownerContactId?._id || selected?.ownerContactId;

    const handleSpotConsent = async () => {
        if (!activeMandateId) return Alert.alert("No Mandate", "Select a rental mandate first.");
        if (!sigRef) return Alert.alert("Signature Required", "Owner must sign the pad before submitting spot consent.");
        setBusy(true);
        try {
            const res = await submitOwnerMandateConsent(
                activeMandateId,
                `Mandate Spot Consent · ${selected?.propertyId?.projectName || "Property"}`,
                { consentMethod: "Digital", signatureRef: sigRef, remarks: "Signed on spot via Executive Mobile App" }
            );
            Alert.alert(res.queued ? "Saved Offline" : "Consent Recorded", "15-Day Exclusive Rental Mandate consent synced.");
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err?.message || "Failed");
        } finally {
            setBusy(false);
        }
    };

    const handleHeartbeat = async () => {
        if (!activeDealId) return Alert.alert("No Deal Linked", "No Rent Deal linked to this mandate yet.");
        setBusy(true);
        try {
            const res = await confirmDealHeartbeat(activeDealId, `Heartbeat · ${selected?.propertyId?.projectName || "Deal"}`);
            Alert.alert(res.queued ? "Saved Offline" : "Heartbeat Confirmed", "Listing verified available for next 72 hours.");
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err?.message || "Failed");
        } finally {
            setBusy(false);
        }
    };

    const handleSendRemotePortalLink = async () => {
        if (!ownerContactId) return Alert.alert("Missing Owner", "Owner contact missing.");
        setBusy(true);
        try {
            const data = await dispatchPortalInvite({
                contactId: ownerContactId,
                portalRole: "owner",
                actionType: "consent",
                mandateId: activeMandateId,
                dealId: activeDealId,
            });
            Alert.alert("Portal Invite Sent", `Dispatched via ${data.channelMode}.`);
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err?.message || "Could not send link");
        } finally {
            setBusy(false);
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color="#F8FAFC" /></TouchableOpacity>
                <Text style={styles.topTitle}>Owner Spot Consent & 72h Ping</Text>
                <View style={{ width: 22 }} />
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                {mandates.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                        {mandates.map((m: any) => {
                            const active = String(selected?._id) === String(m._id);
                            return (
                                <TouchableOpacity key={m._id} onPress={() => setSelected(m)} style={[styles.chip, active && styles.chipActive]}>
                                    <Text style={styles.chipTxt}>{m.propertyId?.projectName || "Unit"} {m.propertyId?.unitNo || ""}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                )}

                <View style={styles.card}>
                    <Text style={styles.title}>{selected?.propertyId?.projectName || "Mandate Agreement"} {selected?.propertyId?.unitNo || ""}</Text>
                    <Text style={styles.sub}>
                        Type: {selected?.mandateType || "Exclusive"} · Status: {selected?.status || "Draft"} · Expected Rent: ₹{Number(selected?.expectedRent || 0).toLocaleString("en-IN")}/mo
                    </Text>
                    <SignaturePad label="Owner On-Spot Digital Signature" onSigned={setSigRef} />
                    <TouchableOpacity disabled={busy} style={[styles.btn, { backgroundColor: "#7C3AED" }]} onPress={handleSpotConsent}>
                        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnTxt}>Submit Owner E-Consent</Text>}
                    </TouchableOpacity>
                </View>

                <View style={styles.card}>
                    <Text style={styles.secTitle}>Remote & Heartbeat Actions</Text>
                    <TouchableOpacity disabled={busy} style={[styles.btn, { backgroundColor: "#0284C7", marginBottom: 8 }]} onPress={handleHeartbeat}>
                        <Text style={styles.btnTxt}>Confirm Property Available (72h Heartbeat)</Text>
                    </TouchableOpacity>
                    <TouchableOpacity disabled={busy} style={[styles.btn, { backgroundColor: "#0F766E" }]} onPress={handleSendRemotePortalLink}>
                        <Text style={styles.btnTxt}>Send Owner Website Portal Link</Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#0F172A" },
    topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderBottomColor: "#1E293B" },
    topTitle: { color: "#F8FAFC", fontSize: 16, fontWeight: "800" },
    scroll: { padding: 16, paddingBottom: 40 },
    chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: "#1E293B", marginRight: 8, borderWidth: 1, borderColor: "#334155" },
    chipActive: { backgroundColor: "#1D4ED8", borderColor: "#60A5FA" },
    chipTxt: { color: "#F8FAFC", fontSize: 12, fontWeight: "700" },
    card: { backgroundColor: "#1E293B", borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "#334155" },
    title: { color: "#F8FAFC", fontSize: 16, fontWeight: "800" },
    sub: { color: "#94A3B8", fontSize: 12, marginTop: 4, marginBottom: 10 },
    secTitle: { color: "#93C5FD", fontSize: 12, fontWeight: "800", textTransform: "uppercase", marginBottom: 10 },
    btn: { backgroundColor: "#1D4ED8", padding: 13, borderRadius: 12, alignItems: "center" },
    btnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
    centerBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
});
