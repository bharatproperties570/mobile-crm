import React, { useState, useEffect, useRef } from "react";
import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
    Animated, Pressable, Modal, FlatList
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Contacts from 'expo-contacts';
import { Ionicons } from "@expo/vector-icons";
import { Vibration } from "react-native";
import api from "@/services/api";
import { useTheme, SPACING } from "@/context/ThemeContext";
import { MultiSearchableDropdown } from "@/components/MultiSearchableDropdown";
import { getTeams } from "@/services/teams.service";
import { safeApiCall, safeApiCallSingle } from "@/services/api.helpers";
import { useUsers } from "@/context/UserContext";
import { validateWithFieldRules } from "@/services/field-rules.service";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import {
    FormSectionHeader,
    FormField,
    FormInput,
    FormChip,
    FormSelectButton,
    FormSelectTrigger,
    FormSelectorModal,
    FormStickyFooter,
    useFormTheme,
} from "@/components/form/FormPrimitives";

const SectionHeader = FormSectionHeader;
const Field = FormField;
const Input = FormInput;
const PressableChip = FormChip;
const SelectButton = FormSelectButton;

import { useLookup } from "@/context/LookupContext";

// ─── Main Form ────────────────────────────────────────────────────────────────

interface ContactForm {
    salutation: string;
    firstName: string;
    lastName: string;
    fatherName: string;
    phones: { number: string; type: string }[];
    emails: { address: string; type: string }[];
    description: string;
    professionCategory: string;
    professionSubCategory: string;
    designation: string;
    company: string;
    source: string;
    subSource: string;
    tags: string[];
    // System
    team: string;
    teams: string[];
    owner: string;
    visibleTo: string;
    // Addresses
    personalAddress: { hNo: string; street: string; city: string; state: string; pinCode: string; country: string; location?: string; tehsil?: string; postOffice?: string };
    correspondenceAddress: { hNo: string; street: string; city: string; state: string; pinCode: string; country: string; location?: string; tehsil?: string; postOffice?: string };
    // Personal
    gender: string;
    maritalStatus: string;
    birthDate: string;
    anniversaryDate: string;
}

const INITIAL: ContactForm = {
    salutation: "Mr.", firstName: "", lastName: "", fatherName: "",
    phones: [{ number: "", type: "Mobile" }],
    emails: [{ address: "", type: "Personal" }],
    description: "",
    professionCategory: "", professionSubCategory: "", designation: "", company: "",
    source: "", subSource: "", tags: [],
    team: "", teams: [], owner: "", visibleTo: "Everyone",
    personalAddress: { hNo: "", street: "", city: "", state: "", pinCode: "", country: "India", location: "", tehsil: "", postOffice: "" },
    correspondenceAddress: { hNo: "", street: "", city: "", state: "", pinCode: "", country: "India", location: "", tehsil: "", postOffice: "" },
    gender: "", maritalStatus: "", birthDate: "", anniversaryDate: "",
};

function ModernPicker({
    label, value, options, onSelect, placeholder = "Select..."
}: {
    label: string; value: string; options: { label: string, value: string }[]; onSelect: (v: string) => void; placeholder?: string;
}) {
    const [visible, setVisible] = useState(false);
    const selectedLabel = options.find(o => o.value === value)?.label || placeholder;

    return (
        <>
            <FormSelectTrigger
                value={value ? selectedLabel : ""}
                placeholder={placeholder || label}
                onPress={() => setVisible(true)}
                icon="chevron-down-circle-outline"
            />
            <FormSelectorModal
                visible={visible}
                onClose={() => setVisible(false)}
                title={label}
                options={options}
                selectedValue={value}
                onSelect={onSelect}
            />
        </>
    );
}

