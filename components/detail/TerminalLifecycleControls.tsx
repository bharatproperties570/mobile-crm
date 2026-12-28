import React, { useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TouchableOpacity,
    TextInput,
    ScrollView,
    ActivityIndicator,
    Switch,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";

export interface ClosingDetailsSnapshot {
    isClosed?: boolean;
    closingDate?: string;
    lostAt?: string;
    lostDate?: string;
    lossReasons?: string[];
    lostReason?: string;
    competitorName?: string;
    lostPrice?: number;
    remarks?: string;
    revivedAt?: string;
    revivalCount?: number;
    revivalReason?: string;
}

const LEAD_LOSS_REASONS = [
    "Lost Interest",
    "Bought Elsewhere",
    "High Price / Over Budget",
    "No Response",
    "Not Qualified",
    "Location Mismatch",
    "Other",
];

const DEAL_LOSS_REASONS = [
    "Price Mismatch",
    "Location Issue",
    "Lost to Competitor",
    "Budget Constraints",
    "Regulatory Issues",
    "Delayed Decision",
];

export function isManagerOrAdminUser(user: any): boolean {
    if (!user) return false;
    if (user.isAdmin === true || user.isSuperAdmin === true) return true;
    const roleName = String(user.role?.name || user.role || "").trim().toLowerCase();
    return [
        "super admin",
        "superadmin",
        "admin",
        "manager",
        "team manager",
        "team lead",
        "sales manager",
    ].includes(roleName);
}

export function isEntityLost(entity: any, stageLabel?: string): boolean {
    if (entity?.closingDetails?.isClosed === true) {
        const s = String(stageLabel || "").toLowerCase();
        if (!s || /lost|cancel|unqualified|junk/.test(s)) return true;
    }
    const norm = String(stageLabel || entity?.stage?.lookup_value || entity?.stage || "")
        .trim()
        .toLowerCase();
    return /lost|unqualified|junk/.test(norm) || norm === "cancelled";
}

export function LossSummaryCard({
    closingDetails,
    stageLabel,
    entityType,
}: {
    closingDetails?: ClosingDetailsSnapshot | null;
    stageLabel?: string;
    entityType: "Lead" | "Deal";
}) {
    const { theme, isDarkMode } = useTheme();
    const normStage = String(stageLabel || "").toLowerCase();
    const isLost = closingDetails?.isClosed === true || /lost|cancel|unqualified|junk/.test(normStage);
    if (!isLost) return null;

    const reasons =
        closingDetails?.lossReasons && closingDetails.lossReasons.length > 0
            ? closingDetails.lossReasons
            : closingDetails?.lostReason
              ? [closingDetails.lostReason]
              : ["Not Specified"];

    const lostDateVal = closingDetails?.lostDate || closingDetails?.lostAt || closingDetails?.closingDate;
    const formattedDate = lostDateVal
        ? new Date(lostDateVal).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
        : null;

    return (
        <View
            style={[
                styles.summaryCard,
                {
                    backgroundColor: isDarkMode ? "rgba(239, 68, 68, 0.1)" : "#FEF2F2",
                    borderColor: isDarkMode ? "rgba(239, 68, 68, 0.35)" : "#FECACA",
                },
            ]}
        >
            <View style={styles.summaryHeader}>
                <View style={styles.summaryTitleWrap}>
                    <Ionicons name="warning-outline" size={16} color="#EF4444" />
                    <Text style={styles.summaryTitle}>{entityType} Loss Analysis</Text>
                </View>
                <View style={styles.lostBadge}>
                    <Text style={styles.lostBadgeText}>CLOSED LOST</Text>
                </View>
            </View>

            <View style={styles.chipsWrap}>
                {reasons.map((r, i) => (
                    <View
                        key={`${r}-${i}`}
                        style={[
                            styles.reasonDisplayChip,
                            {
                                backgroundColor: isDarkMode ? "rgba(15, 23, 42, 0.6)" : "#FFFFFF",
                                borderColor: isDarkMode ? "rgba(239, 68, 68, 0.4)" : "#FCA5A5",
                            },
                        ]}
                    >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: isDarkMode ? "#FCA5A5" : "#991B1B" }}>
                            {r}
                        </Text>
                    </View>
                ))}
            </View>

            <View style={styles.metaGrid}>
                {closingDetails?.competitorName ? (
                    <View style={styles.metaCell}>
                        <Text style={styles.metaLabel}>COMPETITOR</Text>
                        <Text style={[styles.metaValue, { color: theme.text }]}>
                            {closingDetails.competitorName}
                        </Text>
                    </View>
                ) : null}
                {closingDetails?.lostPrice ? (
                    <View style={styles.metaCell}>
                        <Text style={styles.metaLabel}>MARKET PRICE</Text>
                        <Text style={[styles.metaValue, { color: theme.text }]}>
                            ₹{Number(closingDetails.lostPrice).toLocaleString("en-IN")}
                        </Text>
                    </View>
                ) : null}
                {formattedDate ? (
                    <View style={styles.metaCell}>
                        <Text style={styles.metaLabel}>CLOSED ON</Text>
                        <Text style={[styles.metaValue, { color: theme.text }]}>{formattedDate}</Text>
                    </View>
                ) : null}
                {Number(closingDetails?.revivalCount || 0) > 0 ? (
                    <View style={styles.metaCell}>
                        <Text style={styles.metaLabel}>PREVIOUSLY REVIVED</Text>
                        <Text style={[styles.metaValue, { color: "#059669" }]}>
                            {closingDetails?.revivalCount}x
                        </Text>
                    </View>
                ) : null}
            </View>

            {closingDetails?.remarks ? (
                <View
                    style={[
                        styles.remarksBox,
                        {
                            backgroundColor: isDarkMode ? "rgba(15, 23, 42, 0.45)" : "#FFFFFF",
                            borderColor: isDarkMode ? "rgba(255,255,255,0.08)" : "#FEE2E2",
                        },
                    ]}
                >
                    <Text style={{ fontSize: 12.5, lineHeight: 18, color: theme.textSecondary }}>
                        {closingDetails.remarks}
                    </Text>
                </View>
            ) : null}
        </View>
    );
}

