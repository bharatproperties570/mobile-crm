import React, { useState, useEffect, useCallback } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView,
    ActivityIndicator, Alert, SafeAreaView, Modal, FlatList, Platform, Switch
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useTheme } from "@/context/ThemeContext";
import { getContactById, updateContact } from "@/services/contacts.service";
import { getInventory, getInventoryById, updateInventory } from "@/services/inventory.service";
import { getHierarchicalDocs } from "@/services/lookups.service";
import { getProjects, getProjectById, updateProject } from "@/services/projects.service";
import { getLeadById, updateLead } from "@/services/leads.service";
import { getDealById } from "@/services/deals.service";
import api from "@/services/api";
import { createDocument, uploadContent, deleteDocument } from "@/services/documents.service";
import { isVideoMediaAsset, VIDEO_UPLOAD_UNAVAILABLE_MESSAGE } from "@/utils/mediaValidation";
import { validateUploadAsset } from "@/utils/uploadPolicy";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormSelectorModal, useFormTheme } from "@/components/form/FormPrimitives";

export default function AddDocumentScreen() {
    const router = useRouter();
    const { id, type, mode } = useLocalSearchParams<{ id: string; type: string; mode?: string }>();
    const { theme } = useTheme();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [entityName, setEntityName] = useState("");
    const [existingDocs, setExistingDocs] = useState<any[]>([]);
    const [entityData, setEntityData] = useState<any>(null);

    // Form State
    const [categories, setCategories] = useState<any[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<any>(null);

    const [types, setTypes] = useState<any[]>([]);
    const [selectedType, setSelectedType] = useState<any>(null);

    const [docNumber, setDocNumber] = useState("");
    const [selectedFile, setSelectedFile] = useState<DocumentPicker.DocumentPickerResult | null>(null);
    const [recoverableDocumentIds, setRecoverableDocumentIds] = useState<string[]>([]);
    const [uploadStatusMessage, setUploadStatusMessage] = useState<string | null>(null);

    // Inventory Linking State (For Contacts)
    const [linkToInventory, setLinkToInventory] = useState(false);
    const [projects, setProjects] = useState<any[]>([]);
    const [selectedProject, setSelectedProject] = useState<any>(null);
    const [blocks, setBlocks] = useState<any[]>([]);
    const [selectedBlock, setSelectedBlock] = useState<any>(null);
    const [units, setUnits] = useState<any[]>([]);
    const [selectedUnit, setSelectedUnit] = useState<any>(null);

    // Contact Linking State (For Inventory)
    const [linkToOwner, setLinkToOwner] = useState(false);
    const [potentialContacts, setPotentialContacts] = useState<any[]>([]);
    const [selectedContact, setSelectedContact] = useState<any>(null);

    // Modal Control
    const [modalConfig, setModalConfig] = useState<{ visible: boolean; type: 'category' | 'type' | 'project' | 'block' | 'unit' | 'contact'; data: any[] }>({
        visible: false,
        type: 'category',
        data: []
    });

    useEffect(() => {
        if (id && type) {
            init();
        } else {
            setLoading(false);
        }
    }, [id, type]);

    const init = async () => {
        setLoading(true);
        try {
            const [catRes, projRes, entityRes] = await Promise.all([
                getHierarchicalDocs(),
                getProjects({ view: "compact", includeFacets: false, limit: "200" }),
                type === "Contact" ? getContactById(id!) : 
                type === "Lead" ? getLeadById(id!) :
                type === "Deal" ? getDealById(id!) :
                type === "Project" ? getProjectById(id!) :
                getInventoryById(id!)
            ]);

            setCategories(catRes?.data || []);
            setProjects(projRes?.data || (Array.isArray(projRes) ? projRes : []));

            const data = entityRes?.records?.[0] || entityRes?.data || entityRes?.[0] || entityRes;
            setEntityData(data);
            
            if (type === "Contact") {
                setEntityName([data.firstName, data.lastName, data.name, data.surname].filter(Boolean).join(" ") || "Contact");
                setExistingDocs(data.documents || []);
            } else if (type === "Lead") {
                setEntityName(data.firstName ? `${data.firstName} ${data.lastName || ''}` : "Lead");
                setExistingDocs(data.documents || []);
            } else if (type === "Deal") {
                setEntityName(data.dealId || [data.projectName, data.unitNo].filter(Boolean).join(" - ") || "Deal");
                setExistingDocs(data.documents || []);
            } else if (type === "Project") {
                setEntityName(data.name || "Project");
                setExistingDocs(data.projectDocuments || []);
            } else {
                setEntityName(`Unit ${data.unitNumber || data.unitNo} - ${data.projectName}`);
                setExistingDocs(data.inventoryDocuments || []);

                // Collect owners and associates for linking
                let contacts = [
                    ...(data.owners || []).map((o: any) => ({ ...o, role: 'Owner', id: o._id })),
                    ...(data.associates || []).map((a: any) => ({ ...a, role: (a.relationship || 'Associate'), id: (a.contact?._id || a.contact) }))
                ];

                if (contacts.length === 0) {
                    if (data.ownerName) contacts.push({ name: data.ownerName, mobile: data.ownerPhone, role: 'Property Owner', id: null });
                    if (data.associatedContact) contacts.push({ name: data.associatedContact, mobile: data.associatedPhone, role: 'Associate', id: null });
                }
                setPotentialContacts(contacts);
            }

            const cats = (catRes?.data || []);
            if (mode === "upload" && cats.length > 0) {
                const mediaCat = cats.find((c: any) => c.lookup_value === "Media");
                if (mediaCat) {
                    setSelectedCategory(mediaCat);
                    const imageType = ((mediaCat as any).subCategories || []).find((s: any) => s.lookup_value === "Images" || s.lookup_value === "Image");
                    if (imageType) setSelectedType(imageType);
                }
            }
        } catch (error) {
            console.error("Init error:", error);
            Alert.alert("Error", "Failed to load initial data. Check your network.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (selectedCategory) {
            setTypes(selectedCategory.subCategories || []);
        } else {
            setTypes([]);
            setSelectedType(null);
        }
    }, [selectedCategory]);

    useEffect(() => {
        if (selectedProject) {
            setBlocks(selectedProject.blocks || []);
            setSelectedBlock(null);
            setSelectedUnit(null);
        }
    }, [selectedProject]);

    useEffect(() => {
        if (selectedProject && (selectedBlock || selectedProject.blocks?.length === 0)) {
            fetchUnits();
        }
    }, [selectedProject, selectedBlock]);

    const fetchUnits = async () => {
        try {
            const params: any = { project: selectedProject._id };
            if (selectedBlock) params.block = selectedBlock.name || selectedBlock;
            const res = await getInventory(params);
            setUnits(res.data || (Array.isArray(res) ? res : []));
        } catch (error) {
            console.error("Fetch units error:", error);
        }
    };

    const pickDocument = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: mode === "upload" ? ["image/*"] : ["application/pdf", "image/*"],
                copyToCacheDirectory: true
            });
            if (!result.canceled) {
                const pickedAsset = result.assets?.[0];
                if (pickedAsset && isVideoMediaAsset(pickedAsset)) {
                    Alert.alert("Video Not Supported", VIDEO_UPLOAD_UNAVAILABLE_MESSAGE);
                    return;
                }
                setSelectedFile(result);
            }
        } catch (err) {
            console.error("Picker error:", err);
        }
    };

        const handleSave = async () => {
        if (saving) return;
        if (!id) return Alert.alert("Error", "Entity ID is missing. Please go back and try again.");
        if (!selectedCategory) return Alert.alert("Error", "Select Document Category");
        if (!selectedType) return Alert.alert("Error", "Select Document Type");
        if (!docNumber) return Alert.alert("Error", "Provide Document Number");
        if (!selectedFile || selectedFile.canceled) return Alert.alert("Error", "Select a file");
        const chosenAsset = selectedFile.assets?.[0];
        if (!chosenAsset || isVideoMediaAsset(chosenAsset)) {
            return Alert.alert("Video Not Supported", VIDEO_UPLOAD_UNAVAILABLE_MESSAGE);
        }

        console.log(`[AddDocument] Starting save for ${type} ID: ${id}`);
        setSaving(true);
        setUploadStatusMessage(null);

        let createdDocumentId: string | null = null;
        let uploadSucceeded = false;
        let failureMessage = "";
        let isMaintenanceLock = false;

        try {
            const asset = selectedFile.assets[0];
            const uploadCheck = validateUploadAsset(asset, { imagesOnly: mode === "upload" });
            if (!uploadCheck.valid || !uploadCheck.normalizedMimeType || !uploadCheck.normalizedFileName) {
                const msg = uploadCheck.message || "Unsupported file format or size.";
                setUploadStatusMessage(msg);
                Alert.alert("Unsupported File", msg);
                return;
            }

            const metadata = {
                documentCategory: selectedCategory._id,
                documentName: selectedCategory.lookup_value,
                documentType: selectedType._id,
                documentNo: docNumber,
                documentNumber: docNumber,
                name: selectedCategory.lookup_value,
                type: selectedType.lookup_value,
                projectName: type === "Contact" ? (linkToInventory ? (selectedProject?.name || "") : "") : (entityData?.projectName || ""),
                block: type === "Contact" ? (linkToInventory ? (selectedBlock?.name || selectedBlock || "") : "") : (entityData?.block || ""),
                unitNumber: type === "Contact" ? (linkToInventory ? (selectedUnit?.unitNumber || "") : "") : (entityData?.unitNumber || entityData?.unitNo || ""),
                linkedContactId: type === "Inventory" ? selectedContact?.id || selectedContact?._id : (type === "Contact" ? id : null),
                linkedContactMobile: selectedContact?.mobile || ""
            };

            // Step 1: Create Document
            const createRes = await createDocument({
                entityType: type as any,
                entityId: id,
                metadata
            });

            if (createRes?.error || !createRes?.data?.document?.documentId) {
                failureMessage = createRes?.backendMessage || createRes?.error || "Failed to create document metadata";
                isMaintenanceLock =
                    createRes?.httpStatus === 503 &&
                    (createRes?.backendError === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                        failureMessage.toLowerCase().includes('maintenance'));
                setUploadStatusMessage(failureMessage);
                Alert.alert(isMaintenanceLock ? "Maintenance Mode" : "Error", failureMessage);
                return;
            }

            createdDocumentId = createRes.data.document.documentId;

            // Step 2: Upload File
            const formData = new FormData();
            const safeFileName = uploadCheck.normalizedFileName;
            const safeMimeType = uploadCheck.normalizedMimeType;
            
            if (Platform.OS === 'web') {
                const nativeFile = (asset as any).file;
                if (nativeFile) {
                    formData.append('file', nativeFile);
                } else {
                    try {
                        const response = await fetch(asset.uri);
                        const blob = await response.blob();
                        formData.append('file', blob, safeFileName);
                    } catch (err) {
                        formData.append('file', {
                            uri: asset.uri,
                            name: safeFileName,
                            type: safeMimeType
                        } as any);
                    }
                }
            } else {
                const fileUri = Platform.OS === 'android'
                    ? String(asset.uri)
                    : String(asset.uri).replace('file://', '');
                formData.append("file", {
                    uri: fileUri,
                    name: safeFileName,
                    type: safeMimeType
                } as any);
            }

            const uploadRes = await uploadContent(createdDocumentId, formData);
            if (!uploadRes || uploadRes.error) {
                failureMessage = uploadRes?.backendMessage || uploadRes?.error || "File upload failed";
                isMaintenanceLock =
                    uploadRes?.httpStatus === 503 &&
                    (uploadRes?.backendError === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                        failureMessage.toLowerCase().includes('maintenance'));
            } else {
                uploadSucceeded = true;
            }
        } catch (error: any) {
            console.error("[AddDocument] Save error:", error);
            isMaintenanceLock =
                error?.response?.status === 503 &&
                (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' ||
                    error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            failureMessage = isMaintenanceLock
                ? (error?.response?.data?.message || "Inventory maintenance in progress. Please try again later.")
                : (error?.response?.data?.error || error?.response?.data?.message || error?.message || "Failed to add document");
        } finally {
            setSaving(false);
        }

        if (uploadSucceeded) {
            console.log("[AddDocument] Save successful");
            Alert.alert("Success", "Document uploaded successfully", [
                { text: "OK", onPress: () => {
                    if (router.canGoBack()) router.back();
                    else router.replace("/(tabs)");
                }}
            ]);
            return;
        }

        // Byte upload failed after metadata creation: attempt cleanup via documented DELETE /documents/:documentId
        if (createdDocumentId) {
            let cleanupSucceeded = false;
            let cleanupErrorDetail = "";
            try {
                const cleanupRes = await deleteDocument(createdDocumentId);
                if (cleanupRes && !cleanupRes.error) {
                    cleanupSucceeded = true;
                } else {
                    cleanupErrorDetail = cleanupRes?.backendMessage || cleanupRes?.error || "Cleanup request failed";
                    console.warn("[AddDocument] Orphaned metadata cleanup failed:", createdDocumentId, cleanupErrorDetail);
                }
            } catch (cleanupErr: any) {
                cleanupErrorDetail = cleanupErr?.message || "Cleanup request failed";
                console.warn("[AddDocument] Orphaned metadata cleanup threw:", createdDocumentId, cleanupErrorDetail);
            }

            if (cleanupSucceeded) {
                const statusMsg = `${failureMessage || "File upload failed."} Temporary document metadata was cleaned up.`;
                setUploadStatusMessage(statusMsg);
                Alert.alert(isMaintenanceLock ? "Maintenance Mode" : "Upload Failed", statusMsg);
            } else {
                setRecoverableDocumentIds((prev) =>
                    prev.includes(createdDocumentId!) ? prev : [...prev, createdDocumentId!]
                );
                const statusMsg = `${failureMessage || "File upload failed."} Incomplete metadata could not be removed automatically and requires recovery (${createdDocumentId}).${cleanupErrorDetail ? ` ${cleanupErrorDetail}` : ""}`;
                setUploadStatusMessage(statusMsg);
                Alert.alert(isMaintenanceLock ? "Maintenance Mode" : "Upload Failed", statusMsg);
            }
            return;
        }

        if (failureMessage) {
            setUploadStatusMessage(failureMessage);
            Alert.alert(isMaintenanceLock ? "Maintenance Mode" : "Error", failureMessage);
        }
    };

    const openModal = (modalType: typeof modalConfig.type) => {
        let data: any[] = [];
        switch (modalType) {
            case 'category': data = categories; break;
            case 'type': data = types; break;
            case 'project': data = projects; break;
            case 'block': data = blocks; break;
            case 'unit': data = units; break;
            case 'contact': data = potentialContacts; break;
        }
        setModalConfig({ visible: true, type: modalType, data });
    };

    const handleSelect = (item: any) => {
        switch (modalConfig.type) {
            case 'category': setSelectedCategory(item); setSelectedType(null); break;
            case 'type': setSelectedType(item); break;
            case 'project': setSelectedProject(item); setSelectedBlock(null); setSelectedUnit(null); break;
            case 'block': setSelectedBlock(item); setSelectedUnit(null); break;
            case 'unit': setSelectedUnit(item); break;
            case 'contact': setSelectedContact(item); break;
        }
        setModalConfig({ ...modalConfig, visible: false });
    };

    if (loading) return <View style={[styles.center, { backgroundColor: theme.background }]}><ActivityIndicator size="large" color="#2563EB" /></View>;

    const isDarkDoc = theme.background === '#121212' || theme.background === '#0F172A';
    const docCardBg = isDarkDoc ? (theme.card || '#181818') : '#FFFFFF';
    const docBorder = isDarkDoc ? 'rgba(255,255,255,0.10)' : '#E2E8F0';
    const docInputBg = isDarkDoc ? '#242424' : '#F8FAFC';
    const docAccent = isDarkDoc ? '#60A5FA' : '#2563EB';

    return (
        <View style={[styles.container, { backgroundColor: isDarkDoc ? theme.background : '#F8FAFC' }]}>
            <FormHeroHeader
                title="Add Document"
                subtitle="Upload & Link Verification File"
                badgeLabel="DOCUMENT"
                onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView contentContainerStyle={styles.content}>
                <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                    <FormSectionHeader title="Verification Context" icon="document-text-outline" color="#2563EB" />
                    <Text style={[styles.label, { color: theme.textLight }]}>RELATED TO</Text>
                    <View style={[styles.readOnlyBox, { backgroundColor: docInputBg, borderColor: docBorder }]}>
                        <Text style={[styles.readOnlyText, { color: theme.text }]}>{entityName} ({type})</Text>
                    </View>
                </View>

                {/* 1. Category */}
                <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                    <Text style={[styles.label, { color: theme.textLight }]}>DOCUMENT CATEGORY *</Text>
                    <TouchableOpacity style={[styles.input, { borderColor: docBorder, backgroundColor: docInputBg }]} onPress={() => openModal('category')}>
                        <Text style={{ color: selectedCategory ? theme.text : theme.textLight }}>{selectedCategory ? selectedCategory.lookup_value : "Select Category"}</Text>
                        <Ionicons name="chevron-down" size={20} color={theme.textLight} />
                    </TouchableOpacity>
                </View>

                {/* 2. Type */}
                <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                    <Text style={[styles.label, { color: theme.textLight }]}>SPECIFIC TYPE *</Text>
                    <TouchableOpacity
                        style={[styles.input, { borderColor: docBorder, backgroundColor: docInputBg, opacity: selectedCategory ? 1 : 0.5 }]}
                        onPress={() => selectedCategory && openModal('type')}
                        disabled={!selectedCategory}
                    >
                        <Text style={{ color: selectedType ? theme.text : theme.textLight }}>{selectedType ? selectedType.lookup_value : "Select Type"}</Text>
                        <Ionicons name="chevron-down" size={20} color={theme.textLight} />
                    </TouchableOpacity>
                </View>

                {/* 3. Number */}
                <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                    <Text style={[styles.label, { color: theme.textLight }]}>DOCUMENT / REF NUMBER *</Text>
                    <TextInput
                        style={[styles.input, { borderColor: docBorder, backgroundColor: docInputBg, color: theme.text }]}
                        value={docNumber}
                        onChangeText={setDocNumber}
                        placeholder="Enter Number"
                        placeholderTextColor={theme.textLight}
                    />
                </View>

                {/* 4. Link Toggles */}
                {type === "Contact" && (
                    <View style={[styles.toggleRow, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                        <Text style={[styles.toggleLabel, { color: theme.text }]}>Link to Inventory?</Text>
                        <Switch
                            value={linkToInventory}
                            onValueChange={setLinkToInventory}
                            trackColor={{ false: "#CBD5E1", true: "#2563EB" }}
                        />
                    </View>
                )}

                {/* 5. Conditional Links */}
                {type === "Contact" && linkToInventory && (
                    <View style={[styles.inventoryBox, { backgroundColor: isDarkDoc ? 'rgba(37,99,235,0.12)' : '#EFF6FF', borderColor: '#2563EB35' }]}>
                        <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                            <Text style={[styles.label, { color: docAccent }]}>PROJECT</Text>
                            <TouchableOpacity style={[styles.input, { backgroundColor: docInputBg, borderColor: docBorder }]} onPress={() => openModal('project')}>
                                <Text style={{ color: selectedProject ? theme.text : theme.textLight }}>{selectedProject ? selectedProject.name : "Select Project"}</Text>
                                <Ionicons name="chevron-down" size={18} color={docAccent} />
                            </TouchableOpacity>
                        </View>
                        <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                            <Text style={[styles.label, { color: docAccent }]}>BLOCK</Text>
                            <TouchableOpacity
                                style={[styles.input, { backgroundColor: docInputBg, borderColor: docBorder, opacity: selectedProject ? 1 : 0.5 }]}
                                onPress={() => selectedProject && openModal('block')}
                                disabled={!selectedProject}
                            >
                                <Text style={{ color: selectedBlock ? theme.text : theme.textLight }}>{selectedBlock ? (selectedBlock.name || selectedBlock) : "Select Block"}</Text>
                                <Ionicons name="chevron-down" size={18} color={docAccent} />
                            </TouchableOpacity>
                        </View>
                        <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                            <Text style={[styles.label, { color: docAccent }]}>UNIT NUMBER</Text>
                            <TouchableOpacity
                                style={[styles.input, { backgroundColor: docInputBg, borderColor: docBorder, opacity: (selectedBlock || (selectedProject && projects.length === 0)) ? 1 : 0.5 }]}
                                onPress={() => (selectedBlock || selectedProject) && openModal('unit')}
                                disabled={!selectedProject}
                            >
                                <Text style={{ color: selectedUnit ? theme.text : theme.textLight }}>{selectedUnit ? selectedUnit.unitNumber : "Select Unit"}</Text>
                                <Ionicons name="chevron-down" size={18} color={docAccent} />
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {type === "Inventory" && (
                    <View style={[styles.inventoryBox, { backgroundColor: isDarkDoc ? 'rgba(37,99,235,0.12)' : '#EFF6FF', borderColor: '#2563EB35' }]}>
                        <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder, marginBottom: 0 }]}>
                            <Text style={[styles.label, { color: docAccent }]}>LINKED TO CONTACT (OPTIONAL)</Text>
                            <TouchableOpacity style={[styles.input, { backgroundColor: docInputBg, borderColor: docBorder }]} onPress={() => openModal('contact')}>
                                <Text style={{ color: selectedContact ? theme.text : theme.textLight }}>
                                    {selectedContact ? `${selectedContact.name} (${selectedContact.role})` : "Select Related Contact"}
                                </Text>
                                <Ionicons name="chevron-down" size={18} color={docAccent} />
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {/* 6. File Upload */}
                <View style={[styles.section, { backgroundColor: docCardBg, borderColor: docBorder }]}>
                    <Text style={[styles.label, { color: theme.textLight }]}>DOCUMENT FILE *</Text>
                    <TouchableOpacity style={[styles.uploadBtn, { borderColor: docAccent, backgroundColor: isDarkDoc ? 'rgba(37,99,235,0.10)' : '#EFF6FF', borderStyle: 'dashed' }]} onPress={pickDocument}>
                        <Ionicons name="cloud-upload-outline" size={24} color={docAccent} />
                        <Text style={[styles.uploadText, { color: docAccent }]}>
                            {selectedFile && !selectedFile.canceled ? selectedFile.assets[0].name : "Choose File..."}
                        </Text>
                    </TouchableOpacity>
                </View>

                {(uploadStatusMessage || recoverableDocumentIds.length > 0) && (
                    <View style={styles.recoveryBanner}>
                        <Ionicons name="warning-outline" size={18} color="#B45309" />
                        <View style={{ flex: 1, gap: 4 }}>
                            {uploadStatusMessage ? (
                                <Text style={styles.recoveryText}>{uploadStatusMessage}</Text>
                            ) : null}
                            {recoverableDocumentIds.length > 0 ? (
                                <Text style={styles.recoveryIdText}>
                                    Incomplete record ID(s): {recoverableDocumentIds.join(', ')}
                                </Text>
                            ) : null}
                        </View>
                    </View>
                )}

                {saving && <ActivityIndicator size="small" color="#2563EB" style={{ marginTop: 20 }} />}
            </ScrollView>

            {saving && (
                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', zIndex: 999 }]}>
                    <View style={{ backgroundColor: theme.card, padding: 30, borderRadius: 20, alignItems: 'center', gap: 15 }}>
                        <ActivityIndicator size="large" color="#2563EB" />
                        <Text style={{ color: theme.text, fontWeight: '700' }}>Saving Document...</Text>
                        <Text style={{ color: theme.textLight, fontSize: 12 }}>Please do not close the app</Text>
                    </View>
                </View>
            )}

            <FormSelectorModal
                visible={modalConfig.visible}
                onClose={() => setModalConfig({ ...modalConfig, visible: false })}
                title={`Select ${modalConfig.type.toUpperCase()}`}
                options={(modalConfig.data || []).map((item: any, idx: number) => ({
                    label: String(item?.lookup_value || item?.name || item?.unitNumber || (item?.role ? `${item.name} (${item.role})` : item)),
                    value: String(item?._id || item?.name || item?.unitNumber || idx),
                }))}
                onSelect={(val) => {
                    const found = (modalConfig.data || []).find(
                        (item: any, idx: number) => String(item?._id || item?.name || item?.unitNumber || idx) === String(val)
                    );
                    if (found) handleSelect(found);
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 15, borderBottomWidth: 1 },
    headerTitle: { fontSize: 18, fontWeight: "800" },
    backBtn: { width: 40 },
    saveBtn: { fontSize: 16, fontWeight: "700" },
    content: { padding: 16 },
    section: { marginBottom: 14, backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, borderWidth: 1, borderColor: "#E2E8F0" },
    label: { fontSize: 11, fontWeight: "800", marginBottom: 8, letterSpacing: 0.6, color: "#64748B", textTransform: "uppercase" },
    readOnlyBox: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0" },
    readOnlyText: { fontSize: 14, fontWeight: "600" },
    input: { height: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    toggleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "#E2E8F0", marginBottom: 14, backgroundColor: "#FFFFFF" },
    toggleLabel: { fontSize: 14, fontWeight: "700" },
    inventoryBox: { padding: 15, borderRadius: 12, borderWidth: 1, marginBottom: 18 },
    uploadBtn: { height: 80, borderWidth: 2, borderRadius: 12, justifyContent: "center", alignItems: "center", gap: 8 },
    uploadText: { fontSize: 14, fontWeight: "600" },
    recoveryBanner: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#FCD34D", backgroundColor: "#FFFBEB", marginTop: 4 },
    recoveryText: { fontSize: 12, color: "#92400E", fontWeight: "600" },
    recoveryIdText: { fontSize: 11, color: "#78350F", fontWeight: "700" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: "80%" },
    modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
    modalTitle: { fontSize: 18, fontWeight: "800" },
    lookupItem: { paddingVertical: 15, borderBottomWidth: 1 },
    lookupText: { fontSize: 16, fontWeight: "600" },
});
