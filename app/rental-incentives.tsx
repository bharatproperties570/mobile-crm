import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { usePermissions } from "@/hooks/usePermissions";
import { getMyRentalIncentives } from "@/services/rentalField.service";

export default function RentalIncentivesScreen() {
    const router = useRouter();
    const { canRentalField } = usePermissions();
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState<any[]>([]);

    useEffect(() => {
        if (!canRentalField("incentives")) return;
        (async () => {
            try {
                const res = await getMyRentalIncentives();
                setRows(res?.data || []);
            } catch {}
            setLoading(false);
        })();
    }, []);

    if (!canRentalField("incentives")) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.centerBox}>
                    <Text style={styles.title}>Access Restricted</Text>
                    <Text style={styles.sub}>Your role does not permit Viewing Rental Incentives.</Text>
                    <TouchableOpacity style={styles.btn} onPress={() => router.back()}><Text style={styles.btnTxt}>Go Back</Text></TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const totalEarned = rows
        .filter((r) => ["Approved", "Disbursed", "Eligible"].includes(r.status))
        .reduce((s, r) => s + Number(r.amount || 0), 0);

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color="#F8FAFC" /></TouchableOpacity>
                <Text style={styles.topTitle}>My Rental Incentives Wallet</Text>
                <View style={{ width: 22 }} />
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                <View style={styles.walletCard}>
                    <Text style={styles.walletLbl}>TOTAL ELIGIBLE & EARNED</Text>
                    <Text style={styles.walletAmt}>₹{totalEarned.toLocaleString("en-IN")}</Text>
                </View>
                {loading ? <ActivityIndicator color="#38BDF8" /> : rows.map((r: any) => (
                    <View key={r._id} style={styles.rowCard}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>{r.milestoneType || "Milestone Bonus"}</Text>
                            <Text style={styles.sub}>Status: {r.status} {r.fraudHold?.active ? "· FRAUD HOLD" : ""}</Text>
                        </View>
                        <Text style={styles.amt}>₹{Number(r.amount || 0).toLocaleString("en-IN")}</Text>
                    </View>
                ))}
                {!loading && rows.length === 0 && <Text style={styles.sub}>No incentive milestones accrued yet.</Text>}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#0F172A" },
    topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderBottomColor: "#1E293B" },
    topTitle: { color: "#F8FAFC", fontSize: 16, fontWeight: "800" },
    scroll: { padding: 16, paddingBottom: 40 },
    walletCard: { backgroundColor: "#1E3A8A", borderRadius: 18, padding: 20, marginBottom: 16 },
    walletLbl: { color: "#BFDBFE", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
    walletAmt: { color: "#fff", fontSize: 30, fontWeight: "900", marginTop: 4 },
    rowCard: { backgroundColor: "#1E293B", borderRadius: 14, padding: 14, marginBottom: 10, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#334155" },
    title: { color: "#F8FAFC", fontSize: 14, fontWeight: "800" },
    sub: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
    amt: { color: "#10B981", fontSize: 16, fontWeight: "900" },
    centerBox: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
    btn: { backgroundColor: "#1D4ED8", padding: 12, borderRadius: 10, marginTop: 14 },
    btnTxt: { color: "#fff", fontWeight: "800" },
});