export default function AddContactScreen() {
    const { id, companyId, dealId } = useLocalSearchParams<{ id?: string, companyId?: string, dealId?: string }>();
    const router = useRouter();
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A' || theme.background === '#121212';
    const { getLookupsByType, leadMasterFields, refreshLookups, loading: loadingLookups } = useLookup();
    const { users, refreshUsers, loading: loadingUsers } = useUsers();
    
    const [saving, setSaving] = useState(false);
    
    const handleImportContact = async () => {
        const { status } = await Contacts.requestPermissionsAsync();
        if (status === 'granted') {
            const data = await Contacts.presentContactPickerAsync();
            if (data) {
                const phone = data.phoneNumbers?.[0]?.number?.replace(/[^0-9+]/g, '') || '';
                const email = data.emails?.[0]?.email || '';
                
                setForm(prev => {
                    const newPhones = [...prev.phones];
                    if (phone) newPhones[0] = { ...newPhones[0], number: phone };
                    
                    const newEmails = [...prev.emails];
                    if (email) newEmails[0] = { ...newEmails[0], address: email };

                    return {
                        ...prev,
                        firstName: data.firstName || prev.firstName,
                        lastName: data.lastName || prev.lastName,
                        phones: newPhones,
                        emails: newEmails,
                    };
                });
                Vibration.vibrate(20);
            }
        } else {
            Alert.alert('Permission Denied', 'Please allow contacts access to use this feature.');
        }
    };
    
    const [loadingContact, setLoadingContact] = useState(false);
    const [form, setForm] = useState<ContactForm>(INITIAL);
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
    const [localTeams, setLocalTeams] = useState<any[]>([]); 
    const [localUsers, setLocalUsers] = useState<any[]>([]);
    // Address lookups handled by getLookupsByType

    const extractId = (val: any): string => {
        if (!val) return "";
        if (typeof val === "object") return String(val._id || val.id || "");
        return String(val);
    };

    const normalizeAddressState = (addr: any, fallback: ContactForm["personalAddress"]) => {
        if (!addr || typeof addr !== "object") return fallback;
        return {
            ...fallback,
            hNo: addr.hNo || "",
            street: addr.street || "",
            country: extractId(addr.country) || "India",
            state: extractId(addr.state),
            city: extractId(addr.city),
            location: extractId(addr.location),
            tehsil: extractId(addr.tehsil),
            postOffice: extractId(addr.postOffice),
            pinCode: extractId(addr.pincode || addr.pinCode),
            area: addr.area || "",
        };
    };

    // Load teams & users for both Create and Edit modes
    const usersFallbackRef = useRef(users);
    usersFallbackRef.current = users;

    useEffect(() => {
        let mounted = true;
        const loadSystemLists = async () => {
            try {
                const [teamsRes, usersRes] = await Promise.all([
                    getTeams().catch(() => ({ data: [] })),
                    api.get("/users?limit=1000").catch(() => ({ data: { data: [] } })),
                ]);
                if (!mounted) return;
                setLocalTeams(Array.isArray(teamsRes?.data) ? teamsRes.data : []);
                const uList = usersRes?.data?.data || usersRes?.data?.records || usersFallbackRef.current || [];
                setLocalUsers(Array.isArray(uList) ? uList : []);
            } catch (e) {
                console.warn("[ContactUI] System list load warning", e);
            }
        };
        loadSystemLists();
        return () => { mounted = false; };
    }, []);

    useEffect(() => {
        if (id) {
            const fetchContact = async () => {
                setLoadingContact(true);
                try {
                    const res = await api.get(`/contacts/${id}`);
                    const c = res.data?.data || res.data;

                    if (c) {
                        const rawTeamList = Array.isArray(c.assignment?.team) && c.assignment.team.length > 0
                            ? c.assignment.team
                            : (Array.isArray(c.teams) && c.teams.length > 0 ? c.teams : (c.team ? [c.team] : []));
                        setForm({
                            ...INITIAL,
                            salutation: typeof c.title === 'object' ? c.title?.lookup_value : c.title || "Mr.",
                            firstName: c.firstName || c.name || "",
                            lastName: c.lastName || c.surname || "",
                            fatherName: c.fatherName || "",
                            phones: Array.isArray(c.phones) && c.phones.length > 0 ? c.phones : [{ number: "", type: "Mobile" }],
                            emails: Array.isArray(c.emails) && c.emails.length > 0 ? c.emails : [{ address: "", type: "Personal" }],
                            description: c.description || "",
                            professionCategory: extractId(c.professionCategory),
                            professionSubCategory: extractId(c.professionSubCategory),
                            designation: extractId(c.designation),
                            company: typeof c.company === 'object' ? (c.company?.name || c.company?._id || c.company?.id || "") : c.company || "",
                            source: extractId(c.source),
                            subSource: extractId(c.subSource),
                            tags: Array.isArray(c.tags) ? c.tags : [],
                            team: extractId(c.team || rawTeamList[0]),
                            teams: rawTeamList.map(extractId).filter(Boolean),
                            owner: extractId(c.owner || c.assignedTo || c.assignment?.assignedTo),
                            visibleTo: c.visibleTo || c.assignment?.visibleTo || "Everyone",
                            personalAddress: normalizeAddressState(c.personalAddress || c.addresses?.personal, INITIAL.personalAddress),
                            correspondenceAddress: normalizeAddressState(c.correspondenceAddress || c.addresses?.correspondence, INITIAL.correspondenceAddress),
                            gender: c.gender || "",
                            maritalStatus: c.maritalStatus || "",
                            birthDate: c.birthDate ? String(c.birthDate).slice(0, 10) : "",
                            anniversaryDate: c.anniversaryDate ? String(c.anniversaryDate).slice(0, 10) : "",
                        });
                    }
                } catch (e) {
                    console.error("[ContactUI] Fetch contact failed", e);
                    Alert.alert("Error", "Failed to load contact details");
                } finally {
                    setLoadingContact(false);
                }
            };
            fetchContact();
        }
    }, [id]);



    const resolveId = (type: string, value: string) => {
        if (!value) return null;
        const list = getLookupsByType(type);
        const match = list.find(l =>
            l.lookup_value?.toLowerCase() === value.toLowerCase()
        );
        return match ? match._id : value;
    };

    const set = (key: keyof ContactForm) => (val: string) => {
        setForm((f) => ({ ...f, [key]: val }));
    };

    const handleSave = async () => {
        if (!form.firstName.trim() || form.phones.length === 0 || !form.phones[0].number) {
            Alert.alert("Required", "Please enter the first name and primary mobile number.");
            return;
        }
        const buildAddressPayload = (addr: ContactForm["personalAddress"]) => ({
            hNo: addr.hNo || undefined,
            street: addr.street || undefined,
            city: addr.city || undefined,
            state: addr.state || undefined,
            pincode: addr.pinCode || undefined,
            country: addr.country || undefined,
            location: addr.location || undefined,
            tehsil: addr.tehsil || undefined,
            postOffice: addr.postOffice || undefined,
        });

        setSaving(true);
        try {
            const payload = {
                title: resolveId('Title', form.salutation),
                name: form.firstName.trim(),
                surname: form.lastName.trim() || undefined,
                fatherName: form.fatherName.trim() || undefined,
                phones: form.phones.filter(p => p.number),
                emails: form.emails.filter(e => e.address),
                description: form.description || undefined,
                professionCategory: form.professionCategory || undefined,
                professionSubCategory: form.professionSubCategory || undefined,
                designation: form.designation || undefined,
                company: form.company || companyId || undefined,
                source: form.source || undefined,
                subSource: form.subSource || undefined,
                tags: form.tags.length > 0 ? form.tags : undefined,
                team: form.teams[0] || form.team || undefined,
                teams: form.teams.length > 0 ? form.teams : (form.team ? [form.team] : []),
                owner: form.owner || undefined,
                assignment: {
                    team: form.teams.length > 0 ? form.teams : (form.team ? [form.team] : []),
                    assignedTo: form.owner || undefined,
                    visibleTo: form.visibleTo || "Everyone",
                },
                visibleTo: form.visibleTo || "Everyone",
                personalAddress: buildAddressPayload(form.personalAddress),
                correspondenceAddress: buildAddressPayload(form.correspondenceAddress),
                gender: form.gender || undefined,
                maritalStatus: form.maritalStatus || undefined,
                birthDate: form.birthDate || undefined,
                anniversaryDate: form.anniversaryDate || undefined,
            };

            // ── Enterprise Field Rules Validation (Backend Rules) ──────────
            const validationResult = await validateWithFieldRules('contact', payload);
            if (!validationResult.isValid) {
                const errorMessages = Object.entries(validationResult.errors)
                    .map(([field, msg]) => `• ${field}: ${msg}`)
                    .join('\n');
                Alert.alert(
                    '❌ Validation Failed',
                    `Please fix the following before saving:\n\n${errorMessages}`,
                    [{ text: 'Review', style: 'cancel' }]
                );
                setSaving(false);
                return;
            }

            const res = id
                ? await safeApiCallSingle<any>(() => api.put(`/contacts/${id}`, payload))
                : await safeApiCallSingle<any>(() => api.post("/contacts", payload));

            if (!res.error) {
                if (dealId && !id) {
                    const contactId = res.data?._id || res.data?.id;
                    if (contactId) {
                        await safeApiCallSingle(() => api.put(`/deals/${dealId}`, {
                            associatedContact: contactId,
                            isAssociateSelected: true
                        }));
                    }
                }

                Alert.alert("✅ Success", "Contact saved successfully!", [
                    { text: "OK", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts") },
                ]);
            } else {
                throw new Error("Failed to save contact.");
            }
        } catch (err: any) {
            const msg = err?.response?.data?.error || err?.response?.data?.message || "Failed to save contact.";
            Alert.alert("Error", msg);
        } finally {
            setSaving(false);
        }
    };

    const handleContactBack = () => {
        const isDirty = JSON.stringify(form) !== JSON.stringify(INITIAL);
        if (isDirty) {
            Alert.alert("Discard Changes?", "You have unsaved changes. Are you sure you want to go back?", [
                { text: "Keep Editing", style: "cancel" },
                { text: "Discard", style: "destructive", onPress: () => router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts") }
            ]);
        } else {
            if (router.canGoBack()) {
                router.back();
            } else {
                router.replace("/(tabs)/contacts");
            }
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
                <FormHeroHeader
                    title={id ? "Edit Contact" : "Create Contact"}
                    subtitle="Individual Person"
                    badgeLabel={id ? "Edit" : "New"}
                    badgeColor={id ? "#D97706" : "#2563EB"}
                    onBack={handleContactBack}
                />

                <ScrollView style={styles.content} contentContainerStyle={[styles.scroll, { paddingBottom: 110 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    <SectionHeader title="Basic Details" icon="👤" subtitle="Primary identity information" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        
                        <TouchableOpacity 
                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF', padding: 12, borderRadius: 12, marginBottom: 16, borderWidth: 1, borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE' }}
                            onPress={handleImportContact}
                        >
                            <Ionicons name="person-add" size={20} color={isDark ? '#60A5FA' : '#3B82F6'} style={{ marginRight: 8 }} />
                            <Text style={{ color: isDark ? '#60A5FA' : '#3B82F6', fontWeight: '700', fontSize: 14 }}>Import from Device Contacts</Text>
                        </TouchableOpacity>

                        <View style={styles.row}>
                            <View style={{ width: 100 }}>
                                <Field label="Title" required>
                                    <SelectButton 
                                        value={form.salutation} 
                                        options={getLookupsByType('Title').map(l => ({ label: l.lookup_value, value: l.lookup_value }))} 
                                        onSelect={set("salutation")} 
                                    />
                                </Field>
                            </View>
                            <View style={{ flex: 1 }}>
                                <Field label="First Name" required>
                                    <Input value={form.firstName} onChangeText={set("firstName")} placeholder="e.g. John" />
                                </Field>
                            </View>
                        </View>
                        <Field label="Last Name">
                            <Input value={form.lastName} onChangeText={set("lastName")} placeholder="e.g. Doe" />
                        </Field>
                        <Field label="Father's Name">
                            <Input value={form.fatherName} onChangeText={set("fatherName")} placeholder="Enter father's name" />
                        </Field>
                        
                        <Field label="Phone Numbers" required>
                            {form.phones.map((p, idx) => (
                                <View key={idx} style={{ marginBottom: 12 }}>
                                    <Input 
                                        value={p.number} 
                                        onChangeText={(v) => {
                                            const newPhones = [...form.phones];
                                            newPhones[idx].number = v;
                                            setForm(f => ({ ...f, phones: newPhones }));
                                        }} 
                                        placeholder={`Phone ${idx + 1}`} 
                                        keyboardType="phone-pad" 
                                        icon="call-outline" 
                                    />
                                </View>
                            ))}
                            <TouchableOpacity onPress={() => setForm(f => ({ ...f, phones: [...f.phones, { number: "", type: "Mobile" }] }))}>
                                <Text style={{ color: '#2563EB', fontWeight: '700', marginLeft: 4 }}>+ Add Another Phone</Text>
                            </TouchableOpacity>
                        </Field>

                        <Field label="Email Addresses">
                            {form.emails.map((e, idx) => (
                                <View key={idx} style={{ marginBottom: 12 }}>
                                    <Input 
                                        value={e.address} 
                                        onChangeText={(v) => {
                                            const newEmails = [...form.emails];
                                            newEmails[idx].address = v;
                                            setForm(f => ({ ...f, emails: newEmails }));
                                        }} 
                                        placeholder={`Email ${idx + 1}`} 
                                        keyboardType="email-address" 
                                        icon="mail-outline" 
                                    />
                                </View>
                            ))}
                            <TouchableOpacity onPress={() => setForm(f => ({ ...f, emails: [...f.emails, { address: "", type: "Personal" }] }))}>
                                <Text style={{ color: '#2563EB', fontWeight: '700', marginLeft: 4 }}>+ Add Another Email</Text>
                            </TouchableOpacity>
                        </Field>

                        <Field label="Notes">
                            <Input value={form.description} onChangeText={set("description")} placeholder="Personal profile notes..." multiline numberOfLines={3} />
                        </Field>
                    </View>

                    <SectionHeader title="Address Details" icon="📍" subtitle="Residential & Correspondence" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Text style={[styles.subSectionTitle, { color: theme.textPrimary }]}>Personal Address</Text>
                        <Field label="Country">
                            <SelectButton value={form.personalAddress.country} options={getLookupsByType('Country').map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, country: v, state: "", city: "", location: "", tehsil: "", postOffice: "", pinCode: "" } }))} />
                        </Field>
                        <Field label="State">
                            <SelectButton value={form.personalAddress.state} options={getLookupsByType('State', form.personalAddress.country).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, state: v, city: "", location: "", tehsil: "", postOffice: "", pinCode: "" } }))} />
                        </Field>
                        <Field label="City">
                            <SelectButton value={form.personalAddress.city} options={getLookupsByType('City', form.personalAddress.state).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, city: v, location: "", tehsil: "", postOffice: "", pinCode: "" } }))} />
                        </Field>
                        <Field label="Location/Area">
                            <SelectButton value={form.personalAddress.location || ""} options={getLookupsByType('Location', form.personalAddress.city).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, location: v } }))} />
                        </Field>
                        <Field label="Tehsil">
                            <SelectButton value={form.personalAddress.tehsil || ""} options={getLookupsByType('Tehsil', form.personalAddress.city).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, tehsil: v } }))} />
                        </Field>
                        <Field label="Post Office">
                            <SelectButton value={form.personalAddress.postOffice || ""} options={getLookupsByType('PostOffice', form.personalAddress.city).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, postOffice: v, pinCode: "" } }))} />
                        </Field>
                        <Field label="Pin Code">
                            <SelectButton value={form.personalAddress.pinCode} options={getLookupsByType('Pincode', form.personalAddress.postOffice || form.personalAddress.city).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, pinCode: v } }))} />
                        </Field>
                        <Field label="House No">
                            <Input value={form.personalAddress.hNo} onChangeText={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, hNo: v } }))} placeholder="e.g. 124 / Plot 8" />
                        </Field>
                        <Field label="Street">
                            <Input value={form.personalAddress.street} onChangeText={v => setForm(f => ({ ...f, personalAddress: { ...f.personalAddress, street: v } }))} placeholder="e.g. Sector 17 Market" />
                        </Field>
                    </View>

                    <SectionHeader title="Professional Info" icon="💼" subtitle="Work and industry details" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field label="Category">
                            <SelectButton value={form.professionCategory} options={getLookupsByType('ProfessionalCategory').map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, professionCategory: v, professionSubCategory: "", designation: "" }))} />
                        </Field>
                        <Field label="Sub-Category">
                            <SelectButton value={form.professionSubCategory} options={getLookupsByType('ProfessionalSubCategory', form.professionCategory).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={v => setForm(f => ({ ...f, professionSubCategory: v, designation: "" }))} />
                        </Field>
                        <Field label="Designation">
                            <SelectButton value={form.designation} options={getLookupsByType('ProfessionalDesignation', form.professionSubCategory).map(l => ({ label: l.lookup_value, value: l._id }))} onSelect={set("designation")} />
                        </Field>
                        <Field label="Company">
                            <Input value={form.company} onChangeText={set("company")} placeholder="e.g. Bharat Properties" icon="business-outline" />
                        </Field>
                    </View>

                    <SectionHeader title="Personal & System" icon="🛡️" subtitle="Internal system details" />
                    <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                        <Field label="Gender">
                            <SelectButton value={form.gender} options={(leadMasterFields?.genders || ["Male", "Female", "Other"]).map((v: string) => ({ label: v, value: v }))} onSelect={set("gender")} />
                        </Field>
                        <Field label="Marital Status">
                            <SelectButton value={form.maritalStatus} options={(leadMasterFields?.maritalStatuses || ["Single", "Married"]).map((v: string) => ({ label: v, value: v }))} onSelect={set("maritalStatus")} />
                        </Field>
                        <View style={styles.row}>
                            <View style={{ flex: 1 }}>
                                <Field label="DOB">
                                    <Input value={form.birthDate} onChangeText={set("birthDate")} placeholder="YYYY-MM-DD" />
                                </Field>
                            </View>
                            <View style={{ flex: 1 }}>
                                <Field label="Anniversary">
                                    <Input value={form.anniversaryDate} onChangeText={set("anniversaryDate")} placeholder="YYYY-MM-DD" />
                                </Field>
                            </View>
                        </View>

                        <Field label="Team Assignment">
                            <TouchableOpacity
                                style={[styles.pickerTrigger, { backgroundColor: theme.inputBg, borderColor: theme.border }]}
                                onPress={() => setActiveDropdown('teams')}
                            >
                                <Text style={[styles.fieldLabel, { marginBottom: 0, color: theme.textMuted, fontSize: 12 }]}>Assigned Teams</Text>
                                <View style={styles.pickerValueRow}>
                                    <Text style={[styles.pickerValue, { color: form.teams.length ? theme.textPrimary : theme.textMuted }]} numberOfLines={1}>
                                        {form.teams.length ? `${form.teams.length} Teams Selected` : "Select Teams..."}
                                    </Text>
                                    <Ionicons name="people" size={18} color={theme.textMuted} />
                                </View>
                            </TouchableOpacity>
                        </Field>

                        <Field label="Assigned Manager">
                            <ModernPicker
                                label="Primary Owner"
                                value={form.owner}
                                options={localUsers.filter(u => !form.teams.length || form.teams.includes(u.team?._id || u.team)).map(u => ({ label: u.fullName || u.name, value: u._id }))}
                                onSelect={set("owner")}
                            />
                        </Field>

                        <Field label="Visibility">
                            <SelectButton value={form.visibleTo} options={[{ label: "Everyone", value: "Everyone" }, { label: "Team", value: "Team" }, { label: "Private", value: "Private" }]} onSelect={set("visibleTo")} />
                        </Field>
                        

                    </View>

                </ScrollView>

                <FormStickyFooter
                    primaryLabel={id ? "Update Contact Profile" : "Create Contact Profile"}
                    onPrimaryPress={handleSave}
                    primaryLoading={saving}
                    primaryDisabled={saving}
                    primaryIcon={id ? "save-outline" : "person-add-outline"}
                />

                <MultiSearchableDropdown
                    visible={activeDropdown === 'teams'}
                    onClose={() => setActiveDropdown(null)}
                    options={localTeams.map(t => ({ label: t.name, value: t._id }))}
                    selectedValues={form.teams}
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
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingBottom: 16,
        paddingTop: Platform.OS === 'ios' ? 60 : 20,
        zIndex: 1000,
    },
    backBtn: { padding: 4, zIndex: 10 },
    headerTitleContainer: { flex: 1, alignItems: 'center' },
    headerTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.5 },
    headerSubtitle: { fontSize: 11, fontWeight: "600", marginTop: 2 },
    content: { flex: 1 },
    scroll: { padding: 16, paddingBottom: 40 },
    sectionHeader: { marginTop: 6, marginBottom: 14 },
    sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    sectionIconBox: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    sectionIconText: { fontSize: 17 },
    sectionTitle: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },
    sectionSubtitle: { fontSize: 12, marginTop: 2, fontWeight: '500' },
    sectionSeparator: { height: 1, marginTop: 12, opacity: 0.5 },
    card: {
        borderRadius: 16,
        padding: 16,
        marginBottom: 18,
        borderWidth: 1,
    },
    field: { marginBottom: SPACING.field },
    fieldLabel: { fontSize: 12.5, fontWeight: "700", marginBottom: 7, marginLeft: 2 },
    helperText: { fontSize: 12, marginTop: 6, marginLeft: 4 },
    inputWrapper: {
        position: 'relative',
        height: SPACING.inputHeight,
        borderRadius: 12,
        borderWidth: 1,
        justifyContent: 'center',
    },
    inputInner: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingHorizontal: 14 },
    inputIcon: { marginRight: 10 },
    input: {
        fontSize: 15,
        height: '100%',
        fontWeight: '600',
        flex: 1,
    },
    chipRow: { flexDirection: "row", marginTop: 4 },
    chipRowContent: { paddingRight: 20 },
    selectableChip: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
        marginRight: 8,
        flexDirection: 'row',
        alignItems: 'center',
    },
    selectableChipText: { fontSize: 13.5, fontWeight: "600" },
    bottomSaveBtn: {
        borderRadius: 14,
        padding: 16,
        alignItems: "center",
        flexDirection: 'row',
        justifyContent: 'center',
        marginTop: 8,
        marginBottom: 24,
        elevation: 4,
    },
    bottomSaveBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
    saveBtnDisabled: { opacity: 0.6 },
    subSectionTitle: { fontSize: 15, fontWeight: "700", marginBottom: 16, marginLeft: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },

    pickerTrigger: { height: 56, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 16, justifyContent: 'center', marginBottom: 12 },
    pickerValueRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 },
    pickerValue: { fontSize: 15, fontWeight: '600' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '80%' },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
    modalTitle: { fontSize: 18, fontWeight: '800' },
    optionItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1 },
    optionLabel: { fontSize: 16, fontWeight: '600' },
});

function MultiSelectButton({
    values, options, onToggle,
}: {
    values: string[]; options: { label: string, value: string }[]; onToggle: (v: string) => void;
}) {
    const { theme } = useTheme();
    if (options.length === 0) return <Text style={{ color: theme.textSecondary, fontSize: 13, padding: 8 }}>No options available</Text>;

    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
            {options.map((opt, idx) => (
                <PressableChip
                    key={`${opt.value || idx}-${idx}`}
                    label={opt.label}
                    isSelected={values.includes(opt.value)}
                    onSelect={() => onToggle(opt.value)}
                />
            ))}
        </ScrollView>
    );
}
