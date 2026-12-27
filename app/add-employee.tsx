import React, { useState, useEffect, useRef, useCallback } from "react";
import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, SafeAreaView,
    Animated, Pressable, FlatList
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import api from "@/services/api";
import { useTheme, SPACING } from "@/context/ThemeContext";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormSectionHeader, FormField, FormSelectButton, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

const SectionHeader = FormSectionHeader;
const Field = FormField;
const SelectButton = FormSelectButton;

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function AddEmployeeScreen() {
    const { companyId } = useLocalSearchParams<{ companyId: string }>();
    const router = useRouter();
    const ft = useFormTheme();
    const { theme } = useTheme();

    const [saving, setSaving] = useState(false);
    const [searching, setSearching] = useState(false);
    const [contactSearch, setContactSearch] = useState("");
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [selectedContact, setSelectedContact] = useState<any>(null);

    // Professional Details
    const [lookups, setLookups] = useState<any[]>([]);
    const [categories, setCategories] = useState<any[]>([]);
    const [subCategories, setSubCategories] = useState<any[]>([]);
    const [designations, setDesignations] = useState<any[]>([]);

    const [form, setForm] = useState({
        professionCategory: "",
        professionSubCategory: "",
        designation: ""
    });

    useEffect(() => {
        const loadLookups = async () => {
            try {
                const res = await api.get("/lookups", {
                    params: {
                        lookup_type: "ProfessionalCategory,ProfessionalSubCategory,ProfessionalDesignation",
                        limit: 2000
                    }
                });
                const all = res.data?.data || [];
                setLookups(all);

                setCategories(all.filter((l: any) => l.lookup_type === 'ProfessionalCategory').map((l: any) => ({ label: l.lookup_value, value: l._id })));
                setDesignations(all.filter((l: any) => l.lookup_type === 'ProfessionalDesignation').map((l: any) => ({ label: l.lookup_value, value: l._id })));
            } catch (e) {
                console.error("[AddEmployee] Lookup load failed", e);
            }
        };
        loadLookups();
    }, []);

    useEffect(() => {
        if (form.professionCategory) {
            const filtered = lookups
                .filter((l: any) => {
                    const pId = typeof l.parent_lookup_id === 'object' ? l.parent_lookup_id?._id : l.parent_lookup_id;
                    return l.lookup_type === 'ProfessionalSubCategory' && String(pId || '') === String(form.professionCategory);
                })
                .map((l: any) => ({ label: l.lookup_value, value: l._id }));
            setSubCategories(filtered);
        } else {
            setSubCategories([]);
        }
    }, [form.professionCategory, lookups]);

    const handleSearch = useCallback(async (text: string) => {
        setContactSearch(text);
        if (text.length < 2) {
            setSearchResults([]);
            return;
        }

        setSearching(true);
        try {
            const res = await api.get("/contacts", { params: { search: text, limit: 10 } });
            setSearchResults(res.data?.records || []);
        } catch (e) {
            console.error("[AddEmployee] Search failed", e);
        } finally {
            setSearching(false);
        }
    }, []);

    const handleLink = async () => {
        if (!selectedContact) {
            Alert.alert("Required", "Please select a contact to link as an employee.");
            return;
        }

        setSaving(true);
        try {
            // 1. Update Contact with Professional Details
            await api.put(`/contacts/${selectedContact._id}`, {
                ...form,
                workOffice: "Main Office" // Default or can be made configurable
            });

            // 2. Link Contact to Company
            const companyRes = await api.get(`/companies/${companyId}`);
            const company = companyRes.data?.data;
            if (company) {
                const currentEmployeeIds = Array.from(
                    new Set(
                        (company.employees || [])
                            .map((e: any) => String(typeof e === 'object' ? (e?._id || e?.id || '') : e || ''))
                            .filter(Boolean)
                    )
                );
                const targetId = String(selectedContact._id);
                if (!currentEmployeeIds.includes(targetId)) {
                    await api.put(`/companies/${companyId}`, {
                        employees: [...currentEmployeeIds, targetId]
                    });
                }
            }

            Alert.alert("✅ Success", "Employee linked successfully!", [
                { text: "OK", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)") }
            ]);
        } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.error || "Failed to link employee.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Add Employee"
                subtitle="Link existing contact to company"
                badgeLabel="TEAM"
                onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")}
            />
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>

                <ScrollView style={styles.content} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="always">
                    <SectionHeader title="Search Contact" icon="🔍" subtitle="Find person from backend" />
                    <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                        <View style={[styles.searchBox, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]}>
                            <Ionicons name="search" size={20} color={ft.mutedText} />
                            <TextInput
                                style={[styles.searchInput, { color: ft.primaryText }]}
                                placeholder="Search by name, phone or email..."
                                placeholderTextColor={ft.mutedText}
                                value={contactSearch}
                                onChangeText={handleSearch}
                            />
                            {searching && <ActivityIndicator size="small" color={ft.accentBlueSolid} />}
                        </View>

                        {selectedContact ? (
                            <View style={[styles.selectedContactCard, { backgroundColor: ft.accentSoft, borderColor: ft.accentBlueSolid }]}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.contactName, { color: ft.primaryText }]}>{selectedContact.name}</Text>
                                    <Text style={[styles.contactInfo, { color: ft.secondaryText }]}>
                                        {selectedContact.phones?.[0]?.number || "No Phone"} • {selectedContact.emails?.[0]?.address || "No Email"}
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={() => { setSelectedContact(null); setContactSearch(""); }}>
                                    <Ionicons name="close-circle" size={24} color={ft.danger} />
                                </TouchableOpacity>
                            </View>
                        ) : searchResults.length > 0 ? (
                            <View style={styles.resultsContainer}>
                                {searchResults.map((contact) => (
                                    <TouchableOpacity
                                        key={contact._id}
                                        style={[styles.resultItem, { borderBottomColor: ft.cardBorder }]}
                                        onPress={() => {
                                            setSelectedContact(contact);
                                            setSearchResults([]);
                                            setContactSearch("");
                                        }}
                                    >
                                        <Text style={[styles.resultName, { color: ft.primaryText }]}>{contact.name}</Text>
                                        <Text style={[styles.resultInfo, { color: ft.secondaryText }]}>
                                            {contact.phones?.[0]?.number || "No Mobile"}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        ) : contactSearch.length >= 2 && !searching && (
                            <Text style={[styles.emptySearch, { color: ft.mutedText }]}>No contacts found.</Text>
                        )}
                    </View>

                    <SectionHeader title="Professional Assignment" icon="💼" subtitle="Role and category within company" />
                    <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                        <Field label="Profession Category" required>
                            <SelectButton
                                value={form.professionCategory}
                                options={categories}
                                onSelect={(v) => setForm(f => ({ ...f, professionCategory: v, professionSubCategory: "" }))}
                            />
                        </Field>

                        {form.professionCategory !== "" && (
                            <Field label="Sub Category" required>
                                <SelectButton
                                    value={form.professionSubCategory}
                                    options={subCategories}
                                    onSelect={(v) => setForm(f => ({ ...f, professionSubCategory: v }))}
                                />
                            </Field>
                        )}

                        <Field label="Designation" required>
                            <SelectButton
                                value={form.designation}
                                options={designations}
                                onSelect={(v) => setForm(f => ({ ...f, designation: v }))}
                            />
                        </Field>
                    </View>

                    <TouchableOpacity
                        style={[styles.linkBtn, { backgroundColor: '#2563EB' }, (!selectedContact || saving) && styles.btnDisabled]}
                        onPress={handleLink}
                        disabled={!selectedContact || saving}
                    >
                        {saving ? (
                            <ActivityIndicator color="#fff" />
                        ) : (
                            <>
                                <Ionicons name="link-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
                                <Text style={styles.linkBtnText}>Link as Employee</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: {
        flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        paddingHorizontal: 20, paddingBottom: 16, paddingTop: 16,
    },
    backBtn: { padding: 4 },
    headerTitleContainer: { flex: 1, alignItems: 'center' },
    headerTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.5 },
    headerSubtitle: { fontSize: 11, fontWeight: "600", marginTop: 2 },
    content: { flex: 1 },
    scroll: { padding: 16, paddingBottom: 40 },
    sectionHeader: { marginTop: 6, marginBottom: 14 },
    sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    sectionIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
    sectionIconText: { fontSize: 18 },
    sectionTitle: { fontSize: 16, fontWeight: "800", letterSpacing: -0.3 },
    sectionSubtitle: { fontSize: 12, marginTop: 2, fontWeight: '500' },
    sectionSeparator: { height: 1, marginTop: 12, opacity: 0.5 },
    card: {
        borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1,
    },
    field: { marginBottom: 16 },
    fieldLabel: { fontSize: 12, fontWeight: "700", marginBottom: 8, marginLeft: 2 },
    helperText: { fontSize: 12, marginTop: 6, marginLeft: 2 },
    searchBox: {
        flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14,
    },
    searchInput: { flex: 1, marginLeft: 10, fontSize: 15, fontWeight: '600' },
    selectedContactCard: {
        flexDirection: 'row', alignItems: 'center', marginTop: 14, padding: 14, borderRadius: 12, borderWidth: 1,
    },
    contactName: { fontSize: 15, fontWeight: '700' },
    contactInfo: { fontSize: 12, marginTop: 2 },
    resultsContainer: { marginTop: 8 },
    resultItem: { paddingVertical: 12, borderBottomWidth: 1 },
    resultName: { fontSize: 15, fontWeight: '600' },
    resultInfo: { fontSize: 12, marginTop: 2 },
    emptySearch: { textAlign: 'center', marginTop: 14, fontSize: 13 },
    chipRow: { flexDirection: "row", marginTop: 4 },
    chipRowContent: { paddingRight: 20 },
    selectableChip: {
        paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1, marginRight: 8,
    },
    selectableChipText: { fontSize: 13, fontWeight: "700" },
    linkBtn: {
        borderRadius: 14, padding: 16, alignItems: "center", flexDirection: 'row', justifyContent: 'center',
        marginTop: 10, marginBottom: 20, elevation: 4,
    },
    linkBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
    btnDisabled: { opacity: 0.6 },
});
