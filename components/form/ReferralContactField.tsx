import React, { useState, useEffect, useMemo } from "react";
import {
    View,
    Text,
    TouchableOpacity,
    Modal,
    TextInput,
    FlatList,
    ActivityIndicator,
    StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { getContacts } from "@/services/contacts.service";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useFormTheme } from "@/components/form/FormPrimitives";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import {
    buildReferralContactParams,
    resolveReferralContactFilter,
    formatReferralContactName,
    getReferralContactPhone,
    getReferralContactSubtitle,
} from "@/utils/referralContactFilter";

export interface ReferralContactFieldProps {
    subSource: string;
    value?: string | null;
    selectedContact?: any;
    onSelect: (contactId: string | null, contactObj: any | null) => void;
    label?: string;
}

export function ReferralContactField({
    subSource,
    value,
    selectedContact = null,
    onSelect,
    label = "Referred By (Contact)",
}: ReferralContactFieldProps) {
    const { theme } = useTheme();
    const isDark = theme.background === "#0F172A" || theme.background === "#121212";
    const { getLookupValue } = useLookup();
    const ft = useFormTheme();

    const [modalVisible, setModalVisible] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [contacts, setContacts] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [resolvedContact, setResolvedContact] = useState<any>(selectedContact);
    const [retryToken, setRetryToken] = useState(0);

    const filterMeta = useMemo(() => resolveReferralContactFilter(subSource), [subSource]);

    useEffect(() => {
        if (selectedContact && typeof selectedContact === "object") {
            setResolvedContact(selectedContact);
        } else if (!value) {
            setResolvedContact(null);
        }
    }, [selectedContact, value]);

    useEffect(() => {
        if (!modalVisible) return;

        let active = true;
        const timer = setTimeout(async () => {
            setLoading(true);
            setError("");
            try {
                const params = buildReferralContactParams(subSource, {
                    search: searchQuery,
                    limit: 50,
                    page: 1,
                });
                const res: any = await getContacts(params);
                if (!active) return;
                const rows = res?.records || res?.data || [];
                setContacts(Array.isArray(rows) ? rows : []);
            } catch (err: any) {
                if (!active) return;
                setError(err?.message || "Failed to load matching contacts.");
                setContacts([]);
            } finally {
                if (active) setLoading(false);
            }
        }, searchQuery ? 250 : 0);

        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [modalVisible, subSource, searchQuery, retryToken]);

    const displayName = resolvedContact ? formatReferralContactName(resolvedContact, getLookupValue) : "";
    const displayPhone = resolvedContact ? getReferralContactPhone(resolvedContact) : "";
    const displaySubtitle = resolvedContact ? getReferralContactSubtitle(resolvedContact, getLookupValue) : "";

    const handleChoose = (item: any) => {
        const cid = item?._id || item?.id || null;
        setResolvedContact(item);
        setModalVisible(false);
        setSearchQuery("");
        onSelect(cid, item);
    };

    const handleClear = () => {
        setResolvedContact(null);
        setSearchQuery("");
        onSelect(null, null);
    };

    return (
        <View style={styles.wrapper} testID="referral-contact-field">
            <View style={styles.headerRow}>
                <Text style={[styles.label, { color: ft.secondaryText }]}>{label}</Text>
                <View
                    style={[
                        styles.filterBadge,
                        {
                            backgroundColor: isDark ? "rgba(99, 102, 241, 0.18)" : "#EEF2FF",
                            borderColor: isDark ? "rgba(99, 102, 241, 0.35)" : "#C7D2FE",
                        },
                    ]}
                >
                    <Text
                        testID="referral-filter-badge"
                        style={[
                            styles.filterBadgeText,
                            { color: isDark ? "#A5B4FC" : "#4F46E5" },
                        ]}
                    >
                        {filterMeta.subSourceLabel
                            ? `${filterMeta.subSourceLabel} -> ${filterMeta.filterLabel}`
                            : filterMeta.filterLabel}
                    </Text>
                </View>
            </View>

            <TouchableOpacity
                activeOpacity={0.75}
                testID="referral-contact-trigger"
                onPress={() => setModalVisible(true)}
                style={[
                    styles.selector,
                    {
                        backgroundColor: theme.inputBg,
                        borderColor: resolvedContact ? "#6366F1" : theme.border,
                    },
                ]}
            >
                <View style={styles.selectorLeft}>
                    <Ionicons
                        name={resolvedContact ? "person-circle" : "people-outline"}
                        size={20}
                        color={resolvedContact ? "#6366F1" : theme.textMuted}
                    />
                    <View style={{ flex: 1 }}>
                        <Text
                            numberOfLines={1}
                            style={[
                                styles.selectorText,
                                {
                                    color: resolvedContact ? theme.textPrimary : theme.textMuted,
                                },
                            ]}
                        >
                            {resolvedContact
                                ? displayName
                                : `Select ${filterMeta.filterLabel === "All Contacts" ? "Contact" : filterMeta.filterLabel}`}
                        </Text>
                        {resolvedContact && (displayPhone || displaySubtitle) ? (
                            <Text numberOfLines={1} style={[styles.selectorSub, { color: theme.textSecondary }]}>
                                {[displayPhone, displaySubtitle].filter(Boolean).join(" • ")}
                            </Text>
                        ) : null}
                    </View>
                </View>

                <View style={styles.selectorRight}>
                    {resolvedContact || value ? (
                        <TouchableOpacity
                            testID="referral-contact-clear"
                            onPress={handleClear}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                            <Ionicons name="close-circle" size={19} color="#EF4444" />
                        </TouchableOpacity>
                    ) : null}
                    <Ionicons name="chevron-down" size={18} color={theme.textSecondary} />
                </View>
            </TouchableOpacity>

            <Modal
                visible={modalVisible}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setModalVisible(false)}
            >
                <View style={actionSheetStyles.modalOverlay}>
                    <View
                        style={[
                            styles.modalContent,
                            {
                                backgroundColor: ft.pageBg,
                                borderColor: ft.cardBorder,
                                borderWidth: 1,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title={`Select ${filterMeta.filterLabel}`}
                            subtitle={
                                filterMeta.subSourceLabel
                                    ? `Filtered by Sub Source: ${filterMeta.subSourceLabel}`
                                    : "Search CRM contacts"
                            }
                            accentColor={ft.accentBlueSolid}
                            icon="person-add-outline"
                            onClose={() => setModalVisible(false)}
                            accessibilityLabel="Close referral contact picker"
                        />

                        <View style={styles.modalBody}>
                            <TextInput
                                testID="referral-contact-search"
                                style={[
                                    styles.searchInput,
                                    {
                                        backgroundColor: ft.inputBg,
                                        color: ft.primaryText,
                                        borderColor: ft.cardBorder,
                                    },
                                ]}
                                placeholder={`Search ${filterMeta.filterLabel} by name or mobile...`}
                                placeholderTextColor={ft.mutedText}
                                value={searchQuery}
                                onChangeText={setSearchQuery}
                            />

                            {loading ? (
                                <View style={styles.centerBox}>
                                    <ActivityIndicator size="small" color={ft.accentBlueSolid} />
                                    <Text style={[styles.statusText, { color: ft.secondaryText }]}>
                                        Loading {filterMeta.filterLabel}...
                                    </Text>
                                </View>
                            ) : error ? (
                                <View style={styles.centerBox}>
                                    <Text style={[styles.errorText]}>{error}</Text>
                                    <TouchableOpacity
                                        style={styles.retryBtn}
                                        onPress={() => setRetryToken((t) => t + 1)}
                                    >
                                        <Text style={styles.retryBtnText}>Retry</Text>
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <FlatList
                                    data={contacts}
                                    keyExtractor={(item, idx) => String(item?._id || item?.id || idx)}
                                    keyboardShouldPersistTaps="handled"
                                    renderItem={({ item }) => {
                                        const cid = item?._id || item?.id;
                                        const active = (resolvedContact?._id || value) === cid;
                                        const cName = formatReferralContactName(item, getLookupValue);
                                        const cPhone = getReferralContactPhone(item);
                                        const cSub = getReferralContactSubtitle(item, getLookupValue);
                                        return (
                                            <TouchableOpacity
                                                testID={`referral-contact-option-${cid}`}
                                                onPress={() => handleChoose(item)}
                                                style={[
                                                    styles.optionRow,
                                                    { borderBottomColor: ft.cardBorder },
                                                    active && {
                                                        backgroundColor: ft.accentSoft,
                                                        borderRadius: 10,
                                                        paddingHorizontal: 10,
                                                    },
                                                ]}
                                            >
                                                <View style={{ flex: 1 }}>
                                                    <Text
                                                        style={[
                                                            styles.optionName,
                                                            { color: active ? ft.accentBlue : ft.primaryText },
                                                        ]}
                                                    >
                                                        {cName}
                                                    </Text>
                                                    <Text style={[styles.optionSub, { color: ft.secondaryText }]}>
                                                        {[cPhone, cSub].filter(Boolean).join(" • ") || "Contact"}
                                                    </Text>
                                                </View>
                                                {active ? (
                                                    <Ionicons name="checkmark-circle" size={20} color={ft.accentBlueSolid} />
                                                ) : null}
                                            </TouchableOpacity>
                                        );
                                    }}
                                    ListEmptyComponent={
                                        <View style={styles.centerBox}>
                                            <Ionicons name="search-outline" size={40} color={ft.cardBorder} />
                                            <Text style={[styles.statusText, { color: ft.secondaryText }]}>
                                                No contacts found for {filterMeta.filterLabel}
                                            </Text>
                                        </View>
                                    }
                                />
                            )}
                        </View>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        marginBottom: 16,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 7,
        gap: 8,
        flexWrap: "wrap",
    },
    label: {
        fontSize: 12.5,
        fontWeight: "700",
        marginLeft: 2,
    },
    filterBadge: {
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
    },
    filterBadgeText: {
        fontSize: 11,
        fontWeight: "700",
    },
    selector: {
        minHeight: 50,
        borderRadius: 14,
        borderWidth: 1.5,
        paddingHorizontal: 14,
        paddingVertical: 8,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
    },
    selectorLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        flex: 1,
    },
    selectorText: {
        fontSize: 14.5,
        fontWeight: "600",
    },
    selectorSub: {
        fontSize: 12,
        marginTop: 2,
    },
    selectorRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    modalContent: {
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        height: "75%",
        overflow: "hidden",
    },
    modalBody: {
        flex: 1,
        paddingHorizontal: 18,
        paddingTop: 14,
        paddingBottom: 18,
    },
    searchInput: {
        height: 46,
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 14,
        fontSize: 14.5,
        fontWeight: "600",
        marginBottom: 12,
    },
    optionRow: {
        paddingVertical: 13,
        borderBottomWidth: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
    },
    optionName: {
        fontSize: 15,
        fontWeight: "700",
    },
    optionSub: {
        fontSize: 12.5,
        marginTop: 2,
    },
    centerBox: {
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: 40,
        gap: 10,
    },
    statusText: {
        fontSize: 13.5,
        fontWeight: "600",
        textAlign: "center",
    },
    errorText: {
        fontSize: 13.5,
        fontWeight: "600",
        color: "#EF4444",
        textAlign: "center",
    },
    retryBtn: {
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "#EF4444",
    },
    retryBtnText: {
        color: "#EF4444",
        fontSize: 13,
        fontWeight: "700",
    },
});
