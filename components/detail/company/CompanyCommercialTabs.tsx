import React, { useState } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Linking,
    Alert,
    Modal,
    TextInput,
    ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useTheme } from "@/context/ThemeContext";
import { DetailCard, DetailEmptyBox, DetailInfoRow, DetailSectionHeader } from "@/components/detail/DetailPrimitives";
import {
    addCompanyDocument,
    removeCompanyDocument,
    uploadCompanyDocumentFile,
    type CompanyDocument,
} from "@/services/companies.service";
import { formatCurrency, lv } from "./companyFormatters";

const DOC_TYPES = ["MOU", "RERA", "PAN", "GST", "Agreement", "KYC", "Other"];

export function CompanyCommercialVaultTab({
    company,
    commercial,
    documents,
    canEdit,
    onEditAgreement,
    onDocumentsChanged,
}: {
    company: any;
    commercial?: any;
    documents: CompanyDocument[];
    canEdit: boolean;
    onEditAgreement: () => void;
    onDocumentsChanged: (nextDocs: CompanyDocument[]) => void;
}) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";

    const [uploadModalOpen, setUploadModalOpen] = useState(false);
    const [docName, setDocName] = useState("");
    const [docType, setDocType] = useState("MOU");
    const [docNumber, setDocNumber] = useState("");
    const [pickedAsset, setPickedAsset] = useState<any>(null);
    const [uploading, setUploading] = useState(false);

    const creditLimit = Number(commercial?.creditLimit ?? company?.creditLimit) || 0;
    const outstanding = Number(commercial?.outstandingAmount ?? company?.outstandingAmount) || 0;
    const utilizationPct =
        creditLimit > 0
            ? Math.min(100, Math.round((outstanding / creditLimit) * 100))
            : Number(commercial?.creditUtilizationPct) || 0;
    const partnerScore = Number(commercial?.partnerScore ?? company?.partnerScore ?? 50);
    const agreement = commercial?.agreementDetails || company?.agreementDetails || {};
    const slabs = Array.isArray(company?.incentiveSlabs) && company.incentiveSlabs.length > 0
        ? company.incentiveSlabs
        : Array.isArray(agreement?.commissionSlabs)
          ? agreement.commissionSlabs
          : [];
    const validUntilStr = agreement?.validUntil || agreement?.endDate;

    const handlePickFile = async () => {
        try {
            const res = await DocumentPicker.getDocumentAsync({
                type: ["application/pdf", "image/*", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
                copyToCacheDirectory: true,
            });
            if (!res.canceled && res.assets?.[0]) {
                const asset = res.assets[0];
                setPickedAsset(asset);
                if (!docName.trim() && asset.name) {
                    setDocName(asset.name.replace(/\.[^.]+$/, ""));
                }
            }
        } catch {
            Alert.alert("Picker Error", "Unable to open file picker.");
        }
    };

    const handleSaveDocument = async () => {
        if (!docName.trim()) {
            Alert.alert("Required", "Please enter a document name.");
            return;
        }
        if (!pickedAsset?.uri) {
            Alert.alert("Required", "Please select a document file to upload.");
            return;
        }
        setUploading(true);
        try {
            const url = await uploadCompanyDocumentFile(pickedAsset);
            const res = await addCompanyDocument(String(company._id), {
                name: docName.trim(),
                type: docType,
                documentNumber: docNumber.trim() || undefined,
                url,
            });
            const nextDocs = res?.data?.documents || res?.data || [...documents, { name: docName.trim(), type: docType, url }];
            onDocumentsChanged(Array.isArray(nextDocs) ? nextDocs : documents);
            setUploadModalOpen(false);
            setDocName("");
            setDocNumber("");
            setPickedAsset(null);
        } catch (err: any) {
            Alert.alert("Upload Failed", err?.response?.data?.error || err?.message || "Could not upload document.");
        } finally {
            setUploading(false);
        }
    };

    const handleDeleteDocument = (doc: CompanyDocument, idx: number) => {
        const docId = doc._id || doc.id;
        if (!docId) return;
        Alert.alert("Remove Document", `Remove "${doc.name}" from this company vault?`, [
            { text: "Cancel", style: "cancel" },
            {
                text: "Remove",
                style: "destructive",
                onPress: async () => {
                    try {
                        const res = await removeCompanyDocument(String(company._id), String(docId));
                        const nextDocs =
                            res?.data?.documents ||
                            documents.filter((item, itemIdx) => String(item._id || item.id || itemIdx) !== String(docId || idx));
                        onDocumentsChanged(Array.isArray(nextDocs) ? nextDocs : []);
                    } catch (err: any) {
                        Alert.alert("Error", err?.response?.data?.error || "Failed to remove document.");
                    }
                },
            },
        ]);
    };

    return (
        <>
            <DetailCard>
                <DetailSectionHeader
                    title="Partner Terms & Commission"
                    icon="briefcase-outline"
                    color="#0EA5E9"
                    rightElement={
                        canEdit ? (
                            <TouchableOpacity style={styles.pillAction} onPress={onEditAgreement} activeOpacity={0.75}>
                                <Text style={styles.pillActionText}>Edit Terms</Text>
                            </TouchableOpacity>
                        ) : undefined
                    }
                />
                <DetailInfoRow
                    label="Agreement Status"
                    value={commercial?.commissionAgreementStatus || company?.commissionAgreementStatus || "Not Started"}
                    icon="document-text-outline"
                    iconColor="#2563EB"
                    accent
                />
                <DetailInfoRow label="Agreement Type" value={agreement?.agreementType} icon="briefcase-outline" iconColor="#0EA5E9" />
                <DetailInfoRow label="Standard Commission" value={agreement?.standardCommission} icon="cash-outline" iconColor="#10B981" accent />
                <DetailInfoRow label="Agreement No" value={agreement?.agreementNumber} icon="barcode-outline" iconColor="#6366F1" />
                <DetailInfoRow
                    label="Valid Until / Dates"
                    value={
                        agreement?.startDate || validUntilStr
                            ? agreement?.startDate
                                ? `${String(agreement.startDate).slice(0, 10)} → ${validUntilStr ? String(validUntilStr).slice(0, 10) : "—"}`
                                : String(validUntilStr).slice(0, 10)
                            : undefined
                    }
                    icon="calendar-outline"
                    iconColor="#0891B2"
                />
                <DetailInfoRow label="Payment Terms" value={agreement?.paymentTerms || agreement?.terms} icon="time-outline" iconColor="#D97706" />
                <DetailInfoRow label="Partner Health Score" value={`${partnerScore}/100`} icon="pulse-outline" iconColor="#10B981" accent />

                {/* Credit Utilization Meter */}
                <View style={[styles.meterBox, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}>
                    <View style={styles.meterHeader}>
                        <Text style={[styles.meterLabel, { color: theme.textSecondary }]}>Credit Utilization</Text>
                        <Text style={[styles.meterValue, { color: theme.text }]}>
                            {formatCurrency(outstanding)} / {formatCurrency(creditLimit)} ({utilizationPct}%)
                        </Text>
                    </View>
                    <View style={[styles.meterTrack, { backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#E2E8F0" }]}>
                        <View
                            style={[
                                styles.meterFill,
                                {
                                    width: `${utilizationPct}%`,
                                    backgroundColor: utilizationPct >= 85 ? "#EF4444" : utilizationPct >= 60 ? "#F59E0B" : "#10B981",
                                },
                            ]}
                        />
                    </View>
                </View>

                {slabs.length > 0 && (
                    <View style={{ marginTop: 12, gap: 6 }}>
                        <Text style={[styles.subHeading, { color: theme.textSecondary }]}>Commission Slabs</Text>
                        {slabs.map((slab: any, idx: number) => (
                            <View
                                key={idx}
                                style={[styles.slabRow, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}
                            >
                                <Text style={[styles.slabLabel, { color: theme.text }]}>
                                    {slab.slabName || slab.label || slab.tier || `Slab ${idx + 1}`}
                                </Text>
                                <Text style={styles.slabRate}>
                                    {slab.kicker !== undefined && slab.kicker !== null
                                        ? `+${slab.kicker}%`
                                        : slab.ratePercent
                                          ? `${slab.ratePercent}%`
                                          : slab.percentage
                                            ? `${slab.percentage}%`
                                            : formatCurrency(slab.flatAmount)}
                                </Text>
                            </View>
                        ))}
                    </View>
                )}
            </DetailCard>

            <DetailCard>
                <DetailSectionHeader
                    title="KYC & Agreement Vault"
                    icon="folder-open-outline"
                    color="#F59E0B"
                    count={documents.length}
                    rightElement={
                        canEdit ? (
                            <TouchableOpacity
                                style={[styles.pillAction, { backgroundColor: "#F59E0B18" }]}
                                onPress={() => setUploadModalOpen(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Upload KYC document"
                            >
                                <Text style={[styles.pillActionText, { color: "#D97706" }]}>+ Upload Doc</Text>
                            </TouchableOpacity>
                        ) : undefined
                    }
                />
                {documents.length === 0 ? (
                    <DetailEmptyBox icon="folder-open-outline" message="No KYC or agreement documents attached yet." />
                ) : (
                    documents.map((doc, idx) => (
                        <TouchableOpacity
                            key={doc._id || doc.id || idx}
                            style={[styles.docCard, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}
                            onPress={() => doc.url && Linking.openURL(doc.url).catch(() => Alert.alert("Error", "Unable to open document."))}
                            activeOpacity={0.75}
                        >
                            <View style={styles.docLeft}>
                                <View style={[styles.docIcon, { backgroundColor: "#2563EB15" }]}>
                                    <Ionicons name="document-text-outline" size={18} color="#2563EB" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.docTitle, { color: theme.text }]} numberOfLines={1}>
                                        {doc.name}
                                    </Text>
                                    <Text style={[styles.docMeta, { color: theme.textSecondary }]}>
                                        {[doc.type || "Document", doc.documentNumber].filter(Boolean).join(" · ")}
                                    </Text>
                                </View>
                            </View>
                            {canEdit && (doc._id || doc.id) ? (
                                <TouchableOpacity
                                    onPress={() => handleDeleteDocument(doc, idx)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Delete ${doc.name}`}
                                    style={{ padding: 6 }}
                                >
                                    <Ionicons name="trash-outline" size={17} color="#EF4444" />
                                </TouchableOpacity>
                            ) : (
                                <Ionicons name="open-outline" size={16} color={theme.textLight} />
                            )}
                        </TouchableOpacity>
                    ))
                )}
            </DetailCard>

            <Modal visible={uploadModalOpen} transparent animationType="slide" onRequestClose={() => setUploadModalOpen(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: isDark ? theme.card : "#FFFFFF", borderColor: theme.border }]}>
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>Upload Company Document</Text>
                            <TouchableOpacity onPress={() => setUploadModalOpen(false)}>
                                <Ionicons name="close" size={22} color={theme.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>Document Type</Text>
                        <View style={styles.typeRow}>
                            {DOC_TYPES.map((t) => (
                                <TouchableOpacity
                                    key={t}
                                    style={[
                                        styles.typeChip,
                                        { borderColor: docType === t ? "#2563EB" : theme.border, backgroundColor: docType === t ? "#2563EB15" : "transparent" },
                                    ]}
                                    onPress={() => setDocType(t)}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: "700", color: docType === t ? "#2563EB" : theme.textSecondary }}>{t}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>Document Title *</Text>
                        <TextInput
                            value={docName}
                            onChangeText={setDocName}
                            placeholder="e.g. Signed Channel Partner MOU"
                            placeholderTextColor={theme.textLight}
                            style={[styles.textInput, { color: theme.text, borderColor: theme.border }]}
                        />

                        <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>Document Number (Optional)</Text>
                        <TextInput
                            value={docNumber}
                            onChangeText={setDocNumber}
                            placeholder="MOU-2026-04 / PAN / RERA"
                            placeholderTextColor={theme.textLight}
                            style={[styles.textInput, { color: theme.text, borderColor: theme.border }]}
                        />

                        <TouchableOpacity style={[styles.pickBtn, { borderColor: theme.border }]} onPress={handlePickFile}>
                            <Ionicons name="cloud-upload-outline" size={18} color="#2563EB" />
                            <Text style={[styles.pickBtnText, { color: theme.text }]} numberOfLines={1}>
                                {pickedAsset?.name ? `Selected: ${pickedAsset.name}` : "Choose PDF / Image File"}
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.submitBtn, uploading && { opacity: 0.6 }]}
                            onPress={handleSaveDocument}
                            disabled={uploading}
                        >
                            {uploading ? (
                                <ActivityIndicator color="#FFFFFF" size="small" />
                            ) : (
                                <Text style={styles.submitBtnText}>Save to Vault</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </>
    );
}

export function CompanyLeadsAndBookingsTabs({
    mode,
    items,
    getLookupValue,
    onOpenLead,
    onOpenBooking,
}: {
    mode: "leads" | "bookings";
    items: any[];
    getLookupValue?: (type: string, val: any) => string;
    onOpenLead: (id: string) => void;
    onOpenBooking: (id: string) => void;
}) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";

    if (mode === "leads") {
        return (
            <DetailCard>
                <DetailSectionHeader title="Associated Leads" icon="flame-outline" color="#F59E0B" count={items.length} />
                {items.length === 0 ? (
                    <DetailEmptyBox icon="flame-outline" message="No leads linked to this company yet." />
                ) : (
                    items.map((lead, idx) => {
                        const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim() || lead.name || "Lead";
                        const stage = lv(lead.stage || lead.status, "Stage", getLookupValue);
                        return (
                            <TouchableOpacity
                                key={lead._id || idx}
                                style={[styles.listCard, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}
                                onPress={() => lead._id && onOpenLead(String(lead._id))}
                            >
                                <View style={styles.rowBetween}>
                                    <Text style={[styles.listTitle, { color: theme.text }]}>{leadName}</Text>
                                    <View style={[styles.pill, { backgroundColor: "#F59E0B18" }]}>
                                        <Text style={[styles.pillText, { color: "#D97706" }]}>{stage !== "—" ? stage.toUpperCase() : "LEAD"}</Text>
                                    </View>
                                </View>
                                <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                                    {[lead.mobile || lead.phone, lv(lead.requirement || lead.requirementType, "RequirementType", getLookupValue)]
                                        .filter((x) => x && x !== "—")
                                        .join(" · ") || "Requirement"}
                                </Text>
                            </TouchableOpacity>
                        );
                    })
                )}
            </DetailCard>
        );
    }

    return (
        <DetailCard>
            <DetailSectionHeader title="Company Bookings" icon="receipt-outline" color="#10B981" count={items.length} />
            {items.length === 0 ? (
                <DetailEmptyBox icon="receipt-outline" message="No bookings linked to this company yet." />
            ) : (
                items.map((booking, idx) => {
                    const statusText = lv(booking.status || "Booked", "BookingStatus", getLookupValue);
                    return (
                        <TouchableOpacity
                            key={booking._id || idx}
                            style={[styles.listCard, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}
                            onPress={() => booking._id && onOpenBooking(String(booking._id))}
                        >
                            <View style={styles.rowBetween}>
                                <Text style={[styles.listTitle, { color: theme.text }]}>
                                    {booking.applicationNo || booking.bookingNumber || `Booking #${String(booking._id || "").slice(-6).toUpperCase()}`}
                                </Text>
                                <View style={[styles.pill, { backgroundColor: "#10B98118" }]}>
                                    <Text style={[styles.pillText, { color: "#059669" }]}>{statusText.toUpperCase()}</Text>
                                </View>
                            </View>
                            <Text style={[styles.listSub, { color: theme.textSecondary }]}>
                                {[lv(booking.project?.name || booking.projectName, "Any", getLookupValue), (booking.unitNumber || booking.unitNo) ? `Unit ${booking.unitNumber || booking.unitNo}` : ""]
                                    .filter((x) => x && x !== "—")
                                    .join(" · ") || "Booking"}
                            </Text>
                            <Text style={[styles.priceText, { color: isDark ? "#34D399" : "#059669" }]}>
                                {formatCurrency(booking.totalDealAmount || booking.totalDealValue || booking.bookingAmount || booking.amount)}
                            </Text>
                        </TouchableOpacity>
                    );
                })
            )}
        </DetailCard>
    );
}

const styles = StyleSheet.create({
    pillAction: { backgroundColor: "#2563EB15", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
    pillActionText: { color: "#2563EB", fontSize: 11.5, fontWeight: "700" },
    meterBox: { marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1, gap: 8 },
    meterHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    meterLabel: { fontSize: 12, fontWeight: "700" },
    meterValue: { fontSize: 12, fontWeight: "800" },
    meterTrack: { height: 7, borderRadius: 999, overflow: "hidden" },
    meterFill: { height: "100%", borderRadius: 999 },
    subHeading: { fontSize: 11.5, fontWeight: "700", textTransform: "uppercase" },
    slabRow: { flexDirection: "row", justifyContent: "space-between", padding: 10, borderRadius: 10, borderWidth: 1 },
    slabLabel: { fontSize: 13, fontWeight: "600" },
    slabRate: { fontSize: 13, fontWeight: "800", color: "#059669" },
    docCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
    docLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
    docIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    docTitle: { fontSize: 13.5, fontWeight: "700" },
    docMeta: { fontSize: 11.5, fontWeight: "500", marginTop: 2 },
    listCard: { padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 10 },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
    listTitle: { fontSize: 14.5, fontWeight: "800" },
    listSub: { fontSize: 12.5, fontWeight: "600", marginBottom: 4 },
    priceText: { fontSize: 14.5, fontWeight: "800" },
    pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
    pillText: { fontSize: 10, fontWeight: "800" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "flex-end" },
    modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: 18, paddingBottom: 32 },
    modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    modalTitle: { fontSize: 16, fontWeight: "800" },
    inputLabel: { fontSize: 12, fontWeight: "700", marginBottom: 6, marginTop: 8 },
    typeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 },
    typeChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
    textInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontWeight: "600" },
    pickBtn: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderStyle: "dashed", borderRadius: 12, padding: 13, marginTop: 14 },
    pickBtnText: { fontSize: 13.5, fontWeight: "700", flex: 1 },
    submitBtn: { backgroundColor: "#2563EB", borderRadius: 12, padding: 14, alignItems: "center", marginTop: 16 },
    submitBtnText: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },
});
