import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, Switch, Modal, FlatList, Platform,
    Animated, Pressable, Vibration
} from "react-native";

import { useRouter, useLocalSearchParams } from "expo-router";
import * as Contacts from 'expo-contacts';
import { Ionicons } from "@expo/vector-icons";
import api from "@/services/api";
import GooglePlacesAutocomplete from "@/components/GooglePlacesAutocompleteFixed";
import { getTeams, getTeamMembers } from "@/services/teams.service";
import { getContactById } from "@/services/contacts.service";
import { getLeadById, addLead, updateLead, checkDuplicates } from "@/services/leads.service";
import { validateWithFieldRules } from "@/services/field-rules.service";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useProjects } from "@/context/ProjectContext";
import { useTheme, SPACING } from "@/context/ThemeContext";
import { MultiSearchableDropdown } from "@/components/MultiSearchableDropdown";
import { safeApiCall, safeApiCallSingle } from "@/services/api.helpers";
import { ReferralContactField } from "@/components/form/ReferralContactField";
import { shouldShowReferralContactField } from "@/utils/referralContactFilter";
import { DistributionToast } from "@/components/DistributionToast";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import {
    FormSectionHeader,
    FormField,
    FormInput,
    FormChip,
    FormSelectButton,
    FormStepBar,
    FormStickyFooter,
    useFormTheme,
} from "@/components/form/FormPrimitives";



const LEAD_LOOKUP_TYPES = [
    "Requirement", "Category", "SubCategory", "UnitType",
    "Budget", "Facing", "Direction", "Status", "Stage", "Campaign",
    "Sub Campaign", "Source", "SubSource", "Title"
];

const BUDGET_VALUES = [
    { value: 500000, label: "5 Lakh" },
    { value: 2500000, label: "25 Lakh" },
    { value: 5000000, label: "50 Lakh" },
    { value: 7500000, label: "75 Lakh" },
    { value: 10000000, label: "1 Crore" },
    { value: 15000000, label: "1.5 Crore" },
    { value: 20000000, label: "2 Crore" },
    { value: 25000000, label: "2.5 Crore" },
    { value: 30000000, label: "3 Crore" },
    { value: 35000000, label: "3.5 Crore" },
    { value: 40000000, label: "4 Crore" },
    { value: 45000000, label: "4.5 Crore" },
    { value: 50000000, label: "5 Crore" },
    { value: 55000000, label: "5.5 Crore" },
    { value: 60000000, label: "6 Crore" },
    { value: 70000000, label: "7 Crore" },
    { value: 80000000, label: "8 Crore" },
    { value: 90000000, label: "9 Crore" },
    { value: 100000000, label: "10 Crore" },
    { value: 200000000, label: "20 Crore" },
    { value: 300000000, label: "30 Crore" },
    { value: 500000000, label: "50 Crore" },
    { value: 750000000, label: "75 Crore" },
    { value: 1000000000, label: "100 Crore" }
];

const GOOGLE_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
const FORM_STEPS = ["Requirement", "Location", "Contact", "System"];

// ─── Reusable Components ──────────────────────────────────────────────────────

const SectionHeader = FormSectionHeader;
const Field = FormField;
const Input = FormInput;
const PressableChip = FormChip;
const SelectButton = FormSelectButton;

function FadeInView({ children }: { children: React.ReactNode; delay?: number }) {
    return <View>{children}</View>;
}

