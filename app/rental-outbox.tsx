import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getOutboxItems, removeOutboxItem, type OfflineQueueItem } from "@/utils/offlineFieldQueue";
import { flushPendingFieldActions } from "@/services/rentalField.service";

export default function RentalOutboxScreen() {
    const router = useRouter();
    const [items, setItems] = useState<OfflineQueueItem[]>([]);
    const [syncing, setSyncing] = useState(false);

    const loadQueue = useCallback(async () => {
        setItems(await getOutboxItems());
    }, []);

    useFocusEffect(useCallback(() => { loadQueue(); }, [loadQueue]));

    const handleSyncAll = async () => {
        setSyncing(true);
        try {
            const res = await flushPendingFieldActions();
            await loadQueue();
            Alert.alert("Sync Complete", `Synced: ${res.syncedCount}, Conflicts: ${res.conflictCount}, Pending: ${res.remainingCount}`);
        } finally {
            setSyncing(false);
        }
    };

    const handleDiscard = async (id: string) => {
        await removeOutboxItem(id);
        await loadQueue();
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.topBar}>
                <TouchableOpacity onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color="#F8FAFC" /></TouchableOpacity>
                <Text style={styles.topTitle}>Offline Sync Outbox ({items.length})</Text>
                <TouchableOpacity onPress={handleSyncAll} disabled={syncing}>
                    {syncing ? <ActivityIndicator color="#38BDF8" /> : <Text style={styles.syncAllTxt}>Sync Now</Text>}
                </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.scroll}>
                {items.length === 0 ? (
                    <Text style={styles.emptyTxt}>All offline inspections, handovers & visit check-ins are synced.</Text>
                ) : (
                    items.map((item) => (
                        <View key={item.id} style={[styles.card, item.status === "conflict" && styles.conflictCard]}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.title}>{item.title}</Text>
                                <Text style={styles.sub}>{item.type} · Key: {item.idempotencyKey}</Text>
                                {item.conflictMessage ? (
                                    <Text style={styles.conflictTxt}>409 Conflict: {item.conflictMessage}</Text>
                                ) : null}
                            </View>
                            <TouchableOpacity onPress={() => handleDiscard(item.id)} style={styles.delBtn}>
                                <Text style={styles.delTxt}>{item.status === "conflict" ? "Discard Mine" : "Remove"}</Text>
                            </TouchableOpacity>
                        </View>
                    ))
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#0F172A" },
    topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderBottomColor: "#1E293B" },
    topTitle: { color: "#F8FAFC", fontSize: 16, fontWeight: "800" },
    syncAllTxt: { color: "#38BDF8", fontWeight: "800", fontSize: 14 },
    scroll: { padding: 16, paddingBottom: 40 },
    card: { backgroundColor: "#1E293B", borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "#334155", flexDirection: "row", alignItems: "center", gap: 10 },
    conflictCard: { borderColor: "#EF4444" },
    title: { color: "#F8FAFC", fontSize: 14, fontWeight: "800" },
    sub: { color: "#94A3B8", fontSize: 11, marginTop: 2 },
    conflictTxt: { color: "#FCA5A5", fontSize: 12, marginTop: 4, fontWeight: "700" },
    delBtn: { backgroundColor: "#334155", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
    delTxt: { color: "#F8FAFC", fontSize: 11, fontWeight: "700" },
    emptyTxt: { color: "#94A3B8", textAlign: "center", marginTop: 40, fontSize: 13 },
});
