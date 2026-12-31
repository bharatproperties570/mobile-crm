import React, { useState, useEffect } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    Switch,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import api from "@/services/api";
import { getCompanyById, updateCompany } from "@/services/companies.service";
import { getCompanyGroups } from "@/services/companyGroups.service";
import { deleteDetailSnapshot } from "@/utils/detailCache";
import { SyncEvents, emitSyncEvent } from "@/utils/sync-events";
import { useTheme, SPACING } from "@/context/ThemeContext";
import { MultiSearchableDropdown } from "@/components/MultiSearchableDropdown";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import {
    FormSectionHeader,
    FormField,
    FormInput,
    FormSelectButton,
    FormStickyFooter,
} from "@/components/form/FormPrimitives";

const SectionHeader = FormSectionHeader;
const Field = FormField;
const Input = FormInput;
const SelectButton = FormSelectButton;

const RELATIONSHIP_OPTIONS = [
    { label: "Developer", value: "Developer" },
    { label: "Channel Partner", value: "Channel Partner" },
    { label: "Land Owner", value: "Land Owner" },
    { label: "Vendor", value: "Vendor" },
    { label: "Institutional Owner", value: "Institutional Owner" },
    { label: "Other", value: "Other" },
];

const AGREEMENT_STATUS_OPTIONS = [
    { label: "Active", value: "Active" },
    { label: "Pending", value: "Pending" },
    { label: "Expired", value: "Expired" },
    { label: "Not Signed", value: "Not Signed" },
];

const toId = (val: any): string => {
    if (!val) return "";
    if (typeof val === "object") return String(val._id || val.id || "");
    return String(val);
};

const toDateInput = (val: any): string => {
    if (!val) return "";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
    return d.toISOString().slice(0, 10);
};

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
    companySubCategory: string;
    relationshipType: string;
    description: string;
    gstNumber: string;
    panNumber: string;
    cinNumber: string;
    reraNumber: string;
    source: string;
    subSource: string;
    companySize: string;
    annualTurnover: string;
    isPreferredPartner: boolean;
    isVerifiedBroker: boolean;
    partnerScore: string;
    commissionAgreementStatus: string;
    creditLimit: string;
    outstandingAmount: string;
    agreementType: string;
    standardCommission: string;
    agreementNumber: string;
    agreementStartDate: string;
    agreementEndDate: string;
    agreementRenewalDate: string;
    paymentTerms: string;
    signatoryName: string;
    signatoryDesignation: string;
    signatoryMobile: string;
    signatoryEmail: string;
    hNo: string;
    street: string;
    area: string;
    city: string;
    state: string;
    pinCode: string;
    country: string;
    employees: any[];
    groups: string[];
    team: string;
    teams: string[];
    owner: string;
    visibleTo: string;
}

const INITIAL: CompanyForm = {
    name: "",
    registrationNo: "",
    website: "",
    phone1: "",
    phone2: "",
    email1: "",
    email2: "",
    companyType: "",
    industry: "",
    companySubCategory: "",
    relationshipType: "Developer",
    description: "",
    gstNumber: "",
    panNumber: "",
    cinNumber: "",
    reraNumber: "",
    source: "",
    subSource: "",
    companySize: "",
    annualTurnover: "",
    isPreferredPartner: false,
    isVerifiedBroker: false,
    partnerScore: "50",
    commissionAgreementStatus: "Not Signed",
    creditLimit: "",
    outstandingAmount: "",
    agreementType: "",
    standardCommission: "",
    agreementNumber: "",
    agreementStartDate: "",
    agreementEndDate: "",
    agreementRenewalDate: "",
    paymentTerms: "",
    signatoryName: "",
    signatoryDesignation: "",
    signatoryMobile: "",
    signatoryEmail: "",
    hNo: "",
    street: "",
    area: "",
    city: "",
    state: "",
    pinCode: "",
    country: "India",
    employees: [],
    groups: [],
    team: "",
    teams: [],
    owner: "",
    visibleTo: "Everyone",
};