function MultiSelectButton({
    values, options, onToggle,
}: {
    values: string[]; options: { label: string, value: string }[]; onToggle: (v: string) => void;
}) {
    const ft = useFormTheme();
    if (options.length === 0) return <Text style={{ color: ft.mutedText, fontSize: 13, padding: 8 }}>No options available</Text>;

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

export default function AddLead() {
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A' || theme.background === '#121212';
    const router = useRouter();
    const params = useLocalSearchParams();
    const { getLookupValue, getLookupsByType, propertyConfig, leadMasterFields, refreshLookups, loading: loadingLookups } = useLookup();
    const { users, teams, loading: loadingUsers, findUser, refreshUsers } = useUsers();
    const { projects, loading: loadingProjects } = useProjects();

    const { 
        id, refContact, prefill, 
        location: pfLocation, price: pfPrice, size: pfSize, 
        unitNo: pfUnitNo, mobile: pfMobile, name: pfName, type: pfType 
    } = params as any; // Cast params to any to match previous usage

    const [step, setStep] = useState(0);
    const [loading, setLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [distributionToast, setDistributionToast] = useState<{
        visible: boolean;
        agentName: string;
        ruleName?: string;
        leadId?: string;
    }>({ visible: false, agentName: "", ruleName: undefined, leadId: undefined });


    const shakeAnim = useRef(new Animated.Value(0)).current;
    const googlePlacesRef = useRef<any>(null);

    const [formData, setFormData] = useState<any>({
        salutation: "Mr.", firstName: "", lastName: "", mobile: "", email: "",
        requirement: "Buy", purpose: "End Use", nri: false,
        propertyType: [], subType: [], unitType: [],
        budget: "", budgetMin: "", budgetMax: "", areaMin: "", areaMax: "", areaMetric: "Sq Yard",
        rentalPreferredTenant: "Any", rentalMoveInDate: "", rentalLeaseMonths: "11", rentalPetsAllowed: false, rentalVegOnly: false,
        facing: [], roadWidth: [], direction: [],
        funding: "", timeline: "", furnishing: "", transactionType: "",
        searchLocation: "", locCity: "", locArea: "", locPinCode: "", locRange: 5,
        projectName: [], projectTowers: [], propertyNo: "", propertyNoEnd: "", unitSelectionMode: "Single",
        project: "", location: "",
        sizeLabel: "", inventoryId: "",
        status: "", source: "", subSource: "", campaign: "", subCampaign: "", referredBy: "",
        owner: "", teams: [], team: "", visibleTo: "Everyone", stage: "Incoming", description: "", tags: [],
        // Profile fields
        fatherName: "", gender: "", maritalStatus: "", birthDate: "", anniversaryDate: "",
        professionCategory: "", professionSubCategory: "", designation: "", company: "", workOffice: ""
    });

    const [units, setUnits] = useState<any[]>([]);
    const [isLoadingUnits, setIsLoadingUnits] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<'unit' | 'teams' | null>(null);
    const [referredByContact, setReferredByContact] = useState<any>(null);

    const categoriesList = useMemo(() => {
        return propertyConfig && Object.keys(propertyConfig).length > 0 
            ? Object.keys(propertyConfig) 
            : ['Residential', 'Commercial', 'Industrial', 'Agricultural', 'Institutional'];
    }, [propertyConfig]);

    const allowedSubCategoryNames = useMemo(() => {
        if (!propertyConfig || !formData.propertyType || formData.propertyType.length === 0) return [];
        const selectedCategoryNames = (formData.propertyType || []).map((id: string) => getLookupValue("Category", id));
        let names: string[] = [];
        selectedCategoryNames.forEach((catName: string) => {
            const catKey = Object.keys(propertyConfig).find(k => k === catName || catName.includes(k) || k.includes(catName));
            const catConfig = propertyConfig[catKey || catName];
            if (catConfig?.subCategories) {
                catConfig.subCategories.forEach((sc: any) => names.push(sc.name));
            }
        });
        return names;
    }, [propertyConfig, formData.propertyType]);

function SearchableDropdown({
    visible, onClose, options, onSelect, placeholder
}: {
    visible: boolean; onClose: () => void; options: { label: string, value: string }[]; onSelect: (v: string) => void; placeholder: string;
}) {
    const { theme } = useTheme();
    const [search, setSearch] = useState("");
    const filtered = (options || []).filter(o =>
        o?.label?.toString().toLowerCase().includes(search.toLowerCase())
    );

    return (
        <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
            <View style={styles.modalOverlay}>
                <View style={[styles.modalContent, { backgroundColor: theme.cardBg }]}>
                    <View style={styles.modalHeader}>
                        <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{placeholder}</Text>
                        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                            <Ionicons name="close" size={26} color={theme.textSecondary} />
                        </TouchableOpacity>
                    </View>
                    <TextInput
                        style={[styles.modalSearchInput, { backgroundColor: theme.inputBg, color: theme.textPrimary }]}
                        placeholder="Search units..."
                        value={search}
                        onChangeText={setSearch}
                        placeholderTextColor={theme.textMuted}
                    />
                    <FlatList
                        data={filtered}
                        keyExtractor={(item, idx) => `${item.value}-${idx}`}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={[styles.modalListItem, { borderBottomColor: theme.border }]} onPress={() => { onSelect(item.value); onClose(); }}>
                                <Text style={[styles.modalListItemText, { color: theme.textPrimary }]}>{item.label}</Text>
                            </TouchableOpacity>
                        )}
                        keyboardShouldPersistTaps="handled"
                    />
                </View>
            </View>
        </Modal>
    );
}

    // ─── Inventory Logic (Senior Professional) ──────────────────────────────────
    useEffect(() => {
        const fetchUnits = async () => {
            // Only fetch if exactly one project is selected for clarity
            if (formData.projectName.length !== 1) {
                setUnits([]);
                return;
            }
            
            setIsLoadingUnits(true);
            try {
                const projName = formData.projectName[0];
                const params = new URLSearchParams();
                params.append('area', projName);
                params.append('limit', '500');
                
                // If specific tower/block is selected
                if (formData.projectTowers.length > 0) {
                    const blockKey = formData.projectTowers[0]; // Take first selected block for unit lookup
                    const blockName = blockKey.split('-').pop(); // Handle "Project-Block" format
                    if (blockName) params.append('block', blockName);
                }

                const response = await api.get(`/inventory?${params.toString()}`);
                if (response.data && response.data.success) {
                    setUnits(response.data.records || response.data.data || []);
                }
            } catch (error) {
                console.error("Error fetching units for Lead:", error);
            } finally {
                setIsLoadingUnits(false);
            }
        };
        fetchUnits();
    }, [formData.projectName, formData.projectTowers]);

    const handleUnitSelect = (unit: any) => {
        setFormData({
            ...formData,
            propertyNo: unit.unitNo || unit.unitNumber,
            inventoryId: unit._id,
            sizeLabel: unit.sizeLabel || `${unit.size} ${unit.sizeUnit}`,
            // Auto-fill requirement area if it's empty
            areaMin: formData.areaMin || String(unit.size || ""),
            areaMax: formData.areaMax || String(unit.size || ""),
            areaMetric: unit.sizeUnit || formData.areaMetric
        });
    };

    const allowedUnitTypeNames = useMemo(() => {
        if (!propertyConfig || !formData.subType || formData.subType.length === 0) return [];
        const selectedSubCategoryNames = (formData.subType || []).map((id: string) => getLookupValue("SubCategory", id));
        let names: string[] = [];
        Object.values(propertyConfig).forEach((catConfig: any) => {
            if (catConfig?.subCategories) {
                catConfig.subCategories.forEach((sc: any) => {
                    const isMatch = selectedSubCategoryNames.some((sn: string) => 
                        sn === sc.name || 
                        sn.startsWith(sc.name + " ") || 
                        sn.includes(sc.name) // fallback for messy data
                    );
                    if (isMatch && sc.types) {
                        sc.types.forEach((t: any) => names.push(t.name));
                    }
                });
            }
        });
        return [...new Set(names)];
    }, [propertyConfig, formData.subType, getLookupValue]);
    // Helper to resolve any value (ID or Name) to a name for UI consistency
    const resolveToName = useCallback((type: string, val: any) => {
        if (!val) return "";
        return getLookupValue(type, val);
    }, [getLookupValue]);

    // Check for duplicate on the fly
    const [duplicateWarn, setDuplicateWarn] = useState<any[]>([]);

    const handleImportContact = async () => {
        const { status } = await Contacts.requestPermissionsAsync();
        if (status === 'granted') {
            const data = await Contacts.presentContactPickerAsync();
            if (data) {
                const phone = data.phoneNumbers?.[0]?.number?.replace(/[^0-9+]/g, '') || '';
                const email = data.emails?.[0]?.email || '';
                setFormData((prev: any) => ({
                    ...prev,
                    firstName: data.firstName || prev.firstName,
                    lastName: data.lastName || prev.lastName,
                    mobile: phone || prev.mobile,
                    email: email || prev.email,
                }));
                Vibration.vibrate(20);
            }
        } else {
            Alert.alert('Permission Denied', 'Please allow contacts access to use this feature.');
        }
    };

    const [duplicates, setDuplicates] = useState<any[]>([]);
    const [isBlocked, setIsBlocked] = useState(false);

    useEffect(() => {
        const loadInitialData = async () => {
            try {
                // Force refresh lookups and users to ensure we have latest backend data (No Mocks!)
                refreshLookups();
                refreshUsers();

                const results = await Promise.all([
                    id ? getLeadById(id) : Promise.resolve(null),
                    refContact ? getContactById(refContact) : Promise.resolve(null),
                ]);

                const existingLead = results[0]?.data || results[0];
                const existingContact = results[1]?.data || results[1];

                if (existingLead) {
                    const l = existingLead;
                    setFormData({
                        salutation: l.salutation || "Mr.",
                        firstName: l.firstName || "",
                        lastName: l.lastName || "",
                        mobile: l.mobile || "",
                        email: l.email || "",
                        requirement: l.requirement?.lookup_value || l.requirement || "Buy",
                        purpose: l.purpose || "End Use",
                        nri: !!l.nri,
                        propertyType: Array.isArray(l.propertyType) ? l.propertyType.map((v: any) => v?._id || v) : (l.propertyType?._id ? [l.propertyType._id] : []),
                        subType: Array.isArray(l.subType) ? l.subType.map((v: any) => v?._id || v) : (l.subType?._id ? [l.subType._id] : []),
                        unitType: Array.isArray(l.unitType) ? l.unitType.map((v: any) => v?._id || v) : (l.unitType?._id ? [l.unitType._id] : []),
                        budget: l.budget?._id || l.budget || "",
                        budgetMin: String(l.budgetMin || ""),
                        budgetMax: String(l.budgetMax || ""),
                        areaMin: String(l.areaMin || ""),
                        areaMax: String(l.areaMax || ""),
                        areaMetric: l.areaMetric || "Sq Yard",
                        rentalPreferredTenant: l.rentalPreferences?.preferredTenantType || l.rentalPreferences?.tenantType || "Any",
                        rentalMoveInDate: l.rentalPreferences?.moveInDate ? String(l.rentalPreferences.moveInDate).slice(0, 10) : "",
                        rentalLeaseMonths: String(l.rentalPreferences?.leaseDurationMonths || "11"),
                        rentalPetsAllowed: Boolean(l.rentalPreferences?.petsAllowed),
                        rentalVegOnly: Boolean(l.rentalPreferences?.vegetarianOnly),
                        facing: Array.isArray(l.facing) ? l.facing.map((v: any) => v?._id || v) : (l.facing?._id ? [l.facing._id] : []),
                        roadWidth: Array.isArray(l.roadWidth) ? l.roadWidth.map((v: any) => v?._id || v) : (l.roadWidth?._id ? [l.roadWidth._id] : []),
                        direction: Array.isArray(l.direction) ? l.direction.map((v: any) => v?._id || v) : (l.direction?._id ? [l.direction._id] : []),
                        funding: l.funding || "",
                        timeline: l.timeline || "",
                        furnishing: l.furnishing || "",
                        transactionType: l.transactionType || "",
                        searchLocation: l.searchLocation || "",
                        locCity: l.locCity || "",
                        locArea: l.locArea || "",
                        locPinCode: l.locPinCode || "",
                        locRange: l.locRange || 5,
                        projectName: Array.isArray(l.projectName) ? l.projectName.map((v: any) => v?._id || v) : (l.projectName?._id ? [l.projectName._id] : []),
                        project: l.project?._id || l.project || "",
                        location: l.location?._id || l.location || "",
                        projectTowers: l.locBlock || [],
                        propertyNo: l.propertyNo || "",
                        propertyNoEnd: l.propertyNoEnd || "",
                        unitSelectionMode: l.unitSelectionMode || "Single",
                        status: l.status?.lookup_value || l.status || "",
                        source: l.source?.lookup_value || l.source || "",
                        subSource: l.subSource?.lookup_value || l.subSource || "",
                        campaign: l.campaign?.lookup_value || l.campaign || "",
                        subCampaign: l.subCampaign?.lookup_value || l.subCampaign || "",
                        referredBy: l.referredBy?._id || l.referredBy || "",
                        owner: l.assignment?.assignedTo?._id || l.assignment?.assignedTo || "",
                        teams: Array.isArray(l.assignment?.team)
                            ? l.assignment.team.map((t: any) => typeof t === 'object' ? (t?._id || t?.id) : t).filter(Boolean)
                            : (l.assignment?.team ? [typeof l.assignment.team === 'object' ? (l.assignment.team?._id || l.assignment.team?.id) : l.assignment.team].filter(Boolean) : []),
                        team: (() => {
                            const first = Array.isArray(l.assignment?.team) ? l.assignment.team[0] : l.assignment?.team;
                            return typeof first === 'object' ? (first?._id || first?.id || "") : (first || "");
                        })(),
                        visibleTo: l.assignment?.visibleTo || "Everyone",
                        stage: l.stage?.lookup_value || l.stage || "",
                        description: l.description || "",
                        tags: l.tags || [],
                    });
                    if (l.referredBy && typeof l.referredBy === "object") {
                        setReferredByContact(l.referredBy);
                    }
                } else if (existingContact) {
                    const c = existingContact;
                    setFormData((prev: any) => ({
                        ...prev,
                        firstName: c.firstName || "",
                        lastName: c.lastName || "",
                        mobile: (c.phones && c.phones[0]?.number) || c.mobile || "",
                        email: (c.emails && c.emails[0]?.address) || c.email || "",
                    }));
                }

                if (!id && prefill === 'true') {
                    setFormData((prev: any) => ({
                        ...prev,
                        firstName: pfName ? pfName.split(' ')[0] : prev.firstName,
                        lastName: pfName ? pfName.split(' ').slice(1).join(' ') : prev.lastName,
                        mobile: pfMobile || prev.mobile,
                        searchLocation: pfLocation || prev.searchLocation,
                        propertyNo: pfUnitNo || prev.propertyNo,
                        areaMin: pfSize || prev.areaMin,
                        budgetMin: pfPrice || prev.budgetMin,
                        requirement: pfType === 'Rent' ? 'Rent' : (pfType === 'Lease' ? 'Lease' : 'Buy'),
                        description: `Intake From Web: ${pfName || 'Unknown'} - ${pfMobile || ''}`
                    }));
                }
            } catch (error) {
                console.error("Failed to load initial data:", error);
                Alert.alert("Error", "Failed to load some form data. Please try again.");
            } finally {
                setLoading(false);
            }
        };

        loadInitialData();
    }, [id, refContact, prefill]);

    useEffect(() => {
        const delayDebounce = setTimeout(async () => {
            if (formData.firstName.length > 2 || formData.mobile.length > 5) {
                try {
                    const res = await checkDuplicates(formData);
                    if (res.success) {
                        setDuplicates(res.data || []);
                        setIsBlocked(res.blockAction === true);
                    }
                } catch (e) { }
            } else {
                setDuplicates([]);
                setIsBlocked(false);
            }
        }, 800);
        return () => clearTimeout(delayDebounce);
    }, [formData.firstName, formData.mobile]);

    const triggerShake = () => {
        Animated.sequence([
            Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
        ]).start();
    };

    const handleNext = () => {
        if (step === 2 && (!formData.firstName || !formData.mobile)) {
            triggerShake();
            Alert.alert("Required Fields", "First Name and Mobile are mandatory.");
            return;
        }
        setStep(s => Math.min(s + 1, FORM_STEPS.length - 1));
    };

    const handleSave = async () => {
        // ── Layer 1: Fast local check (no network needed) ───────────────────
        if (!formData.firstName || !formData.mobile) {
            Alert.alert("Required", "First Name and Mobile are mandatory.");
            return;
        }
        if (isBlocked && !id) {
            Alert.alert("Duplicate Blocked", "This record matches an existing entry and cannot be saved.");
            return;
        }

        setIsSaving(true);
        try {
            const getLookupId = (type: string, val: string) => {
                const list = getLookupsByType(type);
                if (!Array.isArray(list)) return val;
                return list.find((l: any) => l.lookup_value === val)?._id || val;
            };

            const payload = {
                ...formData,
                requirement: getLookupId("Requirement", formData.requirement),
                status: getLookupId("Status", formData.status),
                stage: getLookupId("Stage", formData.stage),
                source: getLookupId("Source", formData.source),
                subSource: getLookupId("SubSource", formData.subSource),
                campaign: getLookupId("Campaign", formData.campaign),
                subCampaign: getLookupId("Sub Campaign", formData.subCampaign),
                referredBy: shouldShowReferralContactField(
                    getLookupValue("Campaign", formData.campaign) || formData.campaign,
                    getLookupValue("Source", formData.source) || formData.source
                )
                    ? (formData.referredBy || null)
                    : null,
                location: formData.location || undefined,
                project: formData.project || undefined,
                locBlock: formData.projectTowers,
                range: formData.locRange ? String(formData.locRange) : undefined,
                budget: formData.budget || undefined,
                budgetMin: formData.budgetMin ? Number(formData.budgetMin) : undefined,
                budgetMax: formData.budgetMax ? Number(formData.budgetMax) : undefined,
                areaMin: formData.areaMin ? Number(formData.areaMin) : undefined,
                areaMax: formData.areaMax ? Number(formData.areaMax) : undefined,
                ...((formData.requirement === "Rent" || formData.requirement === "Lease") ? {
                    rentalPreferences: {
                        preferredTenantType: formData.rentalPreferredTenant || "Any",
                        moveInDate: formData.rentalMoveInDate || undefined,
                        leaseDurationMonths: Number(formData.rentalLeaseMonths || 11),
                        petsAllowed: Boolean(formData.rentalPetsAllowed),
                        vegetarianOnly: Boolean(formData.rentalVegOnly),
                    },
                } : {}),
                assignment: {
                    assignedTo: formData.owner || undefined,
                    team: formData.teams.length > 0 ? formData.teams : (formData.team ? [formData.team] : []),
                    visibleTo: formData.visibleTo || "Everyone"
                }
            };
            delete (payload as any).projectTowers;

            // ── Layer 2: Enterprise Field Rules Validation (Backend Rules) ──
            // Fetches admin-configured mandatory/validation rules from backend.
            // Cached for 5 minutes — no extra latency on repeated form opens.
            const validationResult = await validateWithFieldRules('lead', payload);
            if (!validationResult.isValid) {
                const errorMessages = Object.entries(validationResult.errors)
                    .map(([field, msg]) => `• ${field}: ${msg}`)
                    .join('\n');
                Alert.alert(
                    '❌ Validation Failed',
                    `Please fix the following fields before saving:\n\n${errorMessages}`,
                    [{ text: 'Review', style: 'cancel' }]
                );
                setIsSaving(false);
                return;
            }

            if (__DEV__) {
                console.log('[Lead] Submitting lead payload keys:', Object.keys(payload).length);
            }

            const res = id
                ? await safeApiCallSingle<any>(() => updateLead(id, payload))
                : await safeApiCallSingle<any>(() => addLead(payload));

            if (!res.error) {
                const createdLead = (res.data || res.raw?.data || res.raw) as any;
                const assignedAgent = res.raw?.assignedAgent || createdLead?.assignedAgent;


                if (assignedAgent && assignedAgent.userId && !id) {
                    // ── Distribution Engine fired: show assignment toast ───────────
                    // Resolve agent name from users list (populate if needed)
                    const agentUser = users.find((u: any) =>
                        (u._id || u.id) === (assignedAgent.userId?._id || assignedAgent.userId)
                    );
                    const agentName = agentUser?.fullName || agentUser?.name ||
                        assignedAgent.userId?.fullName || assignedAgent.userId?.name ||
                        "Assigned Agent";

                    setDistributionToast({
                        visible: true,
                        agentName,
                        ruleName: assignedAgent.ruleName,
                        leadId: createdLead?._id,
                    });
                    // Navigation happens on toast dismiss (via onDismiss)
                } else {
                    // Global Sync Dispatch
                    const { emitSyncEvent, SyncEvents } = require("@/utils/sync-events");
                    emitSyncEvent(SyncEvents.LEAD_UPDATED, { id: createdLead?._id || id });

                    Alert.alert("✅ Success", `Lead ${id ? "updated" : "created"} successfully!`);
                    router.replace("/(tabs)/leads");
                }

            } else {
                throw new Error(res.error || "Save failed");
            }
        } catch (error: any) {
            Alert.alert("Error", error.message || "Failed to save lead.");
        } finally {
            setIsSaving(false);
        }
    };

    const renderMultiSelect = (type: string, field: string, allowedNames?: string[]) => {
        let options: { label: string, value: string }[] = [];
        if ((type === "UnitType" || type === "Category" || type === "SubCategory") && allowedNames && allowedNames.length > 0) {
            // Special handling to match what's in Settings > Configuration exactly
            options = allowedNames.map(name => ({ label: name, value: name }));
        } else {
            const list = getLookupsByType(type);
            // Deduplicate by label to avoid doubles like "Plot" in Residential
            const seen = new Set();
            options = (list || [])
                .filter(l => {
                    const val = l.lookup_value || "";
                    if (seen.has(val)) return false;
                    seen.add(val);
                    return true;
                })
                .map(l => ({ label: l.lookup_value, value: l._id }));
            
            if (allowedNames && allowedNames.length > 0) {
                options = options.filter(opt => 
                    allowedNames.some(name => 
                        opt.label === name || 
                        opt.label.startsWith(name + " ") || 
                        opt.label.startsWith(name + "(")
                    )
                );
            }
        }

        // For config-driven types, we need to ensure values in formData (which might be IDs) 
        // match the labels in options (which are clean names from config)
        const currentValues = (formData[field] || []).map((val: any) => 
            (type === "UnitType" || type === "Category" || type === "SubCategory") ? resolveToName(type, val) : val
        );

        return (
            <MultiSelectButton
                values={currentValues}
                options={options}
                onToggle={(val) => {
                    const current = currentValues;
                    const newList = current.includes(val) ? current.filter((i: string) => i !== val) : [...current, val];
                    
                    // Note: Since we are using names as values for UnitType, the newList array 
                    // will contain strings like ["1 Kanal"]. The backend resolveLeadLookup handles these.
                    
                    let nextFormData = { ...formData, [field]: newList };
                    
                    if (field === 'propertyType') {
                        const nextAllowedSub: string[] = newList.length === 0 ? [] : newList.flatMap((id: string) => {
                            const catName = getLookupValue("Category", id);
                            const catKey = Object.keys(propertyConfig || {}).find(k => k === catName || catName.includes(k) || k.includes(catName));
                            return (propertyConfig?.[catKey || catName]?.subCategories || []).map((sc: any) => sc.name);
                        });
                        nextFormData.subType = nextFormData.subType.filter((id: string) => 
                            nextAllowedSub.some(asn => {
                                const val = getLookupValue("SubCategory", id);
                                return val === asn || val.startsWith(asn + " ") || val.includes(asn);
                            })
                        );
                        
                        // Also trigger unitType reset based on the new subType
                        const nextAllowedUnit: string[] = nextFormData.subType.length === 0 ? [] : nextFormData.subType.flatMap((id: string) => {
                            const subName = getLookupValue("SubCategory", id);
                            let names: string[] = [];
                            Object.values(propertyConfig || {}).forEach((catConfig: any) => {
                                (catConfig?.subCategories || []).forEach((sc: any) => {
                                    if (sc.name === subName || subName.startsWith(sc.name + " ") || subName.includes(sc.name)) {
                                        (sc.types || []).forEach((t: any) => names.push(t.name));
                                    }
                                });
                            });
                            return names;
                        });
                        nextFormData.unitType = nextFormData.unitType.filter((id: string) => 
                            nextAllowedUnit.some(aun => {
                                const val = getLookupValue("UnitType", id);
                                return val === aun || val.startsWith(aun + " ") || val.includes(aun);
                            })
                        );
                    } else if (field === 'subType') {
                        const nextAllowedUnit: string[] = newList.length === 0 ? [] : newList.flatMap((id: string) => {
                            const subName = getLookupValue("SubCategory", id);
                            let names: string[] = [];
                            Object.values(propertyConfig || {}).forEach((catConfig: any) => {
                                (catConfig?.subCategories || []).forEach((sc: any) => {
                                    if (sc.name === subName || subName.startsWith(sc.name + " ") || subName.includes(sc.name)) {
                                        (sc.types || []).forEach((t: any) => names.push(t.name));
                                    }
                                });
                            });
                            return names;
                        });
                        nextFormData.unitType = nextFormData.unitType.filter((id: string) => 
                            nextAllowedUnit.some(aun => {
                                const val = getLookupValue("UnitType", id);
                                return val === aun || val.startsWith(aun + " ") || val.includes(aun);
                            })
                        );
                    }

                    setFormData(nextFormData);
                }}
            />
        );
    };

    const renderSingleSelect = (lookupType: string, field: keyof typeof formData, parentId?: string) => {
        const options = getLookupsByType(lookupType)
            .filter(l => !parentId || l.parent_id === parentId || (l as any).parent_lookup_id === parentId)
            .map(l => ({ label: l.lookup_value, value: l._id }));
        return (
            <SelectButton
                value={formData[field]}
                options={options}
                onSelect={(val) => {
                    if (field === 'campaign') {
                        setReferredByContact(null);
                        setFormData({ ...formData, campaign: val, source: '', subSource: '', referredBy: '' });
                    } else if (field === 'source') {
                        setReferredByContact(null);
                        setFormData({ ...formData, source: val, subSource: '', referredBy: '' });
                    } else if (field === 'subSource') {
                        setReferredByContact(null);
                        setFormData({ ...formData, subSource: val, referredBy: '' });
                    } else {
                        setFormData({ ...formData, [field]: val });
                    }
                }}
            />
        );
    };

    const renderLeadMasterSelect = (masterKey: string, field: keyof typeof formData) => {
        if (!leadMasterFields || !leadMasterFields[masterKey]) return renderSingleSelect(masterKey.slice(0, -1), field);
        const options = leadMasterFields[masterKey].map((val: string) => ({ label: val, value: val }));
        return <SelectButton value={formData[field]} options={options} onSelect={(val) => setFormData({ ...formData, [field]: val })} />;
    };

    const renderLeadMasterMultiSelect = (masterKey: string, field: keyof typeof formData, lookupFallback?: string) => {
        let options: {label: string, value: string}[] = [];

        const globalLookups = lookupFallback ? getLookupsByType(lookupFallback) : [];

        if (globalLookups.length > 0) {
            if (leadMasterFields && leadMasterFields[masterKey] && leadMasterFields[masterKey].length > 0) {
                options = globalLookups
                    .filter(l => leadMasterFields[masterKey].includes(l.lookup_value))
                    .map(l => ({ label: l.lookup_value, value: l._id }));
            } else {
                options = globalLookups.map(l => ({ label: l.lookup_value, value: l._id }));
            }
        } else if (leadMasterFields && leadMasterFields[masterKey] && leadMasterFields[masterKey].length > 0) {
            options = leadMasterFields[masterKey].map((val: string) => ({ label: val, value: val }));
        }

        return (
            <MultiSelectButton
                values={formData[field]}
                options={options}
                onToggle={(val) => {
                    const current = formData[field] || [];
                    const newList = current.includes(val) ? current.filter((i: string) => i !== val) : [...current, val];
                    setFormData({ ...formData, [field]: newList });
                }}
            />
        );
    };

    const renderDependentMultiSelect = (type: string, field: string, parentIds: string[]) => {
        let list = getLookupsByType(type);
        if (!Array.isArray(list) || !parentIds || parentIds.length === 0) return <Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: 'italic', padding: 8 }}>Select parent field first</Text>;
        
        const pIds = parentIds.map(id => String(id));
        const filtered = list.filter(item => pIds.includes(String(item.parent_id)));
        
        if (filtered.length === 0) return <Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: 'italic', padding: 8 }}>No options available</Text>;
        const options = filtered.map(l => ({ label: l.lookup_value, value: l._id }));
        return (
            <MultiSelectButton
                values={formData[field]}
                options={options}
                onToggle={(val) => {
                    const current = formData[field] || [];
                    const newList = current.includes(val) ? current.filter((i: string) => i !== val) : [...current, val];
                    setFormData({ ...formData, [field]: newList });
                }}
            />
        );
    };

    const renderStepContent = () => {
        switch (step) {
            case 0: // Requirement
                return (
                    <FadeInView key="step0">
                        <SectionHeader title="Requirement" icon="📋" subtitle="Property needs and budget" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                            <Field label="Type" required>
                                <SelectButton value={formData.requirement} options={["Buy", "Rent", "Lease"].map(r => ({ label: r, value: r }))} onSelect={(v) => setFormData({ ...formData, requirement: v })} />
                            </Field>
                            {(formData.requirement === "Rent" || formData.requirement === "Lease") && (
                                <View style={{ padding: 12, borderRadius: 12, backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4', marginBottom: 14 }}>
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F766E', marginBottom: 8 }}>
                                        Rental &amp; Leasing Preferences
                                    </Text>
                                    <Field label="Tenant Profile">
                                        <SelectButton
                                            value={formData.rentalPreferredTenant || "Any"}
                                            options={["Any", "Family", "Bachelor", "Working Professional", "Corporate"].map(v => ({ label: v, value: v }))}
                                            onSelect={(v) => setFormData({ ...formData, rentalPreferredTenant: v })}
                                        />
                                    </Field>
                                    <View style={styles.row}>
                                        <View style={{ flex: 1 }}>
                                            <Field label="Move-In (YYYY-MM-DD)">
                                                <Input
                                                    value={formData.rentalMoveInDate}
                                                    onChangeText={(v) => setFormData({ ...formData, rentalMoveInDate: v })}
                                                    placeholder="e.g. 2026-06-01"
                                                />
                                            </Field>
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Field label="Lease Term (Months)">
                                                <Input
                                                    value={formData.rentalLeaseMonths}
                                                    onChangeText={(v) => setFormData({ ...formData, rentalLeaseMonths: v })}
                                                    placeholder="11"
                                                    keyboardType="numeric"
                                                />
                                            </Field>
                                        </View>
                                    </View>
                                    <View style={{ flexDirection: 'row', gap: 10 }}>
                                        <PressableChip
                                            label={formData.rentalPetsAllowed ? "Pets Allowed ✓" : "Pets Allowed"}
                                            isSelected={Boolean(formData.rentalPetsAllowed)}
                                            onSelect={() => setFormData({ ...formData, rentalPetsAllowed: !formData.rentalPetsAllowed })}
                                        />
                                        <PressableChip
                                            label={formData.rentalVegOnly ? "Veg Only ✓" : "Veg Only"}
                                            isSelected={Boolean(formData.rentalVegOnly)}
                                            onSelect={() => setFormData({ ...formData, rentalVegOnly: !formData.rentalVegOnly })}
                                        />
                                    </View>
                                </View>
                            )}
                            <Field label="Category">{renderMultiSelect("Category", "propertyType", categoriesList)}</Field>
                            <Field label="Sub Category">
                                {formData.propertyType.length > 0 
                                    ? renderMultiSelect("SubCategory", "subType", allowedSubCategoryNames)
                                    : <Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: 'italic', padding: 8 }}>Select Category first</Text>
                                }
                            </Field>
                            <Field label="Size Type">
                                {formData.subType.length > 0
                                    ? renderMultiSelect("UnitType", "unitType", allowedUnitTypeNames)
                                    : <Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: 'italic', padding: 8 }}>Select Sub Category first</Text>
                                }
                            </Field>
                            <Field label="Budget Range (Min - Max)">
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.budgetScroll}>
                                    {BUDGET_VALUES.map((opt) => (
                                        <PressableChip key={`min-${opt.value}`} label={opt.label} isSelected={formData.budgetMin === String(opt.value)} onSelect={() => setFormData({ ...formData, budgetMin: String(opt.value) })} />
                                    ))}
                                </ScrollView>
                                <View style={{ marginTop: 12 }}>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.budgetScroll}>
                                        {BUDGET_VALUES.filter(opt => !formData.budgetMin || opt.value > Number(formData.budgetMin)).map((opt) => (
                                            <PressableChip key={`max-${opt.value}`} label={opt.label} isSelected={formData.budgetMax === String(opt.value)} onSelect={() => setFormData({ ...formData, budgetMax: String(opt.value) })} />
                                        ))}
                                    </ScrollView>
                                </View>
                            </Field>
                            <View style={styles.row}>
                                <View style={{ flex: 1 }}><Field label="Min Area"><Input value={formData.areaMin} onChangeText={v => setFormData({ ...formData, areaMin: v })} placeholder="Min" keyboardType="numeric" /></Field></View>
                                <View style={{ flex: 1 }}><Field label="Max Area"><Input value={formData.areaMax} onChangeText={v => setFormData({ ...formData, areaMax: v })} placeholder="Max" keyboardType="numeric" /></Field></View>
                            </View>
                            <Field label="Funding">
                                <SelectButton value={formData.funding} options={(leadMasterFields?.fundingTypes || []).map((v: string) => ({ label: v, value: v }))} onSelect={(v) => setFormData({ ...formData, funding: v })} />
                            </Field>
                            <Field label="Timeline">
                                <SelectButton value={formData.timeline} options={(leadMasterFields?.timelines || []).map((v: string) => ({ label: v, value: v }))} onSelect={(v) => setFormData({ ...formData, timeline: v })} />
                            </Field>
                            <Field label="Furnishing">
                                <SelectButton value={formData.furnishing} options={(leadMasterFields?.furnishingStatuses || []).map((v: string) => ({ label: v, value: v }))} onSelect={(v) => setFormData({ ...formData, furnishing: v })} />
                            </Field>
                            <Field label="Transaction Type">
                                <SelectButton value={formData.transactionType} options={(leadMasterFields?.transactionTypes || []).map((v: string) => ({ label: v, value: v }))} onSelect={(v) => setFormData({ ...formData, transactionType: v })} />
                            </Field>

                            {formData.transactionType === "Flexible" && (
                                <FadeInView delay={50}>
                                    <View style={[styles.sliderBox, { backgroundColor: '#2563EB08', borderColor: theme.border, borderWidth: 1, padding: 16, borderRadius: 16, marginTop: -8, marginBottom: 12 }]}>
                                        <View style={[styles.rowAlign, { marginBottom: 12 }]}>
                                            <Text style={{ fontSize: 13, fontWeight: '600', color: theme.textSecondary }}>White Component</Text>
                                            <View style={{ backgroundColor: '#2563EB', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '800', color: '#fff' }}>{formData.flexiblePercentage || 50}%</Text>
                                            </View>
                                        </View>
                                        
                                        {/* Visual Progress Bar to simulate Slider */}
                                        <View style={{ height: 10, backgroundColor: theme.border, borderRadius: 5, overflow: 'hidden', marginBottom: 12 }}>
                                            <View style={{ width: `${formData.flexiblePercentage || 50}%`, height: '100%', backgroundColor: '#2563EB' }} />
                                        </View>

                                        <View style={styles.chipGroup}>
                                            {[20, 30, 40, 50, 60, 70, 80].map(pct => (
                                                <TouchableOpacity 
                                                    key={pct} 
                                                    onPress={() => setFormData({ ...formData, flexiblePercentage: pct })}
                                                    style={{ 
                                                        backgroundColor: formData.flexiblePercentage === pct ? '#2563EB' : theme.inputBg,
                                                        borderColor: formData.flexiblePercentage === pct ? '#2563EB' : theme.border,
                                                        borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10
                                                    }}
                                                >
                                                    <Text style={{ fontSize: 12, fontWeight: '700', color: formData.flexiblePercentage === pct ? '#fff' : theme.textPrimary }}>{pct}%</Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                        
                                        <View style={[styles.rowAlign, { marginTop: 12 }]}>
                                            <Text style={{ fontSize: 11, color: theme.textMuted }}>{100 - (formData.flexiblePercentage || 50)}% Cash Component</Text>
                                            <Text style={{ fontSize: 11, color: theme.textMuted }}>Total 100%</Text>
                                        </View>
                                    </View>
                                </FadeInView>
                            )}
                            <Field label="Facing">{renderLeadMasterMultiSelect("facings", "facing", "Facing")}</Field>
                            <Field label="Direction">{renderLeadMasterMultiSelect("directions", "direction", "Direction")}</Field>
                            <Field label="Road Width">{renderLeadMasterMultiSelect("roadWidths", "roadWidth", "RoadWidth")}</Field>
                            <Field label="Unit Type">{renderLeadMasterMultiSelect("unitTypes", "unitType", "UnitType")}</Field>
                            <Field label="Purpose"><SelectButton value={formData.purpose} options={["End Use", "Investment"].map(v => ({ label: v, value: v }))} onSelect={(v) => setFormData({ ...formData, purpose: v })} /></Field>
                            <View style={[styles.rowAlign, { paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.border, marginTop: 10 }]}>
                                <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginBottom: 0 }]}>NRI Status</Text>
                                <Switch value={formData.nri} onValueChange={v => setFormData({ ...formData, nri: v })} trackColor={{ true: '#2563EB50', false: theme.border }} thumbColor={formData.nri ? '#2563EB' : theme.textMuted} />
                            </View>
                        </View>
                    </FadeInView>
                );
            case 1: // Location
                return (
                    <FadeInView key="step1">
                        <SectionHeader title="Location & Project" icon="📍" subtitle="Preferred areas and developments" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border, zIndex: 9999, elevation: 999 }]}>
                            <Field label="Search Location" style={{ zIndex: 9999, elevation: 999 }}>
                                <View style={[styles.googleSearchContainer, { zIndex: 9999, elevation: 999 }]}>
                                    <GooglePlacesAutocomplete
                                        ref={googlePlacesRef}
                                        placeholder="Area, sector or city..."
                                        minLength={2}
                                        debounce={400}
                                        disableScroll={true}
                                        fetchDetails={true}
                                        keyboardShouldPersistTaps="handled"
                                        onPress={(data: any, details: any = null) => {
                                            if (details) {
                                                const locObj = {
                                                    searchLocation: data.description,
                                                    locCity: details?.address_components?.find((c: any) => c.types.includes("locality"))?.long_name || "",
                                                    locArea: details?.address_components?.find((c: any) => c.types.includes("sublocality"))?.long_name || "",
                                                    location: details?.address_components?.find((c: any) => c.types.includes("sublocality"))?.long_name || details?.address_components?.find((c: any) => c.types.includes("locality"))?.long_name || ""
                                                };
                                                setFormData((prev: any) => ({ ...prev, ...locObj }));
                                            }
                                        }}
                                        onFail={(error: any) => console.error("GooglePlaces Error:", error)}
                                        query={{ 
                                            key: GOOGLE_API_KEY, 
                                            language: "en", 
                                            components: "country:in",
                                            types: "geocode" 
                                        }}
                                        styles={{
                                            textInput: [styles.input, { color: theme.textPrimary, backgroundColor: theme.inputBg, borderRadius: 12, borderWidth: 1, borderColor: theme.border, height: 48, width: '100%' }],
                                            container: { flex: 0, width: '100%', zIndex: 9999 },
                                            listView: { 
                                                position: 'absolute', 
                                                top: 55, 
                                                left: 0, 
                                                right: 0, 
                                                backgroundColor: theme.cardBg, 
                                                borderRadius: 12, 
                                                elevation: 10, 
                                                zIndex: 99999, 
                                                borderWidth: 1, 
                                                borderColor: theme.border 
                                            }
                                        }}

                                        enablePoweredByContainer={false}
                                        textInputProps={{ placeholderTextColor: theme.textMuted }}
                                    />
                                </View>
                            </Field>
                            <Field label={`Range (${formData.locRange} km)`}>
                                <SelectButton value={String(formData.locRange)} options={[1, 5, 10, 25, 50, 100].map(r => ({ label: `${r === 100 ? "100+" : r}km`, value: String(r) }))} onSelect={(v) => setFormData({ ...formData, locRange: Number(v) })} />
                            </Field>
                            <Field label="Shortlisted Projects">
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.projectScroll}>
                                    {Array.isArray(projects) && projects.map((p) => {
                                        const active = formData.projectName.includes(p.name) || formData.project === p._id;
                                        return (
                                            <TouchableOpacity key={p._id} style={[styles.projectCard, { borderColor: theme.border, backgroundColor: theme.cardBg }, active && { borderColor: '#2563EB', backgroundColor: isDark ? 'rgba(37,99,235,0.16)' : '#EFF6FF' }]} onPress={() => {
                                                const newList = active ? formData.projectName.filter((n: string) => n !== p.name) : [...formData.projectName, p.name];
                                                setFormData({ ...formData, projectName: newList, project: newList.length > 0 ? p._id : "" });
                                            }}>
                                                <Text style={[styles.projectText, { color: theme.textPrimary }, active && { color: isDark ? '#60A5FA' : '#2563EB' }]}>{p.name}</Text>
                                                <Text style={[styles.projectSub, { color: theme.textSecondary }]}>{p.address?.city || "Unknown City"}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            </Field>
                            {formData.projectName.length > 0 && (
                                <View>
                                    <Field label="Blocks">
                                        <View style={styles.chipGroup}>
                                            {projects
                                                .filter(p => formData.projectName.includes(p.name))
                                                .flatMap(p => (p.blocks || []).map((b: any) => ({ projectName: p.name, block: typeof b === 'string' ? b : b.name })))
                                                .map((item, idx) => {
                                                    const key = `${item.projectName}-${item.block}`;
                                                    const active = formData.projectTowers.includes(key);
                                                    return <PressableChip key={`${idx}-${item.block}`} label={`${item.block} (${item.projectName})`} isSelected={active} onSelect={() => setFormData({ ...formData, projectTowers: active ? formData.projectTowers.filter((t: string) => t !== key) : [...formData.projectTowers, key] })} />;
                                                })
                                            }
                                        </View>
                                    </Field>
                                    <Field label="Selection Mode"><SelectButton value={formData.unitSelectionMode} options={["Single", "Multiple", "Range"].map(m => ({ label: m, value: m }))} onSelect={(v) => setFormData({ ...formData, unitSelectionMode: v })} /></Field>
                                    
                                    <Field label="Unit Details">
                                        <View style={styles.row}>
                                            {formData.unitSelectionMode === "Range" ? (
                                                <>
                                                    <View style={{ flex: 1 }}><Input label="Start" value={formData.propertyNo} onChangeText={v => setFormData({ ...formData, propertyNo: v })} placeholder="e.g. 1" /></View>
                                                    <View style={{ flex: 1 }}><Input label="End" value={formData.propertyNoEnd} onChangeText={v => setFormData({ ...formData, propertyNoEnd: v })} placeholder="e.g. 10" /></View>
                                                </>
                                            ) : (
                                                formData.unitSelectionMode === "Single" ? (
                                                    <TouchableOpacity 
                                                        style={[styles.inputWrapper, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, paddingHorizontal: 16, justifyContent: 'center' }]} 
                                                        onPress={() => setActiveDropdown('unit')}
                                                    >
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                                            <Text style={{ color: formData.propertyNo ? theme.textPrimary : theme.textMuted, fontSize: 16, fontWeight: '600' }}>
                                                                {formData.propertyNo || "Select Unit"}
                                                            </Text>
                                                            <Ionicons name="chevron-down" size={20} color={theme.textSecondary} />
                                                        </View>
                                                    </TouchableOpacity>
                                                ) : (
                                                    <View style={{ flex: 1 }}><Input label={formData.unitSelectionMode === "Multiple" ? "Unit Nos (CSV)" : "Unit Number"} value={formData.propertyNo} onChangeText={v => setFormData({ ...formData, propertyNo: v })} placeholder={formData.unitSelectionMode === "Multiple" ? "101, 102..." : "e.g. 101"} /></View>
                                                )
                                            )}
                                        </View>
                                    </Field>

                                    {formData.sizeLabel ? (
                                        <FadeInView delay={100}>
                                            <View style={[styles.tagBox, { backgroundColor: isDark ? 'rgba(37,99,235,0.12)' : '#EFF6FF', borderColor: '#2563EB40', borderStyle: 'dashed' }]}>
                                                <View style={styles.rowAlign}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                        <View style={[styles.smallIcon, { backgroundColor: '#2563EB' }]}>
                                                            <Ionicons name="expand" size={14} color="#fff" />
                                                        </View>
                                                        <View>
                                                            <Text style={[styles.tagLabel, { color: theme.textSecondary }]}>Inventory Size</Text>
                                                            <Text style={[styles.tagValue, { color: isDark ? '#60A5FA' : '#2563EB' }]}>{formData.sizeLabel}</Text>
                                                        </View>
                                                    </View>
                                                    {formData.unitSelectionMode === "Single" && (
                                                        <TouchableOpacity onPress={() => setFormData({ ...formData, propertyNo: "", sizeLabel: "", inventoryId: "" })}>
                                                            <Ionicons name="close-circle" size={20} color={theme.textMuted} />
                                                        </TouchableOpacity>
                                                    )}
                                                </View>
                                            </View>
                                        </FadeInView>
                                    ) : (
                                        formData.unitSelectionMode === "Single" && (
                                            <Text style={{ fontSize: 12, color: theme.textMuted, marginLeft: 4, marginTop: -8, fontStyle: 'italic' }}>
                                                Select a unit to auto-fill requirement size
                                            </Text>
                                        )
                                    )}

                                    <SearchableDropdown
                                        visible={activeDropdown === 'unit'}
                                        onClose={() => setActiveDropdown(null)}
                                        placeholder="Select Unit Number"
                                        options={units.map(u => ({ 
                                            label: `${u.unitNo || u.unitNumber} (${u.sizeLabel || (u.size + ' ' + u.sizeUnit)})`, 
                                            value: u._id 
                                        }))}
                                        onSelect={(val) => {
                                            const unit = units.find(u => u._id === val);
                                            if (unit) handleUnitSelect(unit);
                                        }}
                                    />
                                </View>
                            )}
                        </View>
                    </FadeInView>
                );
            case 2: // Contact
                return (
                    <FadeInView key="step2">
                        <SectionHeader title="Contact Info" icon="👤" subtitle="Lead identity and communication" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>
                            {Array.isArray(duplicates) && duplicates.length > 0 && (
                                <View style={[styles.warningBox, { backgroundColor: isDark ? 'rgba(37,99,235,0.12)' : '#EFF6FF', borderLeftColor: '#2563EB' }, isBlocked && { backgroundColor: theme.error + '14', borderLeftColor: theme.error }]}>
                                    <Text style={[styles.warningTitle, { color: isBlocked ? theme.error : (isDark ? '#60A5FA' : '#2563EB') }]}>⚠️ {duplicates.length} Similar record(s) found</Text>
                                    {duplicates.map((d, i) => (
                                        <View key={i} style={styles.dupItemRow}>
                                            <Text style={[styles.dupItem, { color: theme.textPrimary, flex: 1 }]}>{d.firstName} {d.lastName} ({d.mobile || (Array.isArray(d.phones) && d.phones[0]?.number) || "No Mobile"})</Text>
                                            <TouchableOpacity 
                                                style={[styles.importBtn, { backgroundColor: '#2563EB' }]}
                                                onPress={() => {
                                                    setFormData({
                                                        ...formData,
                                                        firstName: d.firstName || formData.firstName,
                                                        lastName: d.lastName || formData.lastName,
                                                        mobile: d.mobile || (Array.isArray(d.phones) && d.phones[0]?.number) || formData.mobile,
                                                        email: d.email || (Array.isArray(d.emails) && d.emails[0]?.address) || formData.email,
                                                    });
                                                    Vibration.vibrate(20);
                                                }}
                                            >
                                                <Text style={styles.importBtnText}>Sync</Text>
                                            </TouchableOpacity>
                                        </View>
                                    ))}
                                </View>
                            )}
                            
                            <TouchableOpacity 
                                style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF', padding: 12, borderRadius: 12, marginBottom: 16, borderWidth: 1, borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE' }}
                                onPress={handleImportContact}
                            >
                                <Ionicons name="person-add" size={20} color={isDark ? '#60A5FA' : '#3B82F6'} style={{ marginRight: 8 }} />
                                <Text style={{ color: isDark ? '#60A5FA' : '#3B82F6', fontWeight: '700', fontSize: 14 }}>Import from Device Contacts</Text>
                            </TouchableOpacity>

                            <View style={styles.row}>
                                <View style={{ width: 100 }}><Input label="Title" value={formData.salutation} onChangeText={v => setFormData({ ...formData, salutation: v })} /></View>
                                <View style={{ flex: 1 }}><Input label="First Name" required value={formData.firstName} onChangeText={v => setFormData({ ...formData, firstName: v })} /></View>
                            </View>
                            <Input label="Last Name" value={formData.lastName} onChangeText={v => setFormData({ ...formData, lastName: v })} />
                            <Input label="Mobile" required keyboardType="phone-pad" icon="call-outline" value={formData.mobile} onChangeText={v => setFormData({ ...formData, mobile: v })} />
                            <Input label="Email" autoCapitalize="none" keyboardType="email-address" icon="mail-outline" value={formData.email} onChangeText={v => setFormData({ ...formData, email: v })} />
                        </View>
                    </FadeInView>
                );
            case 3: // System
                return (
                    <FadeInView key="step3">
                        <SectionHeader title="System & Assignment" icon="⚙️" subtitle="Back-office routing and status" />
                        <View style={[styles.card, { backgroundColor: theme.cardBg, borderColor: theme.border }]}>

                            <Field label="Campaign">
                                {leadMasterFields?.campaigns ? (
                                    <SelectButton
                                        value={formData.campaign}
                                        options={leadMasterFields.campaigns.map((c: any) => ({ label: c.name, value: c.name }))}
                                        onSelect={(val) => {
                                            setReferredByContact(null);
                                            setFormData({ ...formData, campaign: val, source: "", subSource: "", referredBy: "" });
                                        }}
                                    />
                                ) : renderSingleSelect("Campaign", "campaign")}
                            </Field>

                            <Field label="Source">
                                {leadMasterFields?.campaigns && formData.campaign ? (
                                    <SelectButton
                                        value={formData.source}
                                        options={(leadMasterFields?.campaigns?.find((c: any) => c.name === formData.campaign)?.sources || []).map((s: any) => ({ label: s.name, value: s.name }))}
                                        onSelect={(val) => {
                                            setReferredByContact(null);
                                            setFormData({ ...formData, source: val, subSource: "", referredBy: "" });
                                        }}
                                    />
                                ) : renderSingleSelect("Source", "source", formData.campaign)}
                            </Field>

                            <Field label="Sub Source">
                                {leadMasterFields?.campaigns && formData.campaign && formData.source ? (
                                    <SelectButton
                                        value={formData.subSource}
                                        options={(leadMasterFields?.campaigns?.find((c: any) => c.name === formData.campaign)?.sources?.find((s: any) => s.name === formData.source)?.mediums || []).map((m: any) => ({ label: m, value: m }))}
                                        onSelect={(val) => {
                                            setReferredByContact(null);
                                            setFormData({ ...formData, subSource: val, referredBy: "" });
                                        }}
                                    />
                                ) : (formData.source ? renderSingleSelect("SubSource", "subSource", formData.source) : null)}
                            </Field>

                            {shouldShowReferralContactField(
                                getLookupValue("Campaign", formData.campaign) || formData.campaign,
                                getLookupValue("Source", formData.source) || formData.source
                            ) ? (
                                <ReferralContactField
                                    subSource={getLookupValue("SubSource", formData.subSource) || formData.subSource}
                                    value={formData.referredBy}
                                    selectedContact={referredByContact}
                                    onSelect={(contactId, contactObj) => {
                                        setReferredByContact(contactObj);
                                        setFormData({ ...formData, referredBy: contactId || "" });
                                    }}
                                />
                            ) : null}
                            <Field label="Assignment">
                                <Text style={[styles.subLabel, { color: theme.textSecondary }]}>Team(s)</Text>
                                <TouchableOpacity 
                                    activeOpacity={0.7} 
                                    style={[styles.selector, { backgroundColor: theme.inputBg, borderColor: theme.border, marginTop: 8 }]} 
                                    onPress={() => setActiveDropdown('teams')} 
                                >
                                    <Text style={[styles.selectorText, { color: theme.textPrimary }, formData.teams.length === 0 && { color: theme.textMuted }]}>
                                        {formData.teams.length > 0 
                                            ? `${formData.teams.length} Team(s) Selected` 
                                            : "Select Teams (All if empty)"}
                                    </Text>
                                    <Ionicons name="people-outline" size={18} color={theme.textSecondary} />
                                </TouchableOpacity>

                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                                    {formData.teams.map((tid: string) => (
                                        <View key={tid} style={{ backgroundColor: '#2563EB18', borderWidth: 1, borderColor: '#2563EB35', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginRight: 6, marginBottom: 6 }}>
                                            <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#60A5FA' : '#2563EB' }}>{(teams || []).find(t => t._id === tid)?.name || tid}</Text>
                                        </View>
                                    ))}
                                </View>
                                
                                <Text style={[styles.subLabel, { color: theme.textSecondary, marginTop: 16 }]}>User</Text>
                                <SelectButton 
                                    value={formData.owner} 
                                    options={users.filter(u => 
                                        formData.teams.length === 0 || 
                                        formData.teams.some((tid: string) => (u.teams || []).includes(tid) || u.team === tid)
                                    ).map(u => ({ label: u.fullName || u.name, value: u._id }))} 
                                    onSelect={(v) => setFormData({ ...formData, owner: v })} 
                                />
                                
                                <Text style={[styles.subLabel, { color: theme.textSecondary, marginTop: 16 }]}>Visibility Scope</Text>
                                <SelectButton value={formData.visibleTo} options={[{ label: "Everyone", value: "Everyone" }, { label: "Team", value: "Team" }, { label: "Private", value: "Private" }]} onSelect={(v) => setFormData({ ...formData, visibleTo: v })} />
                            </Field>
                            <Input label="Internal Notes" multiline numberOfLines={4} value={formData.description} onChangeText={v => setFormData({ ...formData, description: v })} icon="create-outline" />
                        </View>
                    </FadeInView>
                );
            default: return null;
        }
    };

    // Remove blocking spinner for "Instant Open" experience

    return (
        <View style={[styles.container, { backgroundColor: isDark ? "#121212" : "#F8FAFC" }]}>
            <FormHeroHeader
                title={id ? "Edit Lead" : "Add Lead"}
                subtitle={`Step ${step + 1} of ${FORM_STEPS.length} • ${FORM_STEPS[step]}`}
                badgeLabel={id ? "Edit" : "New"}
                badgeColor={id ? "#D97706" : "#2563EB"}
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/leads"))}
            />

            <FormStepBar
                steps={FORM_STEPS}
                currentStep={step}
                onStepPress={(i) => setStep(i)}
            />

            <ScrollView style={styles.mainScroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Animated.View style={{ transform: [{ translateX: shakeAnim }] }}>
                    {renderStepContent()}
                </Animated.View>
            </ScrollView>

            <MultiSearchableDropdown
                visible={activeDropdown === 'teams'}
                onClose={() => setActiveDropdown(null)}
                options={(teams || []).map(t => ({ label: t.name, value: t._id }))}
                selectedValues={formData.teams}
                onToggle={(tid) => {
                    const current = formData.teams || [];
                    const newList = current.includes(tid) ? current.filter((i: string) => i !== tid) : [...current, tid];
                    setFormData({ ...formData, teams: newList, owner: "" });
                }}
                placeholder="Select Assigned Teams"
            />

            {step < FORM_STEPS.length - 1 ? (
                <FormStickyFooter
                    primaryLabel="Continue"
                    onPrimaryPress={handleNext}
                    primaryIcon="arrow-forward"
                    secondaryLabel={step > 0 ? "Back" : undefined}
                    onSecondaryPress={step > 0 ? () => setStep(s => s - 1) : undefined}
                />
            ) : (
                <FormStickyFooter
                    primaryLabel={id ? "Update Lead" : "Create Lead"}
                    onPrimaryPress={handleSave}
                    primaryLoading={isSaving}
                    primaryDisabled={isSaving || (isBlocked && !id)}
                    primaryIcon="checkmark-circle"
                    secondaryLabel="Back"
                    onSecondaryPress={() => setStep(s => s - 1)}
                />
            )}

            {/* ── Distribution Engine Feedback Toast ─────────────────────────── */}
            <DistributionToast
                visible={distributionToast.visible}
                agentName={distributionToast.agentName}
                ruleName={distributionToast.ruleName}
                isAutoAssigned={true}
                onDismiss={() => {
                    setDistributionToast(prev => ({ ...prev, visible: false }));
                    router.replace("/(tabs)/leads");
                }}
                duration={4500}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 10 : 40, paddingBottom: 16, borderBottomWidth: 1, zIndex: 10 },
    closeBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
    headerTitleContainer: { alignItems: "center" },
    headerTitle: { fontSize: 18, fontWeight: "800" },
    headerSubtitle: { fontSize: 11, fontWeight: "700", marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 },
    stepperContainer: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
    stepWrapper: { alignItems: "center", flex: 1 },
    stepDot: { width: 28, height: 28, borderRadius: 14, justifyContent: "center", alignItems: "center", marginBottom: 5 },
    stepNumber: { fontSize: 12, fontWeight: "800" },
    stepLabel: { fontSize: 10.5, fontWeight: "700" },
    mainScroll: { flex: 1 },
    scrollContent: { padding: 16, paddingBottom: 120 },
    card: { borderRadius: 16, padding: 16, borderWidth: 1 },
    sectionHeader: { marginBottom: 16, marginTop: 6 },
    sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    sectionIconBox: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    sectionIconText: { fontSize: 17 },
    sectionTitle: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },
    sectionSubtitle: { fontSize: 12, marginTop: 2, fontWeight: '500' },
    sectionSeparator: { height: 1, marginTop: 12, opacity: 0.5 },
    field: { marginBottom: SPACING.field },
    fieldLabel: { fontSize: 12.5, fontWeight: "700", marginBottom: 7, marginLeft: 2 },
    inputWrapper: { position: 'relative', height: SPACING.inputHeight, borderRadius: 12, borderWidth: 1, justifyContent: 'center' },
    inputInner: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingHorizontal: 14 },
    inputIcon: { marginRight: 10 },
    input: { fontSize: 15, height: '100%', fontWeight: '600', flex: 1 },
    chipRow: { marginBottom: 10 },
    chipRowContent: { paddingRight: 20 },
    selectableChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, marginRight: 8, flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    selectableChipText: { fontSize: 13.5, fontWeight: "600" },
    chipGroup: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    subLabel: { fontSize: 12, fontWeight: "700", marginLeft: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 16 },
    rowAlign: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    budgetScroll: { paddingVertical: 4 },
    projectScroll: { marginBottom: 15 },
    projectCard: { padding: 16, borderRadius: 20, borderWidth: 1.5, marginRight: 12, width: 170 },
    projectText: { fontSize: 15, fontWeight: "800" },
    projectSub: { fontSize: 12, marginTop: 4, fontWeight: '500' },
    googleSearchContainer: { zIndex: 100, marginBottom: 10 },
    footer: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 20, borderTopWidth: 1, flexDirection: "row", gap: 12, paddingBottom: Platform.OS === 'ios' ? 40 : 20 },
    nextBtn: { flex: 1, height: 56, borderRadius: 18, justifyContent: "center", alignItems: "center", flexDirection: "row", elevation: 4, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
    nextBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
    prevBtn: { width: 100, height: 56, borderRadius: 18, justifyContent: "center", alignItems: "center", borderWidth: 1.5, borderColor: 'transparent' },
    prevBtnText: { fontSize: 16, fontWeight: "700" },
    saveBtn: { flex: 1, height: 56, borderRadius: 18, justifyContent: "center", alignItems: "center", flexDirection: "row", elevation: 4, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
    saveBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
    disabledBtn: { opacity: 0.6 },
    warningBox: { padding: 12, borderRadius: 12, borderLeftWidth: 4, marginBottom: 16 },
    warningTitle: { fontSize: 13, fontWeight: "800", marginBottom: 8 },
    dupItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
    dupItem: { fontSize: 12, fontWeight: "600" },
    importBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
    importBtnText: { color: "#fff", fontSize: 10, fontWeight: "800" },
    helperText: { fontSize: 11, marginTop: 4, marginLeft: 4 },
    textMuted: { opacity: 0.6 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalContent: { borderTopLeftRadius: 32, borderTopRightRadius: 32, height: '75%', padding: 24, shadowColor: "#000", shadowOffset: { width: 0, height: -10 }, shadowOpacity: 0.1, shadowRadius: 20, elevation: 20 },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
    modalTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
    modalSearchInput: { borderRadius: 16, padding: 16, fontSize: 16, fontWeight: '600', marginBottom: 16 },
    modalListItem: { paddingVertical: 18, borderBottomWidth: 1 },
    modalListItemText: { fontSize: 17, fontWeight: '600' },
    tagBox: { padding: 16, borderRadius: 20, borderWidth: 1, marginTop: 12 },
    tagLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
    tagValue: { fontSize: 15, fontWeight: '800' },
    smallIcon: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    selector: { height: 50, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderWidth: 1.5 },
    selectorText: { fontSize: 15, fontWeight: '600' },
    sliderBox: {
        height: 100,
        justifyContent: 'center',
    },
});
