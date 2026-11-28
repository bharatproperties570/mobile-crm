import React, { useEffect, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    Switch,
    Alert,
    ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { usePermissions } from "@/hooks/usePermissions";
import { captureCurrentGps, captureAndCompressPhoto, haversineDistanceMeters } from "@/utils/fieldMedia";
import { getMobileFieldSummary, submitInspectionComplete, submitInspectionFail } from "@/services/rentalField.service";

const DEFAULT_CHECK_SECTIONS = [
    {
        category: "Living & Bedrooms",
        items: ["Walls & Paint Clean", "Doors, Locks & Hinges", "Windows & Mesh", "AC & Remote Cooling", "Fans & Lights", "Wardrobes & Drawers"],
    },
    {
        category: "Kitchen & Plumbing",
        items: ["Sink & Drain Flow", "RO / Water Purifier", "Chimney & Hob", "Cabinets & Hardware", "Zero Dampness / Seepage"],
    },
    {
        category: "Bathrooms & Utilities",
        items: ["Geyser Working", "Taps & Flush Pressure", "Exhaust Fan", "MCB & Main Meter Active", "Backup / Inverter Ready"],
    },
    {
        category: "Keys & Safety",
        items: ["Main Keys Count Verified", "Society Gate Pass / Sticker", "Balcony Grills Secure"],
    },
];

export default function RentalInspectionScreen() {
    const router = useRouter();
    const { id: paramId } = useLocalSearchParams<{ id?: string }>();
    const { canRentalField } = usePermissions();

    const [inspectionId, setInspectionId] = useState(paramId || "");
    const [inspectionDoc, setInspectionDoc] = useState<any>(null);
    const [checks, setChecks] = useState<Record<string, boolean>>(() => {
        const init: Record<string, boolean> = {};
        DEFAULT_CHECK_SECTIONS.forEach((s) => s.items.forEach((it) => { init[it] = true; }));
        return init;
    });
    const [gps, setGps] = useState<any>(null);
    const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
    const [photos, setPhotos] = useState<string[]>([]);
    const [overallRating, setOverallRating] = useState("5");
    const [remarks, setRemarks] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        (async () => {
            try {
                const summary = await getMobileFieldSummary();
                const list = summary?.pendingInspections || [];
                const target = list.find((i: any) => String(i._id) === String(paramId)) || list[0];
                if (target) {
                    setInspectionId(target._id);
                    setInspectionDoc(target);
                }
            } catch {}
        })();
    }, [paramId]);

    if (!canRentalField("inspections")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.centerBox}>
                    <Text style={styles.title}>Access Restricted</Text>
                    <Text style={styles.sub}>Your role does not permit 35-Point Inspections.</Text>
                    <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
                        <Text style={styles.backBtnTxt}>Go Back</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const handleCaptureGps = async () => {
        const loc = await captureCurrentGps();
        if (!loc) {
            Alert.alert("Location Permission", "Please enable GPS permission to verify inspection site distance.");
            return;
        }
        setGps(loc);
        const coords = inspectionDoc?.propertyId?.geoPoint?.coordinates;
        if (Array.isArray(coords) && coords.length === 2) {
            setDistanceMeters(haversineDistanceMeters(loc.latitude, loc.longitude, coords[1], coords[0]));
        }
    };

    const handleAddPhoto = async () => {
        const pic = await captureAndCompressPhoto(true);
        if (pic?.dataUrl) {
            setPhotos((prev) => [...prev, pic.dataUrl]);
        }
    };

    const handleSubmit = async (pass: boolean) => {
        if (!inspectionId) {
            Alert.alert("No Inspection", "Select or create a Rental Mandate inspection first.");
            return;
        }
        setSaving(true);
        try {
            const checklistItems = Object.entries(checks).map(([itemName, ok]) => ({
                itemName,
                status: ok ? "Pass" : "Fail",
            }));
            const title = `${inspectionDoc?.propertyId?.projectName || "Property"} ${inspectionDoc?.propertyId?.unitNo || ""}`.trim();
            const payload = {
                overallRating: Number(overallRating) || 5,
                readyToList: pass,
                remarks,
                checklistItems,
                inspectionPhotos: photos.map((url, idx) => ({ url, caption: `Field Photo ${idx + 1}` })),
                ...(gps ? { gpsVerification: { ...gps, distanceFromPropertyMeters: distanceMeters } } : {}),
            };
            const res = pass
                ? await submitInspectionComplete(inspectionId, `Inspection Pass · ${title}`, payload)
                : await submitInspectionFail(inspectionId, `Inspection Fail · ${title}`, payload);

            Alert.alert(
                res.queued ? "Saved Offline" : "Inspection Synced",
                res.queued
                    ? "Network unavailable. Inspection queued safely with idempotency key for auto-sync."
                    : `Physical inspection recorded (${pass ? "Passed" : "Failed"}).`,
                [{ text: "OK", onPress: () => router.back() }]
            );
        } catch (err: any) {
            Alert.alert("Sync Error", err?.response?.data?.message || err?.message || "Failed to submit inspection");
        } finally {
            setSaving(false);
        }
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}>
                    <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
                </TouchableOpacity>
                <Text style={styles.topTitle}>35-Point Physical Inspection</Text>
                <View style={{ width: 22 }} />
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                <View style={styles.card}>
                    <Text style={styles.propName}>
                        {inspectionDoc?.propertyId?.projectName || "Rental Property"} {inspectionDoc?.propertyId?.unitNo || ""}
                    </Text>
                    <View style={styles.rowActions}>
                        <TouchableOpacity style={styles.pillBtn} onPress={handleCaptureGps}>
                            <Ionicons name="location" size={14} color="#38BDF8" />
                            <Text style={styles.pillTxt}>
                                {gps ? `GPS Verified${distanceMeters != null ? ` (${distanceMeters}m)` : ""}` : "Capture GPS"}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.pillBtn} onPress={handleAddPhoto}>
                            <Ionicons name="camera" size={14} color="#10B981" />
                            <Text style={styles.pillTxt}>Add Photo ({photos.length})</Text>
                        </TouchableOpacity>
                    </View>
                </View>

                {DEFAULT_CHECK_SECTIONS.map((sec) => (
                    <View key={sec.category} style={styles.card}>
                        <Text style={styles.secTitle}>{sec.category}</Text>
                        {sec.items.map((item) => (
                            <View key={item} style={styles.checkRow}>
                                <Text style={styles.checkLbl}>{item}</Text>
                                <Switch
                                    value={Boolean(checks[item])}
                                    onValueChange={(v) => setChecks((p) => ({ ...p, [item]: v }))}
                                />
                            </View>
                        ))}
                    </View>
                ))}

                <View style={styles.card}>
                    <Text style={styles.secTitle}>Inspector Score (1-5) & Notes</Text>
                    <TextInput
                        style={styles.input}
                        value={overallRating}
                        onChangeText={setOverallRating}
                        keyboardType="numeric"
                        placeholder="5"
                        placeholderTextColor="#64748B"
                    />
                    <TextInput
                        style={[styles.input, { minHeight: 72, marginTop: 8 }]}
                        value={remarks}
                        onChangeText={setRemarks}
                        multiline
                        placeholder="Repairs or readiness remarks..."
                        placeholderTextColor="#64748B"
                    />
                </View>

                <View style={styles.submitRow}>
                    <TouchableOpacity
                        disabled={saving}
                        style={[styles.submitBtn, { backgroundColor: "#DC2626" }]}
                        onPress={() => handleSubmit(false)}
                    >
                        <Text style={styles.submitTxt}>Mark Failed</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        disabled={saving}
                        style={[styles.submitBtn, { backgroundColor: "#16A34A", flex: 1.6 }]}
                        onPress={() => handleSubmit(true)}
                    >
                        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitTxt}>Pass & Ready To List</Text>}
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
    card: { backgroundColor: "#1E293B", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#334155" },
    propName: { color: "#F8FAFC", fontSize: 16, fontWeight: "800", marginBottom: 10 },
    rowActions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
    pillBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#0F172A", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: "#334155" },
    pillTxt: { color: "#E2E8F0", fontSize: 12, fontWeight: "700" },
    secTitle: { color: "#93C5FD", fontSize: 12, fontWeight: "800", textTransform: "uppercase", marginBottom: 8 },
    checkRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#0F172A" },
    checkLbl: { color: "#E2E8F0", fontSize: 13, fontWeight: "600", flex: 1, paddingRight: 8 },
    input: { backgroundColor: "#0F172A", color: "#F8FAFC", borderRadius: 10, padding: 10, borderWidth: 1, borderColor: "#334155" },
    submitRow: { flexDirection: "row", gap: 10, marginTop: 8 },
    submitBtn: { flex: 1, padding: 14, borderRadius: 12, alignItems: "center", justifyContent: "center" },
    submitTxt: { color: "#fff", fontWeight: "800", fontSize: 14 },
    centerBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
    title: { color: "#F8FAFC", fontSize: 18, fontWeight: "800" },
    sub: { color: "#94A3B8", marginTop: 6, textAlign: "center" },
    backBtn: { marginTop: 16, backgroundColor: "#1D4ED8", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
    backBtnTxt: { color: "#fff", fontWeight: "700" },
});
