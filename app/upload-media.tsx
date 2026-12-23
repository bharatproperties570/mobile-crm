import React, { useState, useEffect } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, ScrollView,
    ActivityIndicator, Alert, SafeAreaView, Platform, Dimensions, Image
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useTheme } from "@/context/ThemeContext";
import { getInventoryById, updateInventory } from "@/services/inventory.service";
import api from "@/services/api";
import { createDocument, uploadContent, deleteDocument } from "@/services/documents.service";
import { getHierarchicalDocs } from "@/services/lookups.service";

const { width } = Dimensions.get("window");
const GRID_SIZE = (width - 60) / 3;

export const VIDEO_UPLOAD_UNAVAILABLE_MESSAGE =
    "Video upload is currently unavailable. Please select an image.";

const VIDEO_EXTENSION_REGEX = /\.(mp4|m4v|mov|avi|mkv|webm|3gp|3g2|wmv|flv|f4v|mpeg|mpg|ts|m2ts|ogv)(?:[?#].*)?$/i;
const EXTRA_VIDEO_MIME_TYPES = new Set([
    "application/mp4",
    "application/x-mpegurl",
    "application/vnd.apple.mpegurl",
]);

/**
 * Validates actual asset metadata (MIME type, web File type, asset type, data URI,
 * and filename/URI extension fallback) so video payloads cannot enter the upload pipeline
 * while backend video scanning/policy remains disabled.
 */
export function isVideoMediaAsset(asset: any): boolean {
    if (!asset || typeof asset !== "object") return false;

    const mimeCandidates = [asset.mimeType, asset.file?.type];
    for (const rawMime of mimeCandidates) {
        if (typeof rawMime === "string") {
            const cleanMime = rawMime.split(";")[0].trim().toLowerCase();
            if (cleanMime.startsWith("video/") || EXTRA_VIDEO_MIME_TYPES.has(cleanMime)) {
                return true;
            }
        }
    }

    if (typeof asset.type === "string" && asset.type.trim().toLowerCase() === "video") {
        return true;
    }

    if (typeof asset.uri === "string" && /^data:video\//i.test(asset.uri.trim())) {
        return true;
    }

    const nameCandidates = [asset.name, asset.fileName, asset.file?.name, asset.uri];
    for (const candidate of nameCandidates) {
        if (typeof candidate === "string" && VIDEO_EXTENSION_REGEX.test(candidate.trim())) {
            return true;
        }
    }

    return false;
}

function inferImageMimeType(asset: any): string {
    const rawMime = typeof asset?.mimeType === "string" ? asset.mimeType.split(";")[0].trim() : "";
    if (rawMime.toLowerCase().startsWith("image/")) {
        return rawMime;
    }
    const filename = String(asset?.name || asset?.fileName || asset?.uri || "").toLowerCase();
    if (/\.png(?:[?#].*)?$/.test(filename)) {
        return "image/png";
    }
    return "image/jpeg";
}

export default function UploadMediaScreen() {
    const router = useRouter();
    const params = useLocalSearchParams<{ id?: string; inventoryId?: string }>();
    const id = params.id || params.inventoryId;
    const { theme } = useTheme();

    const [loading, setLoading] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [media, setMedia] = useState<any[]>([]);
    const [entityName, setEntityName] = useState("");

    useEffect(() => {
        if (id) fetchInventory();
    }, [id]);

    const fetchInventory = async () => {
        try {
            const body = await getInventoryById(id!);
            const data = body.data || body;
            setMedia(data.media || data.images || []);
            setEntityName(`Unit ${data.unitNumber || data.unitNo} - ${data.projectName || "Property"}`);
        } catch (error) {
            console.error("Fetch error:", error);
            Alert.alert("Error", "Failed to load media");
        } finally {
            setLoading(false);
        }
    };

    const pickMedia = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: ["image/*"],
                multiple: true,
                copyToCacheDirectory: true
            });

            if (!result.canceled) {
                handleUploads(result.assets);
            }
        } catch (err) {
            console.error("Picker error:", err);
            Alert.alert("Error", "Failed to pick media");
        }
    };

    const handleUploads = async (assets: any[]) => {
        if (!Array.isArray(assets) || assets.length === 0) return;
        if (!id || id === 'undefined') {
            Alert.alert("Error", "Inventory ID is missing. Upload cannot proceed.");
            return;
        }

        const validImageAssets = assets.filter((asset) => !isVideoMediaAsset(asset));
        const rejectedVideoCount = assets.length - validImageAssets.length;
        if (validImageAssets.length === 0) {
            Alert.alert("Video Not Supported", VIDEO_UPLOAD_UNAVAILABLE_MESSAGE);
            return;
        }

        setUploading(true);
        try {
            const catRes = await getHierarchicalDocs();
            const cats = catRes?.data || (Array.isArray(catRes) ? catRes : []);
            const mediaCat = cats.find((c: any) => c.lookup_value === "Media");

            if (!mediaCat || !mediaCat._id) {
                Alert.alert("Error", "Media category configuration is missing from backend. Upload cannot proceed.");
                setUploading(false);
                return;
            }

            let successCount = 0;
            let failedCount = 0;
            const incompleteDocumentIds: string[] = [];
            let lastErrorMessage = "";
            let sawMaintenanceLock = false;

            const imageType = (mediaCat.subCategories || []).find((s: any) => s.lookup_value === "Image" || s.lookup_value === "Images");

            for (const asset of validImageAssets) {
                let createdDocumentId: string | null = null;
                let uploadSucceeded = false;
                let assetErrorMessage = "";
                let assetIsMaintenanceLock = false;

                try {
                    const matchedType = imageType;

                    const metadata: any = {
                        documentCategory: mediaCat._id,
                        documentName: mediaCat.lookup_value,
                        name: asset.name || asset.fileName || `upload_${Date.now()}`,
                        type: matchedType ? matchedType.lookup_value : "Image"
                    };

                    if (matchedType && matchedType._id) {
                        metadata.documentType = matchedType._id;
                    }

                    // Step 1: Create Document
                    const createRes = await createDocument({
                        entityType: "Inventory",
                        entityId: id as string,
                        metadata
                    });

                    if (createRes?.error || !createRes?.data?.document?.documentId) {
                        assetErrorMessage = createRes?.backendMessage || createRes?.error || "Failed to create media metadata.";
                        assetIsMaintenanceLock =
                            createRes?.httpStatus === 503 &&
                            (createRes?.backendError === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                                assetErrorMessage.toLowerCase().includes('maintenance'));
                        console.warn("[WARN] File upload metadata creation failed:", assetErrorMessage);
                    } else {
                        createdDocumentId = createRes.data.document.documentId;

                        // Step 2: Upload File
                        const formData = new FormData();
                        if (Platform.OS === 'web') {
                            const nativeFile = asset.file;
                            if (nativeFile) {
                                formData.append('file', nativeFile);
                            } else {
                                const response = await fetch(asset.uri);
                                const blob = await response.blob();
                                formData.append('file', blob, asset.name || asset.fileName || `upload_${Date.now()}`);
                            }
                        } else {
                            const fileUri = Platform.OS === "android" ? asset.uri : asset.uri.replace("file://", "");
                            formData.append("file", {
                                uri: fileUri,
                                name: asset.name || asset.fileName || `upload_${Date.now()}`,
                                type: inferImageMimeType(asset)
                            } as any);
                        }

                        const uploadRes = await uploadContent(createdDocumentId, formData);

                        if (!uploadRes || uploadRes.error) {
                            assetErrorMessage = uploadRes?.backendMessage || uploadRes?.error || "File upload failed.";
                            assetIsMaintenanceLock =
                                uploadRes?.httpStatus === 503 &&
                                (uploadRes?.backendError === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                                    assetErrorMessage.toLowerCase().includes('maintenance'));
                            console.warn("[WARN] File byte upload failed:", assetErrorMessage, createdDocumentId);
                        } else {
                            uploadSucceeded = true;
                        }
                    }
                } catch (assetErr: any) {
                    assetIsMaintenanceLock =
                        assetErr?.response?.status === 503 &&
                        (assetErr?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                            assetErr?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
                    assetErrorMessage =
                        assetErr?.response?.data?.error ||
                        assetErr?.response?.data?.message ||
                        assetErr?.message ||
                        "File upload failed.";
                }

                // Account each asset outcome EXACTLY ONCE, separate from metadata cleanup
                if (uploadSucceeded) {
                    successCount++;
                } else {
                    failedCount++;
                    lastErrorMessage = assetErrorMessage;
                    if (assetIsMaintenanceLock) sawMaintenanceLock = true;

                    // Attempt cleanup of unuploaded Phase 11 document metadata via documented DELETE /documents/:id
                    if (createdDocumentId) {
                        try {
                            const cleanupRes = await deleteDocument(createdDocumentId);
                            if (!cleanupRes || cleanupRes.error) {
                                incompleteDocumentIds.push(createdDocumentId);
                                console.warn("[WARN] Orphaned media metadata cleanup failed:", createdDocumentId);
                            }
                        } catch (cleanupErr: any) {
                            incompleteDocumentIds.push(createdDocumentId);
                            console.warn(
                                "[WARN] Orphaned media metadata cleanup threw:",
                                createdDocumentId,
                                cleanupErr?.message || cleanupErr
                            );
                        }
                    }
                }
            }

            // DO NOT manually push the resulting document URL into inventory.media
            // Legacy arrays remain untouched. Phase 11 Media is served via useDocumentManager.
            const totalCount = assets.length;
            const rejectedVideoNote = rejectedVideoCount > 0 ? `\n${VIDEO_UPLOAD_UNAVAILABLE_MESSAGE}` : "";
            const recoveryNote = incompleteDocumentIds.length > 0
                ? `\n\n${incompleteDocumentIds.length} incomplete record(s) could not be removed automatically and require recovery (${incompleteDocumentIds.join(', ')}).`
                : "";

            if (successCount === totalCount && failedCount === 0 && rejectedVideoCount === 0) {
                Alert.alert("Success", `${successCount} file(s) uploaded successfully`, [
                    { text: "OK", onPress: () => router.back() }
                ]);
            } else if (successCount > 0) {
                const outcomeDetails = [
                    failedCount > 0 ? `${failedCount} failed.` : "",
                    rejectedVideoCount > 0 ? `${rejectedVideoCount} skipped.` : "",
                ].filter(Boolean).join(" ");
                Alert.alert(
                    "Partial Upload",
                    `${successCount} of ${totalCount} file(s) uploaded.${outcomeDetails ? ` ${outcomeDetails}` : ""}${lastErrorMessage ? `\n${lastErrorMessage}` : ""}${rejectedVideoNote}${recoveryNote}`,
                    [{ text: "OK", onPress: () => router.back() }]
                );
            } else {
                Alert.alert(
                    sawMaintenanceLock ? "Maintenance Mode" : "Upload Failed",
                    `${failedCount + rejectedVideoCount} of ${totalCount} file(s) failed to upload.${lastErrorMessage ? `\n${lastErrorMessage}` : ""}${rejectedVideoNote}${recoveryNote}`
                );
            }
        } catch (error: any) {
            console.error("[CRITICAL] Upload error:", error.response?.data || error.message);
            const isLock = error?.response?.status === 503 && (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' || error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            const serverError = error.response?.data?.error || error.response?.data?.message || error.message;
            Alert.alert(isLock ? "Maintenance Mode" : "Upload Failed", isLock ? serverError : serverError);
        } finally {
            setUploading(false);
        }
    };

    const removeMedia = async (index: number) => {
        const updatedMedia = [...media];
        updatedMedia.splice(index, 1);
        setMedia(updatedMedia);
        try {
            await updateInventory(id!, { media: updatedMedia });
        } catch (error: any) {
            console.error("Remove error:", error);
            const isLock = error?.response?.status === 503 && (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' || error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            if (isLock) {
                Alert.alert("Maintenance Mode", error?.response?.data?.message || "Inventory maintenance in progress. Please try again later.");
            }
        }
    };

    if (loading) return <View style={[styles.center, { backgroundColor: theme.background }]}><ActivityIndicator size="large" color={theme.primary} /></View>;

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
                    <Ionicons name="close" size={24} color={theme.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: theme.text }]}>Upload Media</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>
                <View style={styles.grid}>
                    <TouchableOpacity style={[styles.uploadCard, { borderColor: theme.primary, borderStyle: 'dashed' }]} onPress={pickMedia} disabled={uploading}>
                        {uploading ? (
                            <ActivityIndicator color={theme.primary} />
                        ) : (
                            <>
                                <Ionicons name="camera-outline" size={32} color={theme.primary} />
                                <Text style={[styles.uploadLabel, { color: theme.primary }]}>Add Media</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    {media.map((item, index) => (
                        <View key={index} style={styles.mediaCard}>
                            <Image source={{ uri: item.url || item }} style={styles.image} />
                            <TouchableOpacity style={styles.deleteBtn} onPress={() => removeMedia(index)}>
                                <Ionicons name="trash" size={16} color="#fff" />
                            </TouchableOpacity>
                            {item.type === 'video' && (
                                <View style={styles.videoBadge}>
                                    <Ionicons name="play" size={12} color="#fff" />
                                </View>
                            )}
                        </View>
                    ))}
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' },
    headerTitle: { fontSize: 18, fontWeight: "800" },
    backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    content: { padding: 20 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    uploadCard: { width: GRID_SIZE, height: GRID_SIZE, borderRadius: 15, borderWidth: 2, justifyContent: 'center', alignItems: 'center', gap: 4 },
    uploadLabel: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
    mediaCard: { width: GRID_SIZE, height: GRID_SIZE, borderRadius: 15, overflow: 'hidden', backgroundColor: '#eee' },
    image: { width: '100%', height: '100%' },
    deleteBtn: { position: 'absolute', top: 5, right: 5, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
    videoBadge: { position: 'absolute', bottom: 5, left: 5, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
});
