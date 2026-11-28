import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import SignaturePad from "@/components/SignaturePad";
import { usePermissions } from "@/hooks/usePermissions";
import { captureAndCompressPhoto } from "@/utils/fieldMedia";
import { getMobileFieldSummary, submitMoveInHandover, submitMoveOutHandover } from "@/services/rentalField.service";

export default function RentalHandoverScreen() {
    const router = useRouter();
    const { tenancyId: pTenancyId } = useLocalSearchParams<{ tenancyId?: string }>();
    const { canRentalField } = usePermissions();

    const [tenancies, setTenancies] = useState<any[]>([]);
    const [selected, setSelected] = useState<any>(null);
    const [mode, setMode] = useState<"move_in" | "move_out">("move_in");
    const [elecKwh, setElecKwh] = useState("");
    const [waterKl, setWaterKl] = useState("");
    const [keysCount, setKeysCount] = useState("2");
    const [remarks, setRemarks] = useState("");
    const [photos, setPhotos] = useState<string[]>([]);
    const [ownerSig, setOwnerSig] = useState<string | null>(null);
    const [tenantSig, setTenantSig] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        (async () => {
            try {
                const summary = await getMobileFieldSummary();
                const list = summary?.pendingHandovers || [];
                setTenancies(list);
                setSelected(list.find((t: any) => String(t._id) === String(pTenancyId)) || list[0] || null);
            } catch {}
        })();
    }, [pTenancyId]);

    if (!canRentalField("handovers")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.centerBox}>
                    <Text style={styles.title}>Access Restricted</Text>
                    <Text style={styles.sub}>Your role does not permit Move-In / Move-Out Handovers.</Text>
                    <TouchableOpacity style={styles.btn} onPress={() => router.back()}><Text style={styles.btnTxt}>Go Back</Text></TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const handlePhoto = async () => {
        const pic = await captureAndCompressPhoto(true);
        if (pic?.dataUrl) setPhotos((p) => [...p, pic.dataUrl]);
    };

    const handleSubmit = async () => {
        if (!selected?._id) return Alert.alert("No Tenancy Selected", "Open a tenancy first.");
        if (!ownerSig && !tenantSig) {
            Alert.alert("Signature Required", "Capture Owner or Tenant handover signature first.");
            return;
        }
        setSaving(true);
        try {
            const label = `${selected.tenancyNumber || "Tenancy"} (${mode === "move_in" ? "Move-In" : "Move-Out"})`;
            const payload = {
                tenancyId: selected._id,
                meterReadings: {
                    electricityReadingKwh: Number(elecKwh || 0),
                    waterReadingKl: Number(waterKl || 0),
                },
                keysHandedOverCount: Number(keysCount || 0),
                keysReturnedCount: Number(keysCount || 0),
                handoverPhotos: photos.map((url, idx) => ({ url, caption: `Meter/Room ${idx + 1}` })),
                ownerSignatureRef: ownerSig,
                tenantSignatureRef: tenantSig,
                remarks,
            };
            const res =
                mode === "move_in"
                    ? await submitMoveInHandover(label, payload)
                    : await submitMoveOutHandover(selected.handoverId || selected._id, label, payload);

            Alert.alert(res.queued ? "Saved Offline" : "Handover Synced", "Meter readings & signatures submitted.", [
                { text: "OK", onPress: () => router.back() },
            ]);
        } catch (err: any) {
            Alert.alert("Sync Error", err?.response?.data?.message || err?.message || "Could not submit handover");
        } finally {
            setSaving(false);
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color="#F8FAFC" /></TouchableOpacity>
                <Text style={styles.topTitle}>Move-In / Move-Out Handover</Text>
                <View style={{ width: 22 }} />
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                {tenancies.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                        {tenancies.map((t: any) => (
                            <TouchableOpacity key={t._id} onPress={() => setSelected(t)} style={[styles.chip, String(selected?._id) === String(t._id) && styles.chipActive]}>
                                <Text style={styles.chipTxt}>{t.tenancyNumber || t.propertyId?.projectName}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                )}

                <View style={styles.modeRow}>
                    {(["move_in", "move_out"] as const).map((m) => (
                        <TouchableOpacity key={m} onPress={() => setMode(m)} style={[styles.modeBtn, mode === m && styles.modeBtnActive]}>
                            <Text style={styles.modeTxt}>{m === "move_in" ? "Move-In Handover" : "Move-Out Inspection"}</Text>
                        </TouchableOpacity>
                    ))}
                </View>

                <View style={styles.card}>
                    <Text style={styles.secTitle}>Utility Meters & Keys</Text>
                    <TextInput style={styles.input} placeholder="Electricity Reading (kWh)" placeholderTextColor="#64748B" keyboardType="numeric" value={elecKwh} onChangeText={setElecKwh} />
                    <TextInput style={[styles.input, { marginTop: 8 }]} placeholder="Water Meter Reading (kL)" placeholderTextColor="#64748B" keyboardType="numeric" value={waterKl} onChangeText={setWaterKl} />
                    <TextInput style={[styles.input, { marginTop: 8 }]} placeholder="Key Sets Count" placeholderTextColor="#64748B" keyboardType="numeric" value={keysCount} onChangeText={setKeysCount} />
                    <TextInput style={[styles.input, { marginTop: 8 }]} placeholder="Room Condition & Damage Remarks" placeholderTextColor="#64748B" value={remarks} onChangeText={setRemarks} />
                    <TouchableOpacity style={[styles.btn, { backgroundColor: "#0F172A", marginTop: 10, borderWidth: 1, borderColor: "#334155" }]} onPress={handlePhoto}>
                        <Text style={styles.btnTxt}>Capture Room / Meter Photo ({photos.length})</Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.card}>
                    <SignaturePad label="Owner / Representative Signature" onSigned={setOwnerSig} height={110} />
                    <SignaturePad label="Tenant Signature" onSigned={setTenantSig} height={110} />
                    <TouchableOpacity disabled={saving} style={[styles.btn, { backgroundColor: "#0284C7", marginTop: 10 }]} onPress={handleSubmit}>
                        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnTxt}>Save & Sync Handover</Text>}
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
    chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: "#1E293B", marginRight: 8 },
    chipActive: { backgroundColor: "#1D4ED8" },
    chipTxt: { color: "#F8FAFC", fontSize: 12, fontWeight: "700" },
    modeRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
    modeBtn: { flex: 1, padding: 10, borderRadius: 10, backgroundColor: "#1E293B", alignItems: "center" },
    modeBtnActive: { backgroundColor: "#0F766E" },
    modeTxt: { color: "#fff", fontSize: 12, fontWeight: "800" },
    card: { backgroundColor: "#1E293B", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#334155" },
    secTitle: { color: "#93C5FD", fontSize: 12, fontWeight: "800", textTransform: "uppercase", marginBottom: 8 },
    input: { backgroundColor: "#0F172A", color: "#F8FAFC", borderRadius: 10, padding: 10, borderWidth: 1, borderColor: "#334155" },
    btn: { backgroundColor: "#1D4ED8", padding: 13, borderRadius: 12, alignItems: "center" },
    btnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
    centerBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
    title: { color: "#F8FAFC", fontSize: 18, fontWeight: "800" },
    sub: { color: "#94A3B8", marginTop: 6, textAlign: "center" },
});