export default function AddCompanyScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id?: string }>();
    const isEditMode = Boolean(id);
    const { theme } = useTheme();
    const [form, setForm] = useState<CompanyForm>(INITIAL);
    const [loadingExisting, setLoadingExisting] = useState(isEditMode);
    const [saving, setSaving] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

    const [sources, setSources] = useState<{ label: string; value: string }[]>([]);
    const [subSources, setSubSources] = useState<{ label: string; value: string; parent?: string }[]>([]);
    const [companyTypes, setCompanyTypes] = useState<{ label: string; value: string }[]>([]);
    const [industries, setIndustries] = useState<{ label: string; value: string }[]>([]);
    const [profCategories, setProfCategories] = useState<{ label: string; value: string }[]>([]);
    const [profSubCategories, setProfSubCategories] = useState<{ label: string; value: string }[]>([]);
    const [profDesignations, setProfDesignations] = useState<{ label: string; value: string }[]>([]);
    const [teams, setTeams] = useState<{ label: string; value: string }[]>([]);
    const [groupOptions, setGroupOptions] = useState<{ label: string; value: string }[]>([]);
    const [users, setUsers] = useState<any[]>([]);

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
                    const res = await api.get("/lookups", { params: { lookup_type: type, limit: 1000 } });
                    return (
                        res.data?.data?.map((l: any) => ({
                            label: l.lookup_value,
                            value: l._id,
                            parent: typeof l.parent_lookup_id === "object" ? l.parent_lookup_id?._id : l.parent_lookup_id,
                        })) || []
                    );
                };

                const [src, subSrc, cTypes, indList, pCat, pSubCat, pDesig, teamsRes, usersRes, grpRes] = await Promise.all([
                    fetchLookup("Source").catch(() => []),
                    fetchLookup("SubSource").catch(() => []),
                    fetchLookup("CompanyType").catch(() => []),
                    fetchLookup("Industry").catch(() => []),
                    fetchLookup("ProfessionalCategory").catch(() => []),
                    fetchLookup("ProfessionalSubCategory").catch(() => []),
                    fetchLookup("ProfessionalDesignation").catch(() => []),
                    api.get("/teams").catch(() => ({ data: { data: [] } })),
                    api.get("/users", { params: { limit: 100 } }).catch(() => ({ data: { data: [] } })),
                    getCompanyGroups().catch(() => ({ data: { data: [] } })),
                ]);

                setSources(src);
                setSubSources(subSrc);
                setCompanyTypes(cTypes);
                setIndustries(indList);
                setProfCategories(pCat);
                setProfSubCategories(pSubCat);
                setProfDesignations(pDesig);

                if (teamsRes.data?.data) {
                    setTeams(teamsRes.data.data.map((t: any) => ({ label: t.name, value: t._id })));
                    if (!isEditMode) {
                        const sales = teamsRes.data.data.find((t: any) => t.name === "Sales");
                        if (sales) setForm((f) => (f.teams.length ? f : { ...f, teams: [sales._id] }));
                    }
                }
                if (usersRes.data?.data) {
                    setUsers(Array.isArray(usersRes.data.data) ? usersRes.data.data : []);
                }
                const grpRows = grpRes?.data?.data || grpRes?.data || [];
                if (Array.isArray(grpRows)) {
                    setGroupOptions(grpRows.map((g: any) => ({ label: g.name, value: g._id })));
                }
            } catch (err) {
                console.error("Failed to load company system data:", err);
            }
        };
        fetchSystemData();
    }, [isEditMode]);

    useEffect(() => {
        if (!id) return;
        let cancelled = false;
        const hydrate = async () => {
            setLoadingExisting(true);
            try {
                const res = await getCompanyById(String(id));
                const comp = res?.data || res;
                if (!comp || cancelled) return;
                const reg = comp.addresses?.registeredOffice || {};
                const ag = comp.agreementDetails || {};
                const sig = comp.authorizedSignatory || {};
                setForm({
                    name: comp.name || "",
                    registrationNo: comp.registrationNo || "",
                    website: comp.website || comp.websiteUrl || "",
                    phone1: comp.phones?.[0]?.phoneNumber || "",
                    phone2: comp.phones?.[1]?.phoneNumber || "",
                    email1: comp.emails?.[0]?.address || "",
                    email2: comp.emails?.[1]?.address || "",
                    companyType: toId(comp.companyType),
                    industry: toId(comp.industry),
                    companySubCategory: typeof comp.companySubCategory === "object" ? comp.companySubCategory?.lookup_value || "" : comp.companySubCategory || "",
                    relationshipType: comp.relationshipType || "Developer",
                    description: comp.description || "",
                    gstNumber: comp.gstNumber || "",
                    panNumber: comp.panNumber || "",
                    cinNumber: comp.cinNumber || "",
                    reraNumber: comp.reraNumber || "",
                    source: toId(comp.source),
                    subSource: toId(comp.subSource),
                    companySize: comp.companySize || "",
                    annualTurnover: comp.annualTurnover || "",
                    isPreferredPartner: Boolean(comp.isPreferredPartner),
                    isVerifiedBroker: Boolean(comp.isVerifiedBroker),
                    partnerScore: comp.partnerScore !== undefined && comp.partnerScore !== null ? String(comp.partnerScore) : "50",
                    commissionAgreementStatus: comp.commissionAgreementStatus || "Not Signed",
                    creditLimit: comp.creditLimit ? String(comp.creditLimit) : "",
                    outstandingAmount: comp.outstandingAmount ? String(comp.outstandingAmount) : "",
                    agreementType: ag.agreementType || "",
                    standardCommission: ag.standardCommission || "",
                    agreementNumber: ag.agreementNumber || "",
                    agreementStartDate: toDateInput(ag.startDate),
                    agreementEndDate: toDateInput(ag.validUntil || ag.endDate),
                    agreementRenewalDate: toDateInput(ag.renewalDate),
                    paymentTerms: ag.paymentTerms || ag.terms || "",
                    signatoryName: sig.name || "",
                    signatoryDesignation: typeof sig.designation === "object" ? sig.designation?.lookup_value || "" : sig.designation || "",
                    signatoryMobile: sig.mobile || "",
                    signatoryEmail: sig.email || "",
                    hNo: reg.hNo || "",
                    street: reg.street || "",
                    area: reg.area || "",
                    city: typeof reg.city === "object" ? reg.city?.lookup_value || "" : reg.city || "",
                    state: typeof reg.state === "object" ? reg.state?.lookup_value || "" : reg.state || "",
                    pinCode: reg.pinCode || reg.pincode || "",
                    country: typeof reg.country === "object" ? reg.country?.lookup_value || "India" : reg.country || "India",
                    employees: Array.isArray(comp.employees) ? comp.employees : [],
                    groups: Array.isArray(comp.groups) ? comp.groups.map(toId).filter(Boolean) : [],
                    team: toId(comp.team),
                    teams: Array.isArray(comp.teams) ? comp.teams.map(toId).filter(Boolean) : comp.team ? [toId(comp.team)] : [],
                    owner: toId(comp.owner),
                    visibleTo: comp.visibleTo || "Everyone",
                });
            } catch (err: any) {
                const msg = err?.response?.data?.error || "Failed to load company record for editing.";
                Alert.alert("Error", msg);
            } finally {
                if (!cancelled) setLoadingExisting(false);
            }
        };
        hydrate();
        return () => {
            cancelled = true;
        };
    }, [id]);

    useEffect(() => {
        const searchContacts = async () => {
            if (employeeSearch.length < 2) {
                setSearchResults([]);
                return;
            }
            setSearching(true);
            try {
                const res = await api.get("/contacts/search/duplicates", {
                    params: { name: employeeSearch, phone: employeeSearch },
                });
                if (res.data?.success) {
                    const results = res.data.data.filter(
                        (c: any) => !form.employees.some((emp) => (emp._id || emp.id) === (c._id || c.id))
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
            isNew: true,
        };
        setForm((prev) => ({ ...prev, employees: [newEmployee, ...prev.employees] }));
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
            const getValidHexId = (val: string) => (/^[a-f0-9]{24}$/i.test(String(val || "")) ? val : undefined);
            const payload: Record<string, any> = {
                name: form.name.trim(),
                registrationNo: form.registrationNo.trim() || undefined,
                website: form.website.trim() || undefined,
                companySize: form.companySize || undefined,
                annualTurnover: form.annualTurnover.trim() || undefined,
                relationshipType: form.relationshipType || "Developer",
                companySubCategory: form.companySubCategory.trim() || undefined,
                phones: [
                    ...(form.phone1.trim() ? [{ phoneCode: "+91", phoneNumber: form.phone1.trim(), type: "Work" }] : []),
                    ...(form.phone2.trim() ? [{ phoneCode: "+91", phoneNumber: form.phone2.trim(), type: "Work" }] : []),
                ],
                emails: [
                    ...(form.email1.trim() ? [{ address: form.email1.trim(), type: "Work" }] : []),
                    ...(form.email2.trim() ? [{ address: form.email2.trim(), type: "Work" }] : []),
                ],
                description: form.description.trim() || undefined,
                companyType: getValidHexId(form.companyType) || form.companyType || undefined,
                industry: getValidHexId(form.industry) || form.industry || undefined,
                gstNumber: form.gstNumber.trim() || undefined,
                panNumber: form.panNumber.trim().toUpperCase() || undefined,
                cinNumber: form.cinNumber.trim().toUpperCase() || undefined,
                reraNumber: form.reraNumber.trim().toUpperCase() || undefined,
                source: getValidHexId(form.source),
                subSource: getValidHexId(form.subSource),
                isPreferredPartner: Boolean(form.isPreferredPartner),
                isVerifiedBroker: Boolean(form.isVerifiedBroker),
                partnerScore: Math.max(0, Math.min(100, Number(form.partnerScore) || 0)),
                commissionAgreementStatus: form.commissionAgreementStatus || "Not Signed",
                creditLimit: form.creditLimit !== "" ? Number(form.creditLimit) || 0 : undefined,
                outstandingAmount: form.outstandingAmount !== "" ? Number(form.outstandingAmount) || 0 : undefined,
                authorizedSignatory:
                    form.signatoryName || form.signatoryMobile || form.signatoryEmail || form.signatoryDesignation
                        ? {
                              name: form.signatoryName.trim() || undefined,
                              designation: form.signatoryDesignation.trim() || undefined,
                              mobile: form.signatoryMobile.trim() || undefined,
                              email: form.signatoryEmail.trim() || undefined,
                          }
                        : undefined,
                agreementDetails:
                    form.agreementType ||
                    form.standardCommission ||
                    form.agreementNumber ||
                    form.agreementStartDate ||
                    form.agreementEndDate ||
                    form.agreementRenewalDate ||
                    form.paymentTerms
                        ? {
                              agreementType: form.agreementType.trim() || undefined,
                              standardCommission: form.standardCommission.trim() || undefined,
                              agreementNumber: form.agreementNumber.trim() || undefined,
                              startDate: form.agreementStartDate || undefined,
                              endDate: form.agreementEndDate || undefined,
                              validUntil: form.agreementEndDate || undefined,
                              renewalDate: form.agreementRenewalDate || undefined,
                              paymentTerms: form.paymentTerms.trim() || undefined,
                          }
                        : undefined,
                addresses: {
                    registeredOffice: {
                        hNo: form.hNo.trim() || undefined,
                        street: form.street.trim() || undefined,
                        area: form.area.trim() || undefined,
                        city: form.city.trim() || undefined,
                        state: form.state.trim() || undefined,
                        pinCode: form.pinCode.trim() || undefined,
                        country: form.country.trim() || undefined,
                    },
                },
                employees: form.employees.map((emp) => emp._id || emp.id || emp).filter(Boolean),
                groups: form.groups,
                team: form.teams[0] || form.team || undefined,
                teams: form.teams,
                owner: form.owner || undefined,
                visibleTo: form.visibleTo || "Everyone",
            };

            if (isEditMode && id) {
                await updateCompany(String(id), payload);
                await deleteDetailSnapshot("company", String(id));
                emitSyncEvent(SyncEvents.COMPANY_UPDATED, { id: String(id) });
                Alert.alert("Updated", "Company profile updated successfully.", [
                    { text: "OK", onPress: () => (router.canGoBack() ? router.back() : router.replace(`/(tabs)/companies`)) },
                ]);
            } else {
                await api.post("/companies", payload);
                Alert.alert("Success", "Company created successfully!", [
                    { text: "OK", onPress: () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/companies")) },
                ]);
            }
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
                    title={isEditMode ? "Edit Company" : "Create Company"}
                    subtitle={isEditMode ? "Account-360 Corporate & Partner Profile" : "Corporate Entity"}
                    badgeLabel={isEditMode ? "Edit" : "New"}
                    badgeColor="#2563EB"
                    onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/companies"))}
                />

                {loadingExisting ? (
                    <View style={styles.loadingCenter}>
                        <ActivityIndicator size="large" color={theme.primary || "#2563EB"} />
                        <Text style={[styles.hintText, { color: theme.textSecondary }]}>Loading company profile...</Text>
                    </View>
                ) : (
                    <ScrollView
                        style={styles.content}
                        contentContainerStyle={[styles.scroll, { paddingBottom: 110 }]}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        <SectionHeader title="Basic Information" icon="🏢" subtitle="Primary organizational & statutory KYC details" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <Field required>
                                <Input label="Company Name" value={form.name} onChangeText={set("name")} placeholder="Tech Innovators Inc." />
                            </Field>
                            <Field label="Relationship Type">
                                <SelectButton value={form.relationshipType} options={RELATIONSHIP_OPTIONS} onSelect={set("relationshipType")} />
                            </Field>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Registration No" value={form.registrationNo} onChangeText={set("registrationNo")} placeholder="U12345DL..." />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Website" value={form.website} onChangeText={set("website")} placeholder="https://example.com" keyboardType="url" />
                                </View>
                            </View>
                            <Field required>
                                <Input label="Primary Mobile" value={form.phone1} onChangeText={set("phone1")} placeholder="+91 98765 43210" keyboardType="phone-pad" icon="call-outline" />
                            </Field>
                            <Field>
                                <Input label="Primary Email" value={form.email1} onChangeText={set("email1")} placeholder="contact@company.com" keyboardType="email-address" icon="mail-outline" />
                            </Field>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="GSTIN" value={form.gstNumber} onChangeText={set("gstNumber")} placeholder="07ABCDE1234F1Z5" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="PAN" value={form.panNumber} onChangeText={set("panNumber")} placeholder="ABCDE1234F" />
                                </View>
                            </View>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="CIN Number" value={form.cinNumber} onChangeText={set("cinNumber")} placeholder="U45201DL..." />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="RERA Number" value={form.reraNumber} onChangeText={set("reraNumber")} placeholder="HRERA-PKL-..." />
                                </View>
                            </View>
                            <Field>
                                <Input label="Sub-Category" value={form.companySubCategory} onChangeText={set("companySubCategory")} placeholder="Residential Luxury, Commercial..." />
                            </Field>
                            <Field label="Company Size">
                                <SelectButton value={form.companySize} options={["1-10", "11-50", "51-200", "201-500", "500+"].map((s) => ({ label: s, value: s }))} onSelect={set("companySize")} />
                            </Field>
                            <Field>
                                <Input label="Annual Turnover" value={form.annualTurnover} onChangeText={set("annualTurnover")} placeholder="e.g. 50 Cr" icon="cash-outline" />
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

                        <SectionHeader title="Partner & Agreements" icon="🤝" subtitle="Commission terms, partner tier & credit exposure" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <View style={styles.toggleRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.toggleTitle, { color: theme.textPrimary || theme.text }]}>Preferred Partner</Text>
                                    <Text style={[styles.toggleSub, { color: theme.textSecondary }]}>Priority partner badge across CRM & matching</Text>
                                </View>
                                <Switch value={form.isPreferredPartner} onValueChange={set("isPreferredPartner")} />
                            </View>
                            <View style={styles.toggleRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.toggleTitle, { color: theme.textPrimary || theme.text }]}>Verified Partner / Broker</Text>
                                    <Text style={[styles.toggleSub, { color: theme.textSecondary }]}>KYC & statutory compliance verified</Text>
                                </View>
                                <Switch value={form.isVerifiedBroker} onValueChange={set("isVerifiedBroker")} />
                            </View>

                            <Field label="Commission Agreement Status">
                                <SelectButton value={form.commissionAgreementStatus} options={AGREEMENT_STATUS_OPTIONS} onSelect={set("commissionAgreementStatus")} />
                            </Field>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Agreement Type" value={form.agreementType} onChangeText={set("agreementType")} placeholder="Exclusive Mandate" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Standard Commission" value={form.standardCommission} onChangeText={set("standardCommission")} placeholder="2% + GST" />
                                </View>
                            </View>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Agreement No" value={form.agreementNumber} onChangeText={set("agreementNumber")} placeholder="MOU-2026-01" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Partner Score (0-100)" value={form.partnerScore} onChangeText={set("partnerScore")} keyboardType="number-pad" placeholder="75" />
                                </View>
                            </View>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Credit Limit (INR)" value={form.creditLimit} onChangeText={set("creditLimit")} keyboardType="number-pad" placeholder="5000000" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Outstanding (INR)" value={form.outstandingAmount} onChangeText={set("outstandingAmount")} keyboardType="number-pad" placeholder="0" />
                                </View>
                            </View>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Start Date (YYYY-MM-DD)" value={form.agreementStartDate} onChangeText={set("agreementStartDate")} placeholder="2026-01-01" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="End Date (YYYY-MM-DD)" value={form.agreementEndDate} onChangeText={set("agreementEndDate")} placeholder="2026-12-31" />
                                </View>
                            </View>
                            <Field>
                                <Input label="Payment Terms" value={form.paymentTerms} onChangeText={set("paymentTerms")} placeholder="Net 30 days on booking clearance" />
                            </Field>
                        </View>

                        <SectionHeader title="Authorized Signatory" icon="🛡️" subtitle="Legal signing point of contact" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Signatory Name" value={form.signatoryName} onChangeText={set("signatoryName")} placeholder="Vikram Sethi" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Designation" value={form.signatoryDesignation} onChangeText={set("signatoryDesignation")} placeholder="Managing Director" />
                                </View>
                            </View>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}>
                                    <Input label="Signatory Mobile" value={form.signatoryMobile} onChangeText={set("signatoryMobile")} placeholder="9811223399" keyboardType="phone-pad" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Input label="Signatory Email" value={form.signatoryEmail} onChangeText={set("signatoryEmail")} placeholder="director@company.in" keyboardType="email-address" />
                                </View>
                            </View>
                        </View>

                        <SectionHeader title="Source Details" icon="📣" subtitle="Lead acquisition tracking" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <Field label="Lead Source">
                                <SelectButton value={form.source} options={sources} onSelect={(v) => setForm((f) => ({ ...f, source: v, subSource: "" }))} />
                            </Field>
                            {form.source ? (
                                <Field label="Sub Source">
                                    <SelectButton
                                        value={form.subSource}
                                        options={subSources.filter((s) => !form.source || !s.parent || s.parent === form.source)}
                                        onSelect={set("subSource")}
                                    />
                                </Field>
                            ) : null}
                        </View>

                        <SectionHeader title="Key Contacts / Employees" icon="👥" subtitle="Link contacts to this organization" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <Field>
                                <Input label="Search Contacts" value={employeeSearch} onChangeText={setEmployeeSearch} placeholder="Type name or phone..." icon="search-outline" />
                                {searching && <ActivityIndicator style={{ marginTop: 12 }} size="small" color="#2563EB" />}
                            </Field>
                            {employeeSearch.length >= 2 && searchResults.length > 0 && !selectedContact && (
                                <View style={[styles.searchResultsContainer, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                                    {searchResults.slice(0, 5).map((c) => (
                                        <TouchableOpacity key={c._id} style={[styles.searchResultItem, { borderBottomColor: theme.border }]} onPress={() => setSelectedContact(c)}>
                                            <Text style={[styles.searchResultName, { color: theme.textPrimary || theme.text }]}>{c.name || c.fullName}</Text>
                                            <Text style={[styles.searchResultPhone, { color: theme.textSecondary }]}>
                                                {c.mobile || c.phones?.[0]?.number || c.phones?.[0]?.phoneNumber}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                            {selectedContact && (
                                <View style={[styles.selectedContactCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                    <View style={[styles.row, { justifyContent: "space-between", marginBottom: 12 }]}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.selectedContactTitle, { color: theme.textPrimary || theme.text }]}>
                                                Configure Link: {selectedContact.name || selectedContact.fullName}
                                            </Text>
                                        </View>
                                        <TouchableOpacity onPress={() => setSelectedContact(null)}>
                                            <Text style={[styles.cancelLinkText, { color: theme.error || theme.danger }]}>Cancel</Text>
                                        </TouchableOpacity>
                                    </View>
                                    <Field label="Category" required>
                                        <SelectButton value={linkData.category} options={profCategories} onSelect={(val) => setLinkData((p) => ({ ...p, category: val }))} />
                                    </Field>
                                    <Field label="Sub Category" required>
                                        <SelectButton value={linkData.subCategory} options={profSubCategories} onSelect={(val) => setLinkData((p) => ({ ...p, subCategory: val }))} />
                                    </Field>
                                    <Field label="Designation" required>
                                        <SelectButton value={linkData.designation} options={profDesignations} onSelect={(val) => setLinkData((p) => ({ ...p, designation: val }))} />
                                    </Field>
                                    <TouchableOpacity
                                        style={[styles.linkBtn, { backgroundColor: "#2563EB" }, (!linkData.category || !linkData.subCategory || !linkData.designation) && styles.saveBtnDisabled]}
                                        onPress={handleLinkEmployee}
                                    >
                                        <Text style={styles.linkBtnText}>+ Link Employee</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                            {form.employees.length > 0 && (
                                <View style={{ marginTop: 12 }}>
                                    <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Linked Employees ({form.employees.length})</Text>
                                    {form.employees.map((emp, i) => {
                                        const empName = [emp.name, emp.surname].filter(Boolean).join(" ").trim() || emp.fullName || "Contact";
                                        return (
                                            <View key={emp._id || i} style={[styles.linkedEmployeeCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.linkedEmployeeName, { color: theme.textPrimary || theme.text }]}>{empName}</Text>
                                                    <Text style={[styles.linkedEmployeeSubtitle, { color: theme.textSecondary }]}>
                                                        {emp.mobile || emp.phones?.[0]?.number || emp.phones?.[0]?.phoneNumber || "Linked contact"}
                                                    </Text>
                                                </View>
                                                <TouchableOpacity onPress={() => setForm((f) => ({ ...f, employees: f.employees.filter((_, idx) => idx !== i) }))}>
                                                    <Text style={{ color: theme.error || theme.danger || "#EF4444", fontWeight: "bold" }}>Remove</Text>
                                                </TouchableOpacity>
                                            </View>
                                        );
                                    })}
                                </View>
                            )}
                        </View>

                        <SectionHeader title="Registered Office" icon="📍" subtitle="Official communication address" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            <Field><Input label="House / Flat / Office No" value={form.hNo} onChangeText={set("hNo")} placeholder="Office 204, Tower B" /></Field>
                            <Field><Input label="Street / Colony / Sector" value={form.street} onChangeText={set("street")} placeholder="Cyber City" /></Field>
                            <Field><Input label="Area / Locality" value={form.area} onChangeText={set("area")} placeholder="DLF Phase 2" /></Field>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}><Field><Input label="City" value={form.city} onChangeText={set("city")} placeholder="Gurugram" /></Field></View>
                                <View style={{ flex: 1 }}><Field><Input label="State" value={form.state} onChangeText={set("state")} placeholder="Haryana" /></Field></View>
                            </View>
                            <Field><Input label="Pin Code" value={form.pinCode} onChangeText={set("pinCode")} placeholder="122002" keyboardType="number-pad" /></Field>
                        </View>

                        <SectionHeader title="System Assignment & Groups" icon="⚙️" subtitle="Internal routing, groups & ownership" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg || theme.card, borderColor: theme.border }]}>
                            {groupOptions.length > 0 && (
                                <Field label="Company Groups">
                                    <TouchableOpacity
                                        style={[styles.inputWrapper, { backgroundColor: theme.inputBg || theme.background, borderColor: theme.border, paddingHorizontal: 16 }]}
                                        onPress={() => setActiveDropdown("groups")}
                                    >
                                        <View style={styles.row}>
                                            <Ionicons name="albums-outline" size={18} color={theme.textMuted || theme.textSecondary} />
                                            <Text style={{ color: form.groups.length ? (theme.textPrimary || theme.text) : (theme.textMuted || theme.textSecondary), fontSize: 15, fontWeight: "600" }}>
                                                {form.groups.length ? `${form.groups.length} Group(s) Selected` : "Select Company Groups..."}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                </Field>
                            )}

                            <Field required label="Assigned Teams">
                                <TouchableOpacity
                                    style={[styles.inputWrapper, { backgroundColor: theme.inputBg || theme.background, borderColor: theme.border, paddingHorizontal: 16 }]}
                                    onPress={() => setActiveDropdown("teams")}
                                >
                                    <View style={styles.row}>
                                        <Ionicons name="people-outline" size={18} color={theme.textMuted || theme.textSecondary} />
                                        <Text style={{ color: form.teams?.length ? (theme.textPrimary || theme.text) : (theme.textMuted || theme.textSecondary), fontSize: 15, fontWeight: "600" }}>
                                            {form.teams?.length ? `${form.teams.length} Teams Selected` : "Select Teams..."}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            </Field>

                            <Field label="Owner">
                                <SelectButton
                                    value={form.owner}
                                    options={users
                                        .filter((u) => {
                                            if (!form.teams?.length) return true;
                                            const uTeamIds = Array.isArray(u.teams)
                                                ? u.teams.map((t: any) => t?._id || t)
                                                : u.team
                                                  ? [u.team?._id || u.team]
                                                  : [];
                                            return form.teams.some((tid) => uTeamIds.includes(tid));
                                        })
                                        .map((u) => ({ label: u.fullName || u.name, value: u._id }))}
                                    onSelect={set("owner")}
                                />
                            </Field>
                            <Field label="Data Visibility">
                                <SelectButton
                                    value={form.visibleTo}
                                    options={[
                                        { label: "Everyone", value: "Everyone" },
                                        { label: "Team", value: "Team" },
                                        { label: "Private", value: "Private" },
                                    ]}
                                    onSelect={set("visibleTo")}
                                />
                            </Field>
                        </View>
                    </ScrollView>
                )}

                <FormStickyFooter
                    primaryLabel={isEditMode ? "Save Company Changes" : "Create Company Profile"}
                    onPrimaryPress={handleSave}
                    primaryLoading={saving}
                    primaryDisabled={saving || loadingExisting}
                    primaryIcon="business-outline"
                />

                <MultiSearchableDropdown
                    visible={activeDropdown === "teams"}
                    onClose={() => setActiveDropdown(null)}
                    options={teams}
                    selectedValues={form.teams || []}
                    onToggle={(tid) => {
                        const current = form.teams || [];
                        const newList = current.includes(tid) ? current.filter((i: string) => i !== tid) : [...current, tid];
                        setForm((f) => ({ ...f, teams: newList, owner: "" }));
                    }}
                    placeholder="Select Assigned Teams"
                />
                <MultiSearchableDropdown
                    visible={activeDropdown === "groups"}
                    onClose={() => setActiveDropdown(null)}
                    options={groupOptions}
                    selectedValues={form.groups || []}
                    onToggle={(gid) => {
                        const current = form.groups || [];
                        const newList = current.includes(gid) ? current.filter((i: string) => i !== gid) : [...current, gid];
                        setForm((f) => ({ ...f, groups: newList }));
                    }}
                    placeholder="Select Company Groups"
                />
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    loadingCenter: { flex: 1, justifyContent: "center", alignItems: "center", gap: 10 },
    scroll: { padding: 16, paddingBottom: 60 },
    content: { flex: 1 },
    card: { borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    fieldLabel: { fontSize: 12.5, fontWeight: "700", marginBottom: 7, marginLeft: 2 },
    inputWrapper: { position: "relative", height: SPACING.inputHeight, borderRadius: 12, borderWidth: 1, justifyContent: "center" },
    saveBtnDisabled: { opacity: 0.6 },
    toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8, gap: 12 },
    toggleTitle: { fontSize: 14, fontWeight: "700" },
    toggleSub: { fontSize: 11.5, marginTop: 2 },
    searchResultsContainer: { borderWidth: 1.5, borderRadius: 16, marginTop: 8, overflow: "hidden" },
    searchResultItem: { padding: 14, borderBottomWidth: 1 },
    searchResultName: { fontSize: 14.5, fontWeight: "700" },
    searchResultPhone: { fontSize: 12.5, marginTop: 2 },
    hintText: { fontSize: 13, marginTop: 8, fontStyle: "italic" },
    selectedContactCard: { marginTop: 14, padding: 14, borderRadius: 16, borderWidth: 1.5 },
    selectedContactTitle: { fontSize: 14.5, fontWeight: "800", marginBottom: 4 },
    cancelLinkText: { fontSize: 13, fontWeight: "700" },
    linkBtn: { borderRadius: 12, padding: 13, alignItems: "center", marginTop: 8 },
    linkBtnText: { color: "#fff", fontWeight: "800", fontSize: 14 },
    linkedEmployeeCard: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 14, borderWidth: 1, marginTop: 8 },
    linkedEmployeeName: { fontSize: 14.5, fontWeight: "700" },
    linkedEmployeeSubtitle: { fontSize: 12, marginTop: 2 },
});
