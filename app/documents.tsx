import React, { useEffect, useState, useCallback, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Alert, SafeAreaView } from "react-native";
import { FlashList } from "@shopify/flash-list";
import ListSkeleton from "@/components/common/ListSkeleton";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import api from "@/services/api";
import { useTheme } from "@/context/ThemeContext";

export default function DocumentsScreen() {
    const router = useRouter();
    const { id, dealId, type = "Deal" } = useLocalSearchParams<{ id: string; dealId: string; type: string }>();
    const { theme } = useTheme();
    const targetId = id || dealId;
    const targetType = dealId ? "Deal" : type;

    const [loading, setLoading] = useState(true);
    const [entityData, setEntityData] = useState<any>(null);
    const [documents, setDocuments] = useState<any[]>([]);

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: targetType,
        entityId: targetId as string,
        legacyDocuments: documents
    });
    const hasFocusedDocsRef = useRef<boolean>(false);

    const fetchDocuments = useCallback(async () => {
        if (!targetId) {
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const endpointMap: Record<string, string> = {
                Deal: `/deals/${targetId}`,
                Lead: `/leads/${targetId}`,
                Contact: `/contacts/${targetId}`,
                Project: `/projects/${targetId}`,
                Inventory: `/inventory/${targetId}`,
                Company: `/companies/${targetId}`,
            };
            const endpoint = endpointMap[String(targetType)] || `/deals/${targetId}`;
            
            const res = await api.get(endpoint);
            const data = res.data?.data || res.data?.records?.[0] || res.data;
            setEntityData(data);
            
            // Map different document field names across models
            let docs: any[] = [];
            if (targetType === "Inventory") docs = data?.inventoryDocuments || [];
            else if (targetType === "Project") docs = data?.projectDocuments || [];
            else docs = data?.documents || [];
            
            setDocuments(docs);
        } catch (error: any) {
            console.error("Fetch documents error:", error?.response?.status || error?.message);
            Alert.alert("Error", "Failed to load documents");
        } finally {
            setLoading(false);
        }
    }, [targetId, targetType]);

    useEffect(() => {
        fetchDocuments();
    }, [fetchDocuments]);

    useFocusEffect(
        useCallback(() => {
            if (hasFocusedDocsRef.current) {
                fetchDocuments();
                refreshDocuments(true);
            } else {
                hasFocusedDocsRef.current = true;
            }
        }, [fetchDocuments, refreshDocuments])
    );

    const handleAdd = () => {
        router.push(`/add-document?id=${targetId}&type=${targetType}`);
    };

    const renderItem = ({ item: doc }: { item: NormalizedDocument }) => {
        const isPdf = doc.mimeType?.toLowerCase().includes('pdf') || doc.legacyUrl?.toLowerCase().endsWith('.pdf') || doc.originalData.type?.toLowerCase() === 'pdf' || doc.originalData.documentType?.toLowerCase() === 'pdf';
        const lifecycle = getDocumentLifecycleInfo(doc);
        const restricted = doc.source === 'phase11' && !lifecycle.previewable;

        const docName = doc.source === 'phase11' ? (doc.originalData.metadata?.name || doc.originalData.metadata?.documentName || doc.originalData.metadata?.documentNo || doc.name) : (doc.originalData.name || doc.originalData.documentNo || doc.originalData.documentNumber || doc.name);
        const docTypeStr = doc.source === 'phase11' ? (doc.originalData.metadata?.documentType || doc.originalData.metadata?.type) : (doc.originalData.type || doc.originalData.documentType);

        return (
            <TouchableOpacity style={[styles.docItem, { backgroundColor: theme.card, borderColor: restricted ? lifecycle.tintColor : theme.border }]} onPress={() => handleDocPreview(doc)}>
                <View style={[styles.docIcon, { backgroundColor: restricted ? (lifecycle.tintColor + '20') : (isPdf ? '#FEE2E220' : '#EFF6FF20') }]}>
                    <Ionicons
                        name={restricted ? lifecycle.iconName : (isPdf ? "document-text" : "image")}
                        size={24}
                        color={restricted ? lifecycle.tintColor : (isPdf ? "#EF4444" : "#3B82F6")}
                    />
                </View>
                <View style={styles.docInfo}>
                    <Text style={[styles.docName, { color: theme.text }]}>{docName || "Unnamed Document"}</Text>
                    <Text style={[styles.docMeta, { color: restricted ? lifecycle.tintColor : theme.textSecondary }]}>
                        {lifecycle.statusHint || `${new Date(doc.createdAt).toLocaleDateString()} • ${docTypeStr || "Standard"}`}
                    </Text>
                </View>
                {lifecycle.badgeLabel ? (
                    <Text style={{ fontSize: 10, fontWeight: '700', color: lifecycle.tintColor }}>{lifecycle.badgeLabel}</Text>
                ) : (
                    <Ionicons name="chevron-forward" size={20} color={theme.textLight} />
                )}
            </TouchableOpacity>
        );
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={[styles.header, { borderBottomColor: theme.border }]}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
                    <Ionicons name="arrow-back" size={24} color={theme.text} />
                </TouchableOpacity>
                <View style={styles.headerTitleWrap}>
                    <Text style={[styles.headerTitle, { color: theme.text }]}>Documents</Text>
                    <Text style={[styles.headerSub, { color: theme.textSecondary }]}>
                        {entityData?.dealId || entityData?.firstName || entityData?.unitNo || "Collection"}
                    </Text>
                </View>
                <TouchableOpacity onPress={handleAdd} style={styles.addBtn}>
                    <Ionicons name="add-circle" size={32} color={theme.primary} />
                </TouchableOpacity>
            </View>

            {loading ? (
                <ListSkeleton count={6} variant="card" />
            ) : (
                <FlashList
                    data={phase11Docs}
                    renderItem={renderItem}
                    keyExtractor={(item: any, index: number) => String(item._id || item.id || index)}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Ionicons name="cloud-upload-outline" size={64} color={theme.border} />
                            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>No documents found</Text>
                            <TouchableOpacity style={[styles.emptyBtn, { backgroundColor: theme.primary }]} onPress={handleAdd}>
                                <Text style={styles.emptyBtnText}>Upload First Document</Text>
                            </TouchableOpacity>
                        </View>
                    }
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1 },
    headerTitleWrap: { flex: 1, marginLeft: 16 },
    headerTitle: { fontSize: 20, fontWeight: "900" },
    headerSub: { fontSize: 12, fontWeight: "600", textTransform: 'uppercase' },
    backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    addBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    list: { padding: 20 },
    docItem: { flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 16, marginBottom: 12, borderWidth: 1 },
    docIcon: { width: 48, height: 48, borderRadius: 12, justifyContent: "center", alignItems: "center", marginRight: 16 },
    docInfo: { flex: 1 },
    docName: { fontSize: 15, fontWeight: "700" },
    docMeta: { fontSize: 12, marginTop: 2 },
    empty: { alignItems: "center", marginTop: 100 },
    emptyText: { fontSize: 16, fontWeight: "700", marginTop: 16 },
    emptyBtn: { marginTop: 20, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
    emptyBtnText: { color: "#fff", fontWeight: "800" },
});

