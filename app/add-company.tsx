import React, { useState, useEffect, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, KeyboardAvoidingView,
    Platform, Animated, Pressable
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import api from "@/services/api";
import { useTheme, SPACING } from "@/context/ThemeContext";
import { MultiSearchableDropdown } from "@/components/MultiSearchableDropdown";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import {
    FormSectionHeader,
    FormField,
    FormInput,
    FormChip,
    FormSelectButton,
    FormStickyFooter,
} from "@/components/form/FormPrimitives";

const SectionHeader = FormSectionHeader;
const Field = FormField;
const Input = FormInput;
const PressableChip = FormChip;
const SelectButton = FormSelectButton;

// ─── Main Form ────────────────────────────────────────────────────────────────

interface CompanyForm {
    name: string;
    registrationNo: string;
    website: string;
    phone1: string;
    phone2: string;
    email1: string;
    email2: string;
    companyType: string;
    industry: string;
    description: string;
    gstNumber: string;
    source: string;
    subSource: string;
    // New Fields
    companySize: string;
    annualTurnover: string;
    // Addresses
    hNo: string;
    street: string;
    city: string;
    state: string;
    pinCode: string;
    country: string;
    employees: any[];
    team: string;
    teams: string[];
    owner: string;
    visibleTo: string;
}

const INITIAL: CompanyForm = {
    name: "", registrationNo: "", website: "",
    phone1: "", phone2: "", email1: "", email2: "",
    companyType: "", industry: "", description: "", gstNumber: "",
    source: "", subSource: "",
    companySize: "", annualTurnover: "",
    hNo: "", street: "", city: "", state: "", pinCode: "", country: "India",
    employees: [],
    team: "", teams: [], owner: "", visibleTo: "Everyone",
};

export default function AddCompanyScreen() {
    const router = useRouter();
    const { theme } = useTheme();
    const [form, setForm] = useState<CompanyForm>(INITIAL);
    const [saving, setSaving] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

    // Lookups & System Data
    const [sources, setSources] = useState<{ label: string, value: string }[]>([]);
    const [subSources, setSubSources] = useState<{ label: string, value: string, parent?: string }[]>([]);
    const [companyTypes, setCompanyTypes] = useState<{ label: string, value: string }[]>([]);
    const [industries, setIndustries] = useState<{ label: string, value: string }[]>([]);
    const [profCategories, setProfCategories] = useState<{ label: string, value: string }[]>([]);
    const [profSubCategories, setProfSubCategories] = useState<{ label: string, value: string }[]>([]);
    const [profDesignations, setProfDesignations] = useState<{ label: string, value: string }[]>([]);
    const [teams, setTeams] = useState<{ label: string, value: string }[]>([]);
    const [users, setUsers] = useState<any[]>([]);

    // Employee Search State
    const [employeeSearch, setEmployeeSearch] = useState("");
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [searching, setSearching] = useState(false);
    const [selectedContact, setSelectedContact] = useState<any>(null);
    const [linkData, setLinkData] = useState({ category: "", subCategory: "", designation: "" });

    const set = (key: keyof CompanyForm) => (val: any) =>
        setForm((f) => ({ ...f, [key]: val }));

    useEffect(() => {
        const fetchSystemData = async () => {
            try {
                const fetchLookup = async (type: string) => {
                    const res = await api.get('/lookups', { params: { lookup_type: type, limit: 1000 } });
                    return res.data?.data?.map((l: any) => ({
                        label: l.lookup_value,
                        value: l._id,
                        parent: typeof l.parent_lookup_id === 'object' ? l.parent_lookup_id?._id : l.parent_lookup_id,
                    })) || [];
                };

                const [src, subSrc, cTypes, indList, pCat, pSubCat, pDesig] = await Promise.all([
                    fetchLookup('Source'),
                    fetchLookup('SubSource'),
                    fetchLookup('CompanyType'),
                    fetchLookup('Industry'),
                    fetchLookup('ProfessionalCategory'),
                    fetchLookup('ProfessionalSubCategory'),
                    fetchLookup('ProfessionalDesignation')
                ]);

                setSources(src);
                setSubSources(subSrc);
                setCompanyTypes(cTypes);
                setIndustries(indList);
                setProfCategories(pCat);
                setProfSubCategories(pSubCat);
                setProfDesignations(pDesig);

                const teamsRes = await api.get('/teams');
                if (teamsRes.data?.data) {
                    setTeams(teamsRes.data.data.map((t: any) => ({ label: t.name, value: t._id })));
                    const sales = teamsRes.data.data.find((t: any) => t.name === 'Sales');
                    if (sales) setForm(f => ({ ...f, teams: [sales._id] }));
                }

                const usersRes = await api.get('/users', { params: { limit: 100 } });
                if (usersRes.data?.data) {
                    setUsers(Array.isArray(usersRes.data.data) ? usersRes.data.data : []);
                }
            } catch (err) {
                console.error("Failed to load company system data:", err);
            }
        };
        fetchSystemData();
    }, []);

    useEffect(() => {
        const searchContacts = async () => {
            if (employeeSearch.length < 2) {
                setSearchResults([]);
                return;
            }
            setSearching(true);
            try {
                const res = await api.get('/contacts/search/duplicates', {
                    params: { name: employeeSearch, phone: employeeSearch }
                });
                if (res.data?.success) {
                    const results = res.data.data.filter((c: any) =>
                        !form.employees.some(emp => (emp._id || emp.id) === (c._id || c.id))
                    );
                    setSearchResults(results);
                }
            } catch (err) {
                console.error("Search failed:", err);
            } finally {
                setSearching(false);
            }
        };
        const timer = setTimeout(searchContacts, 300);
        return () => clearTimeout(timer);
    }, [employeeSearch, form.employees]);

    const handleLinkEmployee = () => {
        if (!selectedContact || !linkData.designation || !linkData.subCategory) {
            Alert.alert("Required", "Please select Designation and Sub-Category");
            return;
        }
        const newEmployee = {
            ...selectedContact,
            category: linkData.category,
            designation: linkData.designation,
            professionSubCategory: linkData.subCategory,
            isNew: true
        };
        setForm(prev => ({ ...prev, employees: [newEmployee, ...prev.employees] }));
        setSelectedContact(null);
        setLinkData({ designation: "", category: "", subCategory: "" });
        setEmployeeSearch("");
        setSearchResults([]);
    };

    const handleSave = async () => {
        if (!form.name.trim()) {
            Alert.alert("Required", "Please enter the company name.");
            return;
        }
        setSaving(true);
        try {
            const getValidHexId = (val: string) => val?.length === 24 ? val : undefined;
            const payload = {
                name: form.name.trim(),
                registrationNo: form.registrationNo || undefined,
                website: form.website || undefined,
                companySize: form.companySize || undefined,
                annualTurnover: form.annualTurnover || undefined,
                phones: [
                    ...(form.phone1 ? [{ phoneCode: "+91", phoneNumber: form.phone1, type: "Work" }] : []),
                    ...(form.phone2 ? [{ phoneCode: "+91", phoneNumber: form.phone2, type: "Work" }] : []),
                ],
                emails: [
                    ...(form.email1 ? [{ address: form.email1, type: "Work" }] : []),
                    ...(form.email2 ? [{ address: form.email2, type: "Work" }] : []),
                ],
                description: form.description || undefined,
                companyType: getValidHexId(form.companyType),
                industry: getValidHexId(form.industry),
                gstNumber: form.gstNumber || undefined,
                source: getValidHexId(form.source),
                subSource: getValidHexId(form.subSource),
                addresses: {
                    registeredOffice: {
                        hNo: form.hNo || undefined,
                        street: form.street || undefined,
                        city: form.city.trim() || undefined,
                        state: form.state.trim() || undefined,
                        pinCode: form.pinCode || undefined,
                        country: form.country || undefined
                    }
                },
                employees: form.employees.map(emp => emp._id || emp.id).filter(Boolean),
                team: form.teams[0] || form.team,
                teams: form.teams,
                owner: form.owner || undefined,
                visibleTo: form.visibleTo || "Everyone"
            };
            await api.post("/companies", payload);
            Alert.alert("✅ Success", "Company created successfully!", [
                { text: "OK", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts") },
            ]);
        } catch (err: any) {
            const msg = err?.response?.data?.error || err?.response?.data?.message || "Failed to save company.";
            Alert.alert("Error", msg);
        } finally {
            setSaving(false);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
                <FormHeroHeader
                    title="Create Company"
                    subtitle="Corporate Entity"
                    badgeLabel="New"
                    badgeColor="#2563EB"
                    onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts"))}
                />

                <ScrollView style={styles.content} contentContainerStyle={[styles.scroll, { paddingBottom: 110 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    <SectionHeader title="Basic Information" icon="🏢" subtitle="Primary organizational details" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field required>
                            <Input label="Company Name" value={form.name} onChangeText={set("name")} placeholder="Tech Innovators Inc." />
                        </Field>
                        <View style={styles.row}>
                            <View style={{ flex: 1 }}><Input label="Registration No" value={form.registrationNo} onChangeText={set("registrationNo")} placeholder="U12345DL2024..." /></View>
                            <View style={{ flex: 1 }}><Input label="Website" value={form.website} onChangeText={set("website")} placeholder="www.example.com" keyboardType="url" /></View>
                        </View>
                        <Field required>
                            <Input label="Primary Mobile" value={form.phone1} onChangeText={set("phone1")} placeholder="+91 98765 43210" keyboardType="phone-pad" icon="call-outline" />
                        </Field>
                        <Field>
                            <Input label="Primary Email" value={form.email1} onChangeText={set("email1")} placeholder="contact@company.com" keyboardType="email-address" icon="mail-outline" />
                        </Field>
                        <Field>
                            <Input label="GST Number" value={form.gstNumber} onChangeText={set("gstNumber")} placeholder="Optional GSTIN" icon="document-text-outline" />
                        </Field>
                        <View style={styles.row}>
                            <View style={{ flex: 1 }}>
                                <Field label="Company Size">
                                    <SelectButton value={form.companySize} options={["1-10", "11-50", "51-200", "201-500", "500+"].map(s => ({ label: s, value: s }))} onSelect={set("companySize")} />
                                </Field>
                            </View>
                        </View>
                        <Field>
                            <Input label="Annual Turnover" value={form.annualTurnover} onChangeText={set("annualTurnover")} placeholder="e.g. 5 Cr" icon="cash-outline" />
                        </Field>
                        <Field>
                            <Input label="Company Profile" value={form.description} onChangeText={set("description")} placeholder="Notes about this company..." multiline numberOfLines={3} />
                        </Field>
                        <Field label="Company Type">
                            <SelectButton value={form.companyType} options={companyTypes} onSelect={set("companyType")} />
                        </Field>
                        <Field label="Industry">
                            <SelectButton value={form.industry} options={industries} onSelect={set("industry")} />
                        </Field>
                    </View>

                    <SectionHeader title="Source Details" icon="📣" subtitle="Lead acquisition tracking" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field label="Lead Source">
                            <SelectButton value={form.source} options={sources} onSelect={(v) => setForm(f => ({ ...f, source: v, subSource: "" }))} />
                        </Field>
                        {form.source ? (
                            <Field label="Sub Source">
                                <SelectButton value={form.subSource} options={subSources.filter((s) => !form.source || !s.parent || s.parent === form.source)} onSelect={set("subSource")} />
                            </Field>
                        ) : null}
                    </View>

                    <SectionHeader title="Authorized Signatories" icon="👥" subtitle="Link contacts for legal signing" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field>
                            <Input label="Search Contacts" value={employeeSearch} onChangeText={setEmployeeSearch} placeholder="Type name or phone..." icon="search-outline" />
                            {searching && <ActivityIndicator style={{ marginTop: 12 }} size="small" color="#2563EB" />}
                        </Field>
                        {employeeSearch.length >= 2 && searchResults.length > 0 && !selectedContact && (
                            <View style={[styles.searchResultsContainer, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                                {searchResults.slice(0, 5).map(c => (
                                    <TouchableOpacity key={c._id} style={[styles.searchResultItem, { borderBottomColor: theme.border }]} onPress={() => setSelectedContact(c)}>
                                        <Text style={[styles.searchResultName, { color: theme.textPrimary }]}>{c.name}</Text>
                                        <Text style={[styles.searchResultPhone, { color: theme.textSecondary }]}>{c.mobile || c.phones?.[0]?.number || c.phones?.[0]?.phoneNumber}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                        {employeeSearch.length >= 2 && searchResults.length === 0 && !searching && !selectedContact && (
                            <Text style={[styles.hintText, { color: theme.textMuted }]}>No contacts found matching "{employeeSearch}"</Text>
                        )}
                        {selectedContact && (
                            <View style={[styles.selectedContactCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
                                    <View style={{ flex: 1 }}><Text style={[styles.selectedContactTitle, { color: theme.textPrimary }]}>Configure Link: {selectedContact.name}</Text></View>
                                    <TouchableOpacity onPress={() => setSelectedContact(null)}><Text style={[styles.cancelLinkText, { color: theme.error }]}>Cancel</Text></TouchableOpacity>
                                </View>
                                <Field label="Category" required><SelectButton value={linkData.category} options={profCategories} onSelect={(val) => setLinkData(p => ({ ...p, category: val }))} /></Field>
                                <Field label="Sub Category" required><SelectButton value={linkData.subCategory} options={profSubCategories} onSelect={(val) => setLinkData(p => ({ ...p, subCategory: val }))} /></Field>
                                <Field label="Designation" required><SelectButton value={linkData.designation} options={profDesignations} onSelect={(val) => setLinkData(p => ({ ...p, designation: val }))} /></Field>
                                <TouchableOpacity style={[styles.linkBtn, { backgroundColor: '#2563EB' }, (!linkData.category || !linkData.subCategory || !linkData.designation) && styles.saveBtnDisabled]} onPress={handleLinkEmployee}>
                                    <Text style={styles.linkBtnText}>+ Link Employee</Text>
                                </TouchableOpacity>
                            </View>
                        )}
                        {form.employees.length > 0 && (
                            <View style={{ marginTop: 16 }}>
                                <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Linked Employees ({form.employees.length})</Text>
                                {form.employees.map((emp, i) => (
                                    <View key={i} style={[styles.linkedEmployeeCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.linkedEmployeeName, { color: theme.textPrimary }]}>{emp.name}</Text>
                                            <Text style={[styles.linkedEmployeeSubtitle, { color: theme.textSecondary }]}>{emp.mobile || emp.phones?.[0]?.number || emp.phones?.[0]?.phoneNumber}</Text>
                                        </View>
                                        <TouchableOpacity onPress={() => setForm(f => ({ ...f, employees: f.employees.filter((_, idx) => idx !== i) }))}>
                                            <Text style={{ color: theme.error, fontWeight: 'bold' }}>Remove</Text>
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>
                        )}
                    </View>

                    <SectionHeader title="Registered Office" icon="📍" subtitle="Official communication address" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field><Input label="House / Flat / Office No" value={form.hNo} onChangeText={set("hNo")} placeholder="Office 204, Tower B" /></Field>
                        <Field><Input label="Street / Colony / Sector" value={form.street} onChangeText={set("street")} placeholder="Cyber City" /></Field>
                        <View style={styles.row}>
                            <View style={{ flex: 1 }}><Field><Input label="City" value={form.city} onChangeText={set("city")} placeholder="Gurugram" /></Field></View>
                            <View style={{ flex: 1 }}><Field><Input label="State" value={form.state} onChangeText={set("state")} placeholder="Haryana" /></Field></View>
                        </View>
                        <Field><Input label="Pin Code" value={form.pinCode} onChangeText={set("pinCode")} placeholder="122002" keyboardType="number-pad" /></Field>
                    </View>

                    <SectionHeader title="System Assignment" icon="⚙️" subtitle="Internal routing & ownership" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field required label="Assigned Teams">
                            <TouchableOpacity
                                style={[styles.inputWrapper, { backgroundColor: theme.inputBg, borderColor: theme.border, paddingHorizontal: 16 }]}
                                onPress={() => setActiveDropdown('teams')}
                            >
                                <View style={styles.row}>
                                    <Ionicons name="people-outline" size={18} color={theme.textMuted} />
                                    <Text style={{ color: form.teams?.length ? theme.textPrimary : theme.textMuted, fontSize: 16, fontWeight: '600', marginLeft: 12 }}>
                                        {form.teams?.length ? `${form.teams.length} Teams Selected` : "Select Teams..."}
                                    </Text>
                                </View>
                            </TouchableOpacity>
                        </Field>

                        <Field label="Owner">
                            <SelectButton
                                value={form.owner}
                                options={users
                                    .filter(u => {
                                        if (!form.teams?.length) return true;
                                        const uTeamIds = Array.isArray(u.teams) ? u.teams.map((t: any) => t?._id || t) : (u.team ? [u.team?._id || u.team] : []);
                                        return form.teams.some(tid => uTeamIds.includes(tid));
                                    })
                                    .map(u => ({ label: u.fullName || u.name, value: u._id }))}
                                onSelect={set("owner")}
                            />
                        </Field>
                        <Field label="Data Visibility">
                            <SelectButton value={form.visibleTo} options={[{ label: "Everyone", value: "Everyone" }, { label: "Team", value: "Team" }, { label: "Private", value: "Private" }]} onSelect={set("visibleTo")} />
                        </Field>
                    </View>

                </ScrollView>

                <FormStickyFooter
                    primaryLabel="Create Company Profile"
                    onPrimaryPress={handleSave}
                    primaryLoading={saving}
                    primaryDisabled={saving}
                    primaryIcon="business-outline"
                />

                <MultiSearchableDropdown
                    visible={activeDropdown === 'teams'}
                    onClose={() => setActiveDropdown(null)}
                    options={teams}
                    selectedValues={form.teams || []}
                    onToggle={(tid) => {
                        const current = form.teams || [];
                        const newList = current.includes(tid) ? current.filter((i: string) => i !== tid) : [...current, tid];
                        setForm(f => ({ ...f, teams: newList, owner: "" }));
                    }}
                    placeholder="Select Assigned Teams"
                />
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    scroll: { padding: 16, paddingBottom: 60 },
    content: { flex: 1 },
    sectionHeader: { marginTop: 6, marginBottom: 14 },
    sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    sectionIconBox: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    sectionIconText: { fontSize: 17 },
    sectionTitle: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },
    sectionSubtitle: { fontSize: 12, marginTop: 2, fontWeight: '500' },
    sectionSeparator: { height: 1, marginTop: 12, opacity: 0.5 },
    card: { borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1 },
    row: { flexDirection: "row", alignItems: "center", gap: 14 },
    field: { marginBottom: SPACING.field },
    fieldLabel: { fontSize: 12.5, fontWeight: "700", marginBottom: 7, marginLeft: 2 },
    helperText: { fontSize: 12, marginTop: 6, marginLeft: 4 },
    inputWrapper: { position: 'relative', height: SPACING.inputHeight, borderRadius: 12, borderWidth: 1, justifyContent: 'center' },
    inputInner: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingHorizontal: 14 },
    inputIcon: { marginRight: 10 },
    input: { fontSize: 15, height: '100%', fontWeight: '600', flex: 1 },
    chipRow: { flexDirection: "row", marginTop: 4 },
    chipRowContent: { paddingRight: 20 },
    selectableChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, marginRight: 8, flexDirection: 'row', alignItems: 'center' },
    selectableChipText: { fontSize: 13.5, fontWeight: "600" },
    bottomSaveBtn: { borderRadius: 14, padding: 16, alignItems: "center", flexDirection: 'row', justifyContent: 'center', marginTop: 8, marginBottom: 24, elevation: 4 },
    bottomSaveBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
    saveBtnDisabled: { opacity: 0.6 },
    searchResultsContainer: { borderWidth: 1.5, borderRadius: 16, marginTop: 8, overflow: 'hidden' },
    searchResultItem: { padding: 16, borderBottomWidth: 1 },
    searchResultName: { fontSize: 15, fontWeight: "700" },
    searchResultPhone: { fontSize: 13, marginTop: 2 },
    hintText: { fontSize: 13, marginTop: 10, fontStyle: "italic", marginLeft: 4 },
    selectedContactCard: { marginTop: 16, padding: 16, borderRadius: 20, borderWidth: 1.5 },
    selectedContactTitle: { fontSize: 15, fontWeight: "800", marginBottom: 4 },
    cancelLinkText: { fontSize: 13, fontWeight: "700" },
    linkBtn: { borderRadius: 14, padding: 14, alignItems: "center", marginTop: 8 },
    linkBtnText: { color: "#fff", fontWeight: "800", fontSize: 14 },
    linkedEmployeeCard: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 18, borderWidth: 1, marginTop: 10 },
    linkedEmployeeName: { fontSize: 15, fontWeight: "700" },
    linkedEmployeeSubtitle: { fontSize: 12, marginTop: 2 },
});