export function TerminalClosureModal({
    visible,
    entityType,
    entityLabel,
    submitting,
    onClose,
    onSubmit,
}: {
    visible: boolean;
    entityType: "Lead" | "Deal";
    entityLabel?: string;
    submitting: boolean;
    onClose: () => void;
    onSubmit: (payload: {
        lossReasons: string[];
        competitorName?: string;
        lostPrice?: number;
        remarks?: string;
        cascadeDeals?: boolean;
    }) => void;
}) {
    const { theme, isDarkMode } = useTheme();
    const presets = entityType === "Lead" ? LEAD_LOSS_REASONS : DEAL_LOSS_REASONS;
    const [selectedReasons, setSelectedReasons] = useState<string[]>([]);
    const [competitorName, setCompetitorName] = useState("");
    const [lostPrice, setLostPrice] = useState("");
    const [remarks, setRemarks] = useState("");
    const [cascadeDeals, setCascadeDeals] = useState(false);

    const toggleReason = (reason: string) => {
        setSelectedReasons((prev) =>
            prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
        );
    };

    const handleConfirm = () => {
        if (selectedReasons.length === 0 && !remarks.trim()) {
            return;
        }
        const parsedPrice = lostPrice.trim() ? Number(lostPrice.replace(/[^0-9.]/g, "")) : undefined;
        onSubmit({
            lossReasons: selectedReasons.length > 0 ? selectedReasons : [remarks.trim()],
            ...(competitorName.trim() ? { competitorName: competitorName.trim() } : {}),
            ...(parsedPrice && !Number.isNaN(parsedPrice) ? { lostPrice: parsedPrice } : {}),
            ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
            ...(entityType === "Lead" ? { cascadeDeals } : {}),
        });
    };

    const canSubmit = selectedReasons.length > 0 || remarks.trim().length > 0;

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.sheetHeader}>
                        <View style={styles.summaryTitleWrap}>
                            <Ionicons name="close-circle" size={20} color="#EF4444" />
                            <Text style={[styles.sheetTitle, { color: theme.text }]}>
                                Mark {entityType} as Lost
                            </Text>
                        </View>
                        <TouchableOpacity onPress={onClose} disabled={submitting}>
                            <Ionicons name="close" size={22} color={theme.textLight} />
                        </TouchableOpacity>
                    </View>

                    {entityLabel ? (
                        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                            {entityLabel} — Pending follow-ups, tour links, and sequences will stop automatically.
                        </Text>
                    ) : null}

                    <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 430 }}>
                        <Text style={[styles.fieldLabel, { color: theme.textLight }]}>
                            PRIMARY LOSS REASONS *
                        </Text>
                        <View style={styles.chipsWrap}>
                            {presets.map((reason) => {
                                const active = selectedReasons.includes(reason);
                                return (
                                    <TouchableOpacity
                                        key={reason}
                                        onPress={() => toggleReason(reason)}
                                        style={[
                                            styles.selectChip,
                                            {
                                                backgroundColor: active
                                                    ? "#EF4444"
                                                    : isDarkMode
                                                      ? "rgba(255,255,255,0.05)"
                                                      : "#F8FAFC",
                                                borderColor: active ? "#EF4444" : theme.border,
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={{
                                                fontSize: 12.5,
                                                fontWeight: "700",
                                                color: active ? "#FFFFFF" : theme.text,
                                            }}
                                        >
                                            {reason}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Text style={[styles.fieldLabel, { color: theme.textLight, marginTop: 14 }]}>
                            COMPETITOR / BOUGHT FROM (OPTIONAL)
                        </Text>
                        <TextInput
                            value={competitorName}
                            onChangeText={setCompetitorName}
                            placeholder="e.g., Bought via another broker / project"
                            placeholderTextColor={theme.textLight}
                            style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: isDarkMode ? "rgba(255,255,255,0.03)" : "#FFFFFF" }]}
                        />

                        <Text style={[styles.fieldLabel, { color: theme.textLight, marginTop: 12 }]}>
                            LOST MARKET PRICE ₹ (OPTIONAL)
                        </Text>
                        <TextInput
                            value={lostPrice}
                            onChangeText={setLostPrice}
                            keyboardType="numeric"
                            placeholder="e.g., 12500000"
                            placeholderTextColor={theme.textLight}
                            style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: isDarkMode ? "rgba(255,255,255,0.03)" : "#FFFFFF" }]}
                        />

                        <Text style={[styles.fieldLabel, { color: theme.textLight, marginTop: 12 }]}>
                            CLOSURE REMARKS
                        </Text>
                        <TextInput
                            value={remarks}
                            onChangeText={setRemarks}
                            multiline
                            numberOfLines={3}
                            placeholder="Detailed reason or client feedback..."
                            placeholderTextColor={theme.textLight}
                            style={[
                                styles.input,
                                styles.textArea,
                                {
                                    color: theme.text,
                                    borderColor: theme.border,
                                    backgroundColor: isDarkMode ? "rgba(255,255,255,0.03)" : "#FFFFFF",
                                },
                            ]}
                        />

                        {entityType === "Lead" ? (
                            <View
                                style={[
                                    styles.cascadeRow,
                                    {
                                        borderColor: isDarkMode ? "rgba(239,68,68,0.3)" : "#FECACA",
                                        backgroundColor: isDarkMode ? "rgba(239,68,68,0.08)" : "#FEF2F2",
                                    },
                                ]}
                            >
                                <View style={{ flex: 1, paddingRight: 10 }}>
                                    <Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }}>
                                        Close linked active deals too
                                    </Text>
                                    <Text style={{ fontSize: 11.5, color: theme.textSecondary, marginTop: 2 }}>
                                        Marks active deals Closed Lost & unlocks units
                                    </Text>
                                </View>
                                <Switch
                                    value={cascadeDeals}
                                    onValueChange={setCascadeDeals}
                                    trackColor={{ false: "#CBD5E1", true: "#EF4444" }}
                                    thumbColor="#FFFFFF"
                                />
                            </View>
                        ) : null}
                    </ScrollView>

                    <View style={styles.footerBtns}>
                        <TouchableOpacity
                            onPress={onClose}
                            disabled={submitting}
                            style={[styles.cancelBtn, { borderColor: theme.border }]}
                        >
                            <Text style={{ fontWeight: "700", color: theme.text }}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={handleConfirm}
                            disabled={!canSubmit || submitting}
                            style={[
                                styles.confirmLostBtn,
                                { opacity: !canSubmit || submitting ? 0.55 : 1 },
                            ]}
                        >
                            {submitting ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>Confirm Lost</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

export function RevivalPromptModal({
    visible,
    entityType,
    submitting,
    onClose,
    onSubmit,
}: {
    visible: boolean;
    entityType: "Lead" | "Deal";
    submitting: boolean;
    onClose: () => void;
    onSubmit: (reason: string) => void;
}) {
    const { theme, isDarkMode } = useTheme();
    const [reason, setReason] = useState("");

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.overlayCentered}>
                <View style={[styles.dialog, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.summaryTitleWrap}>
                        <Ionicons name="refresh-circle" size={22} color="#10B981" />
                        <Text style={[styles.sheetTitle, { color: theme.text }]}>
                            Revive {entityType}
                        </Text>
                    </View>
                    <Text style={[styles.subtitle, { color: theme.textSecondary, marginTop: 6 }]}>
                        {entityType === "Lead"
                            ? "Moves lead back to Incoming, records revival audit, and clears closed lock."
                            : "Moves deal back to Open, validates unit availability, and increments revival count."}
                    </Text>

                    <TextInput
                        value={reason}
                        onChangeText={setReason}
                        placeholder="Reason for revival (e.g., Client called back)"
                        placeholderTextColor={theme.textLight}
                        style={[
                            styles.input,
                            {
                                marginTop: 10,
                                color: theme.text,
                                borderColor: theme.border,
                                backgroundColor: isDarkMode ? "rgba(255,255,255,0.03)" : "#FFFFFF",
                            },
                        ]}
                    />

                    <View style={styles.footerBtns}>
                        <TouchableOpacity
                            onPress={onClose}
                            disabled={submitting}
                            style={[styles.cancelBtn, { borderColor: theme.border }]}
                        >
                            <Text style={{ fontWeight: "700", color: theme.text }}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => onSubmit(reason.trim() || `${entityType} revived from Mobile CRM`)}
                            disabled={submitting}
                            style={[styles.confirmReviveBtn, { opacity: submitting ? 0.6 : 1 }]}
                        >
                            {submitting ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                                <Text style={{ fontWeight: "800", color: "#FFFFFF" }}>Confirm Revival</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    summaryCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
        marginBottom: 12,
    },
    summaryHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 10,
    },
    summaryTitleWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    summaryTitle: {
        fontSize: 13,
        fontWeight: "800",
        color: "#EF4444",
        textTransform: "uppercase",
        letterSpacing: 0.4,
    },
    lostBadge: {
        backgroundColor: "#EF4444",
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    lostBadgeText: {
        color: "#FFFFFF",
        fontSize: 10,
        fontWeight: "900",
    },
    chipsWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    reasonDisplayChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    metaGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 14,
        marginTop: 12,
    },
    metaCell: {},
    metaLabel: {
        fontSize: 10,
        fontWeight: "800",
        color: "#94A3B8",
        marginBottom: 2,
    },
    metaValue: {
        fontSize: 13,
        fontWeight: "700",
    },
    remarksBox: {
        marginTop: 10,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "flex-end",
    },
    overlayCentered: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "center",
        paddingHorizontal: 20,
    },
    sheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderWidth: 1,
        padding: 20,
        paddingBottom: 28,
    },
    dialog: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 20,
    },
    sheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 8,
    },
    sheetTitle: {
        fontSize: 17,
        fontWeight: "800",
    },
    subtitle: {
        fontSize: 12.5,
        lineHeight: 18,
        marginBottom: 12,
    },
    fieldLabel: {
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 0.4,
        marginBottom: 8,
    },
    selectChip: {
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 9,
        borderWidth: 1,
    },
    input: {
        borderWidth: 1,
        borderRadius: 11,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 13.5,
    },
    textArea: {
        minHeight: 74,
        textAlignVertical: "top",
    },
    cascadeRow: {
        marginTop: 14,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: "row",
        alignItems: "center",
    },
    footerBtns: {
        flexDirection: "row",
        gap: 10,
        marginTop: 18,
    },
    cancelBtn: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
    },
    confirmLostBtn: {
        flex: 1.4,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: "#EF4444",
        alignItems: "center",
    },
    confirmReviveBtn: {
        flex: 1.4,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: "#10B981",
        alignItems: "center",
    },
});
