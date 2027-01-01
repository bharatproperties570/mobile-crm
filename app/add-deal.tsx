import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, Modal, FlatList, Switch, DeviceEventEmitter, Image
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getDealById, addDeal, updateDeal, getPriceSuggestion, getInventoryBuiltupFloors, type Deal } from "@/services/deals.service";
import {
    isRentalIntentValue,
    normalizeFloorKey,
    buildFloorSummaryFromFloorItem,
    formatFloorOptionStatus,
    type BuiltupFloorOption,
} from "@/utils/floorScope";
import { SyncEvents } from "@/utils/sync-events";
import { numberToIndianWords } from "@/utils/format.utils";
import { validateWithFieldRules } from "@/services/field-rules.service";

import { useTheme, SPACING } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useProjects } from "@/context/ProjectContext";
import { extractList, safeApiCall, safeApiCallSingle } from "@/services/api.helpers";
import api from "@/services/api";
import { MultiSearchableDropdown } from "@/components/MultiSearchableDropdown";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import {
    FormSectionHeader,
    FormStepBar,
    FormStickyFooter,
    FormSelectorModal,
    FormChip,
    useFormTheme,
} from "@/components/form/FormPrimitives";

const DEAL_LOOKUP_TYPES = [
    "Property Type", "Unit Type", "Pricing Mode", "Transaction Type",
    "Deal Type", "Source", "Team", "Stage", "Intent", "Status"
];

const DEFAULT_DEAL_SOURCES = ['Walk-in', 'Newspaper', '99acres', 'Social Media', 'Cold Calling', 'Own Website', 'Referral'];
const DEFAULT_DEAL_TYPES = ['Registry case', 'Transfer case', 'GPA', 'Society case', 'Lease/Rent', 'Other'];
const DEFAULT_DEAL_STAGES = ['Open', 'Quote', 'Negotiation', 'Booked', 'Closed Won', 'Closed Lost', 'Cancelled', 'Stalled'];

const extractEntityId = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'object') return String(val._id || val.id || '');
    return String(val);
};

const extractTeamIdStrings = (user: any): string[] => {
    const ids = new Set<string>();
    if (Array.isArray(user?.teams)) {
        user.teams.forEach((t: any) => {
            const idStr = extractEntityId(t);
            if (idStr) ids.add(idStr);
        });
    }
    const single = extractEntityId(user?.team);
    if (single) ids.add(single);
    return Array.from(ids);
};

const buildUnitInheritancePatch = (unit: any, prev: any, { keepFloor = false }: { keepFloor?: boolean } = {}) => {
    const unitNo = unit.unitNo || unit.unitNumber || prev.unitNo || '';
    const unitOwners = Array.isArray(unit.owners) ? unit.owners : [];
    const unitAssociatesRaw = Array.isArray(unit.associates) ? unit.associates : [];
    const unitAssociates = unitAssociatesRaw.map((a: any) => (a?.contact && typeof a.contact === 'object' ? a.contact : a)).filter(Boolean);
    const firstOwner = unitOwners[0] || null;
    const firstAssociate = unitAssociates[0] || null;

    return {
        unitNo,
        inventoryId: unit._id,
        floor: keepFloor ? prev.floor : '',
        rentalScope: keepFloor ? (prev.rentalScope || 'WHOLE_UNIT') : 'WHOLE_UNIT',
        floorBuiltupSummary: keepFloor ? prev.floorBuiltupSummary : null,
        propertyType: (typeof (unit.type || unit.category) === 'object' ? (unit.type?.lookup_value || unit.category?.lookup_value) : (unit.type || unit.category)) || prev.propertyType,
        category: typeof unit.category === 'object' ? (unit.category?.lookup_value || '') : (unit.category || prev.category || ''),
        subCategory: typeof unit.subCategory === 'object' ? (unit.subCategory?.lookup_value || '') : (unit.subCategory || prev.subCategory || ''),
        unitType: (typeof unit.unitType === 'object' ? (unit.unitType?.lookup_value || '') : unit.unitType) || prev.unitType || 'Ordinary',
        size: typeof unit.size === 'object' && unit.size !== null
            ? String(unit.size.value ?? '')
            : (unit.size !== undefined && unit.size !== null ? String(unit.size) : prev.size),
        sizeUnit: (typeof unit.size === 'object' && unit.size !== null ? unit.size.unit : undefined) || unit.sizeUnit || prev.sizeUnit,
        location: (typeof unit.location === 'object' ? (unit.location?.lookup_value || '') : unit.location) || unit.address?.locality?.lookup_value || unit.address?.city?.lookup_value || prev.location,
        unitSpecification: {
            facing: unit.facing,
            direction: unit.direction,
            orientation: unit.orientation,
            roadWidth: unit.roadWidth,
            builtupType: unit.builtupType,
            ownership: unit.ownership,
            length: unit.length,
            width: unit.width,
            sizeLabel: unit.sizeLabel,
            totalSaleableArea: unit.totalSaleableArea,
            builtUpArea: unit.builtUpArea,
            carpetArea: unit.carpetArea,
        },
        locationDetails: unit.address || {},
        builtupDetails: keepFloor && Array.isArray(prev.builtupDetails) && prev.builtupDetails.length > 0
            ? prev.builtupDetails
            : (unit.builtupDetails || []),
        furnishing: {
            furnishType: unit.furnishType,
            furnishedItems: unit.furnishedItems,
            possessionStatus: unit.possessionStatus,
            constructionAge: unit.constructionAge || unit.ageOfConstruction,
        },
        documents: unit.inventoryDocuments || [],
        unitOwners,
        unitAssociates,
        owner: prev.owner && unitOwners.some((o: any) => extractEntityId(o) === extractEntityId(prev.owner))
            ? prev.owner
            : firstOwner,
        associatedContact: prev.associatedContact && unitAssociates.some((a: any) => extractEntityId(a) === extractEntityId(prev.associatedContact))
            ? prev.associatedContact
            : firstAssociate,
        isOwnerSelected: unitOwners.length > 0 ? true : Boolean(prev.isOwnerSelected),
        isAssociateSelected: unitAssociates.length > 0 ? true : Boolean(prev.isAssociateSelected),
    };
};

const FORM_STEPS = ["Property", "Financials", "Details", "System"];

const formatPhone = (p: any) => {
    if (!p) return null;
    if (typeof p === 'object') return p.value ? `${p.unit || ''} ${p.value}`.trim() : null;
    return String(p);
};

// ─── Reusable Components ──────────────────────────────────────────────────────

function SectionTitle({ title, icon }: { title: string; icon: string }) {
    return <FormSectionHeader title={title} icon={icon} />;
}

function FormLabel({ label, required }: { label: string; required?: boolean }) {
    const ft = useFormTheme();
    return (
        <View style={styles.labelContainer}>
            <Text style={[styles.label, { color: ft.secondaryText }]}>{label}</Text>
            {required && <Text style={[styles.required, { color: ft.danger }]}>*</Text>}
        </View>
    );
}

function SelectButton({
    value, placeholder, options, onSelect,
}: {
    value: string; placeholder: string; options: { label: string, value: string }[]; onSelect: (v: string) => void;
}) {
    const ft = useFormTheme();
    if (options.length === 0) return <Text style={{ color: ft.mutedText, fontSize: 13, padding: 8 }}>{placeholder}</Text>;

    return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }} contentContainerStyle={{ paddingRight: 20 }}>
            {options.map((opt, idx) => (
                <FormChip
                    key={`${opt.value || idx}-${idx}`}
                    label={opt.label}
                    isSelected={value === opt.value}
                    onSelect={() => onSelect(opt.value === value ? "" : opt.value)}
                />
            ))}
        </ScrollView>
    );
}

function SearchableDropdown({
    visible, onClose, options, onSelect, placeholder
}: {
    visible: boolean; onClose: () => void; options: { label: string, value: string }[]; onSelect: (v: string) => void; placeholder: string;
}) {
    return (
        <FormSelectorModal
            visible={visible}
            onClose={onClose}
            title={placeholder}
            options={options}
            onSelect={onSelect}
        />
    );
}

export default function AddDealScreen() {
    const router = useRouter();
    const { id, prefill, inventoryId: pfInventoryId, location: pfLocation, price: pfPrice, size: pfSize, unitNo: pfUnitNo, mobile: pfMobile, name: pfName, type: pfType } = useLocalSearchParams<any>();
    const [step, setStep] = useState(0);
    const [loading, setLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const { getLookupValue, getLookupsByType, leadMasterFields, dealMasterFields, refreshLookups, loading: loadingLookups } = useLookup();
    const { users, teams, refreshUsers, loading: loadingUsers } = useUsers();
    const { projects, refreshProjects, loading: loadingProjects } = useProjects();
    const { theme } = useTheme();
    const ft = useFormTheme();


    const [formData, setFormData] = useState<any>({
        // Property & Intent
        intent: "Sell", // Sell, Rent, Lease
        projectName: "",
        block: "",
        unitNo: "",
        floor: "",
        rentalScope: "WHOLE_UNIT",
        floorBuiltupSummary: null,
        unitType: "Ordinary",
        propertyType: "Plot(Residential)",
        category: "",
        subCategory: "",
        size: "",
        sizeUnit: "Sq Ft",
        location: "",

        // Financials & Pricing
        pricingMode: "Total", // Total, Rate
        price: "",
        quotePrice: "",
        ratePrice: "",
        quoteRatePrice: "",
        priceInWords: "",
        quotePriceInWords: "",
        pricingNature: { negotiable: false, fixed: false },
        dealProbability: "50",

        // Commission (for backward compatibility if needed)
        commission: {
            brokeragePercent: "",
            expectedAmount: "",
            actualAmount: "",
        },

        // Deal Details & Categorization
        status: "Open", // Open, Quote, Negotiation, Booked, Won, Lost
        dealType: "Registry case",
        transactionType: "Full White",
        flexiblePercentage: 50,
        source: "Walk-in",

        // Parties 
        owner: "",
        associatedContact: "",
        isOwnerSelected: false,
        isAssociateSelected: false,

        // System & Preferences + Public Privacy & Copy
        publishOn: {
            website: false,
            facebook: false,
            instagram: false,
            whatsapp: false,
            linkedin: false,
            x: false
        },
        websiteMetadata: {
            shareUnitNumber: true,
            shareLocation: true,
            description: "",
        },
        autoPromote: {
            privacy: {
                hideUnitNo: false,
                hideLocation: false,
                priceOnRequest: false,
            },
        },
        sendMatchedDeal: {
            sms: false,
            whatsapp: false,
            email: false,
            rcs: false
        },
        teams: [],
        team: "",
        assignedTo: "",
        visibleTo: "Everyone",
        description: "",
        remarks: "",
        stage: "Open",

        // Rent/Lease specific fields (Web parity: financialDetails + rentalConfig)
        expectedRent: "",
        securityDeposit: "",
        leaseTermMonths: "11",
        lockInMonths: "6",
        escalationPercent: "5",
        maintenanceCharges: "",
        availableFrom: "",
        preferredTenantType: "Any",
        maxOccupants: "",
        electricityBill: "Metered",
        waterBill: "Included",
        parkingIncluded: true,
        petAllowed: false,
        vegetarianOnly: false,
        specificRequirements: "",
        mandateType: "Exclusive",
        mandateExpiryDays: "15",
        mandateExpiryDate: "",
        consentMethod: "Digital",
        commissionType: "Percentage",
        commissionPercent: "100",
        ownerBrokerageAmount: "",
        tenantBrokerageAmount: "",
        commissionNotes: "",
        internalNotes: "",
        heartbeatEnabled: true,
        heartbeatIntervalDays: "3",
        autoSyncMandate: true,
    });

    const [showRentalAdvanced, setShowRentalAdvanced] = useState(false);

    const [activeDropdown, setActiveDropdown] = useState<'project' | 'block' | 'unit' | 'floor' | 'status' | 'dealType' | 'transactionType' | 'source' | 'teams' | 'agent' | 'visibility' | null>(null);

    const [units, setUnits] = useState<any[]>([]);
    const [isLoadingUnits, setIsLoadingUnits] = useState(false);
    const [priceSuggestion, setPriceSuggestion] = useState<any>(null);
    const [unitFloorsMeta, setUnitFloorsMeta] = useState<{
        loading: boolean;
        error: string | null;
        hasSavedBuiltupFloors: boolean;
        floors: BuiltupFloorOption[];
        wholeUnitConflict: any;
        fullBuiltupRows: any[];
    }>({
        loading: false,
        error: null,
        hasSavedBuiltupFloors: false,
        floors: [],
        wholeUnitConflict: null,
        fullBuiltupRows: [],
    });
    const activeInventoryIdRef = useRef<string>("");

    const fetchUnitBuiltupFloors = useCallback(async (inventoryId?: string | null) => {
        const cleanId = inventoryId ? String(inventoryId) : "";
        activeInventoryIdRef.current = cleanId;
        if (!cleanId) {
            setUnitFloorsMeta({
                loading: false,
                error: null,
                hasSavedBuiltupFloors: false,
                floors: [],
                wholeUnitConflict: null,
                fullBuiltupRows: [],
            });
            return null;
        }
        setUnitFloorsMeta((prev) => ({ ...prev, loading: true, error: null }));
        try {
            const res = await getInventoryBuiltupFloors(cleanId);
            if (activeInventoryIdRef.current !== cleanId) return null;
            const data = res?.data || {};
            const floors: BuiltupFloorOption[] = Array.isArray(data.floors) ? data.floors : [];
            const hasSaved = Boolean(data.hasSavedBuiltupFloors && floors.length > 0);
            const fullRows = floors.flatMap((f) => (Array.isArray(f.rows) ? f.rows : []));

            setUnitFloorsMeta({
                loading: false,
                error: null,
                hasSavedBuiltupFloors: hasSaved,
                floors,
                wholeUnitConflict: data.wholeUnitConflict || null,
                fullBuiltupRows: fullRows,
            });

            setFormData((prev: any) => {
                if (prev.inventoryId && String(prev.inventoryId) !== cleanId) return prev;
                if (!isRentalIntentValue(prev.intent)) {
                    return fullRows.length > 0 ? { ...prev, builtupDetails: fullRows } : prev;
                }
                if (prev.floor) {
                    const matched = floors.find(
                        (f) => normalizeFloorKey(f.floor) === normalizeFloorKey(prev.floor)
                    );
                    if (matched) {
                        return {
                            ...prev,
                            floor: matched.floor,
                            rentalScope: "FLOOR_WISE",
                            floorBuiltupSummary: buildFloorSummaryFromFloorItem(matched),
                            builtupDetails: Array.isArray(matched.rows) ? matched.rows : prev.builtupDetails,
                        };
                    }
                    return prev;
                }
                return fullRows.length > 0 ? { ...prev, builtupDetails: fullRows } : prev;
            });
            return data;
        } catch (err) {
            if (activeInventoryIdRef.current !== cleanId) return null;
            setUnitFloorsMeta((prev) => ({
                ...prev,
                loading: false,
                error: "Could not load saved built-up floors.",
            }));
            return null;
        }
    }, []);

    useEffect(() => {
        if (!formData.inventoryId) {
            setUnitFloorsMeta({
                loading: false,
                error: null,
                hasSavedBuiltupFloors: false,
                floors: [],
                wholeUnitConflict: null,
                fullBuiltupRows: [],
            });
            return;
        }
        fetchUnitBuiltupFloors(String(formData.inventoryId));
    }, [formData.inventoryId, fetchUnitBuiltupFloors]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(SyncEvents.INVENTORY_UPDATED, (detail: any) => {
            const currentInvId = activeInventoryIdRef.current;
            if (!currentInvId) return;
            if (!detail?.id || String(detail.id) === String(currentInvId)) {
                fetchUnitBuiltupFloors(currentInvId);
            }
        });
        return () => sub.remove();
    }, [fetchUnitBuiltupFloors]);

    useEffect(() => {
        if (!formData.inventoryId) {
            setPriceSuggestion(null);
            return;
        }
        getPriceSuggestion(String(formData.inventoryId))
            .then((res) => {
                if (res?.success && res?.data?.priceBands) setPriceSuggestion(res.data);
            })
            .catch(() => setPriceSuggestion(null));
    }, [formData.inventoryId]);


    useEffect(() => {
        const loadData = async () => {
            try {
                // Force Refresh Metadata on Load
                refreshLookups();
                refreshUsers();
                refreshProjects();

                // 1. Load existing deal if ID is present
                if (id) {
                    const existing = await getDealById(id);
                    if (existing) {
                        const d = existing.data || existing;
                        const extractId = (v: any): string => (typeof v === 'object' && v !== null ? String(v._id || v.id || '') : String(v || ''));
                        const extractLabel = (v: any): string => (typeof v === 'object' && v !== null ? String(v.lookup_value || v.name || v.fullName || '') : String(v || ''));
                        const rawSize = d.size;
                        const normalizedSize = typeof rawSize === 'object' && rawSize !== null
                            ? String(rawSize.value ?? '')
                            : String(rawSize ?? '');
                        const normalizedSizeUnit = (typeof rawSize === 'object' && rawSize !== null ? rawSize.unit : undefined) || d.sizeUnit || 'Sq.Ft.';
                        const normalizedTeams = Array.isArray(d.teams)
                            ? d.teams.map(extractId).filter(Boolean)
                            : (d.team ? [extractId(d.team)].filter(Boolean) : []);

                        const loadedIntent = extractLabel(d.intent) || "Sell";
                        const isLoadedRental = isRentalIntentValue(loadedIntent);
                        const resolvedMonthly = d.financialDetails?.monthlyRent ?? d.price ?? d.expectedRent ?? "";
                        const resolvedPriceStr = isLoadedRental
                            ? String(d.price || d.financialDetails?.monthlyRent || "")
                            : String(d.price || "");
                        const rc = d.rentalConfig || {};

                        setFormData((prev: any) => ({
                            ...prev,
                            ...d,
                            price: resolvedPriceStr,
                            priceInWords: resolvedPriceStr ? numberToIndianWords(resolvedPriceStr) : "",
                            quotePrice: String(d.quotePrice || ""),
                            quotePriceInWords: d.quotePrice ? numberToIndianWords(d.quotePrice) : "",
                            ratePrice: String(d.ratePrice || ""),
                            quoteRatePrice: String(d.quoteRatePrice || ""),
                            dealProbability: String(d.dealProbability || "50"),
                            projectName: extractLabel(d.projectId) || d.projectName || "",
                            projectId: extractId(d.projectId),
                            inventoryId: extractId(d.inventoryId),
                            floor: isLoadedRental && d.floor ? String(d.floor) : "",
                            rentalScope: isLoadedRental
                                ? (d.rentalScope || (d.floor ? "FLOOR_WISE" : "WHOLE_UNIT"))
                                : "WHOLE_UNIT",
                            floorBuiltupSummary: isLoadedRental ? (d.floorBuiltupSummary || null) : null,
                            size: normalizedSize,
                            sizeUnit: normalizedSizeUnit,
                            category: extractLabel(d.category),
                            subCategory: extractLabel(d.subCategory),
                            propertyType: extractLabel(d.propertyType),
                            unitType: extractLabel(d.unitType),
                            status: extractLabel(d.status) || "Open",
                            intent: loadedIntent,
                            dealType: extractLabel(d.dealType),
                            transactionType: extractLabel(d.transactionType),
                            source: extractLabel(d.source),
                            teams: normalizedTeams,
                            team: extractId(d.team) || normalizedTeams[0] || "",
                            assignedTo: extractId(d.assignedTo),
                            owner: d.owner || null,
                            associatedContact: d.associatedContact || null,
                            isOwnerSelected: d.isOwnerSelected !== undefined ? Boolean(d.isOwnerSelected) : Boolean(d.owner),
                            isAssociateSelected: d.isAssociateSelected !== undefined ? Boolean(d.isAssociateSelected) : Boolean(d.associatedContact),
                            unitOwners: Array.isArray(d.inventoryId?.owners) && d.inventoryId.owners.length > 0
                                ? d.inventoryId.owners
                                : (d.owner ? [d.owner] : []),
                            unitAssociates: Array.isArray(d.inventoryId?.associates) && d.inventoryId.associates.length > 0
                                ? d.inventoryId.associates.map((a: any) => (a?.contact && typeof a.contact === 'object' ? a.contact : a)).filter(Boolean)
                                : (d.associatedContact ? [d.associatedContact] : []),
                            description: d.description || d.websiteMetadata?.description || "",
                            websiteMetadata: {
                                shareUnitNumber: d.websiteMetadata?.shareUnitNumber !== false,
                                shareLocation: d.websiteMetadata?.shareLocation !== false,
                                description: d.description || d.websiteMetadata?.description || "",
                            },
                            autoPromote: {
                                ...(d.autoPromote || {}),
                                privacy: {
                                    hideUnitNo: Boolean(d.autoPromote?.privacy?.hideUnitNo ?? (d.websiteMetadata?.shareUnitNumber === false)),
                                    hideLocation: Boolean(d.autoPromote?.privacy?.hideLocation ?? (d.websiteMetadata?.shareLocation === false)),
                                    priceOnRequest: Boolean(d.autoPromote?.privacy?.priceOnRequest),
                                },
                            },
                            expectedRent: String(resolvedMonthly),
                            securityDeposit: String(d.financialDetails?.securityDeposit ?? d.securityDeposit ?? ""),
                            leaseTermMonths: String(d.financialDetails?.leaseTermMonths ?? d.leaseTermMonths ?? "11"),
                            lockInMonths: String(d.financialDetails?.lockInMonths ?? d.lockInMonths ?? "6"),
                            escalationPercent: String(d.financialDetails?.escalationPercent ?? rc.escalationPercent ?? "5"),
                            maintenanceCharges: String(rc.maintenanceCharges ?? ""),
                            availableFrom: rc.availableFrom ? String(rc.availableFrom).slice(0, 10) : "",
                            preferredTenantType: rc.preferredTenantType || "Any",
                            maxOccupants: rc.maxOccupants !== undefined && rc.maxOccupants !== null ? String(rc.maxOccupants) : "",
                            electricityBill: rc.electricityBill || "Metered",
                            waterBill: rc.waterBill || "Included",
                            parkingIncluded: rc.parkingIncluded !== false,
                            petAllowed: Boolean(rc.petAllowed),
                            vegetarianOnly: Boolean(rc.vegetarianOnly),
                            specificRequirements: rc.specificRequirements || "",
                            mandateType: rc.mandateType || "Exclusive",
                            mandateExpiryDays: String(rc.mandateExpiryDays ?? "15"),
                            mandateExpiryDate: rc.mandateExpiryDate ? String(rc.mandateExpiryDate).slice(0, 10) : "",
                            consentMethod: rc.consentMethod || "Digital",
                            commissionType: rc.commissionType || "Percentage",
                            commissionPercent: String(rc.commissionPercent ?? "100"),
                            ownerBrokerageAmount: String(rc.ownerBrokerageAmount ?? ""),
                            tenantBrokerageAmount: String(rc.tenantBrokerageAmount ?? ""),
                            commissionNotes: rc.commissionNotes || "",
                            internalNotes: rc.internalNotes || "",
                            heartbeatEnabled: rc.heartbeat?.enabled !== false,
                            heartbeatIntervalDays: String(rc.heartbeat?.intervalDays ?? "3"),
                            autoSyncMandate: Boolean(rc.mandateId || rc.mandateType),
                            stage: (() => {
                                const s = extractLabel(d.stage) || "Open";
                                if (s === "Won") return "Closed Won";
                                if (s === "Lost") return "Closed Lost";
                                return s;
                            })(),
                        }));
                    }
                } 
                // 2. Handle Prefill from Inventory/URL
                else if (prefill === "true") {
                    const baseUpdates: any = {};
                    if (pfName) baseUpdates.projectName = pfName;
                    if (pfUnitNo) baseUpdates.unitNo = pfUnitNo;
                    if (pfLocation) baseUpdates.block = pfLocation; // Using location param for block
                    if (pfType && isRentalIntentValue(pfType)) baseUpdates.intent = pfType;

                    if (pfInventoryId) {
                        try {
                            const res = await api.get(`/inventory/${pfInventoryId}`);
                            if (res.data?.success && res.data.data) {
                                const inv = res.data.data;
                                baseUpdates.projectName = (typeof inv.projectId === 'object' ? inv.projectId?.name : '') || inv.projectName || pfName || '';
                                baseUpdates.block = inv.block || pfLocation || '';
                                setFormData((prev: any) => ({
                                    ...prev,
                                    ...baseUpdates,
                                    ...buildUnitInheritancePatch(inv, prev, { keepFloor: false }),
                                }));
                                return;
                            }
                        } catch (e) { console.warn("Prefill fetch failed", e); }
                    }

                    setFormData((prev: any) => ({ ...prev, ...baseUpdates }));
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        loadData();
    }, [id, prefill]);

    useEffect(() => {
        const fetchUnits = async () => {
            if (!formData.projectName) {
                setUnits([]);
                return;
            }
            setIsLoadingUnits(true);
            try {
                const params = new URLSearchParams();
                params.append('area', formData.projectName);
                params.append('limit', '500');
                if (formData.block) {
                    params.append('block', formData.block);
                }
                const response = await api.get(`/inventory?${params.toString()}`);
                if (response.data && (response.data.success || response.status === 200)) {
                    setUnits(extractList(response.data));
                }
            } catch (error) {
                console.error("Error fetching units:", error);
            } finally {
                setIsLoadingUnits(false);
            }
        };
        fetchUnits();
    }, [formData.projectName, formData.block]);

    const handleProjectChange = (projectName: string) => {
        const project = projects.find(p => p.name === projectName);
        const availableBlocks = project ? (project.blocks || []).map((b: any) => typeof b === 'string' ? b : b.name) : [];
        const defaultBlock = availableBlocks.length === 1 ? availableBlocks[0] : '';
        setFormData({
            ...formData,
            projectName,
            block: defaultBlock,
            unitNo: "",
            floor: "",
            rentalScope: "WHOLE_UNIT",
            floorBuiltupSummary: null,
            inventoryId: "",
            builtupDetails: [],
            propertyType: "",
            size: ""
        });
    };

    const handleFloorChange = (selectedFloor: string) => {
        const clean = String(selectedFloor || "").trim();
        if (!clean) {
            setFormData((prev: any) => ({
                ...prev,
                floor: "",
                rentalScope: "WHOLE_UNIT",
                floorBuiltupSummary: null,
                builtupDetails: unitFloorsMeta.fullBuiltupRows.length > 0 ? unitFloorsMeta.fullBuiltupRows : prev.builtupDetails,
            }));
            return;
        }
        const matched = unitFloorsMeta.floors.find(
            (f) => normalizeFloorKey(f.floor) === normalizeFloorKey(clean)
        );
        if (!matched) {
            Alert.alert("Unavailable Floor", "This floor is not found in the unit's saved built-up details.");
            return;
        }
        const st = formatFloorOptionStatus(matched, id ? String(id) : null);
        if (!st.selectable) {
            Alert.alert("Floor Occupied", `${matched.floor} is currently unavailable (${st.label}).`);
            return;
        }
        setFormData((prev: any) => ({
            ...prev,
            floor: matched.floor,
            rentalScope: "FLOOR_WISE",
            floorBuiltupSummary: buildFloorSummaryFromFloorItem(matched),
            builtupDetails: Array.isArray(matched.rows) ? matched.rows : [],
        }));
    };

    const handleUnitChange = (unitNo: string) => {
        const unit = units.find(i => (i.unitNo === unitNo || i.unitNumber === unitNo));
        if (unit) {
            const isSameInventory = Boolean(formData.inventoryId && unit._id && String(formData.inventoryId) === String(unit._id));
            const keepFloor = Boolean(isSameInventory && isRentalIntentValue(formData.intent) && formData.floor);
            setFormData((prev: any) => ({
                ...prev,
                ...buildUnitInheritancePatch(unit, prev, { keepFloor }),
            }));
        } else {
            setFormData((prev: any) => ({ ...prev, unitNo, inventoryId: "", floor: "", rentalScope: "WHOLE_UNIT", floorBuiltupSummary: null }));
        }
    };

    const handlePriceChange = (field: string, value: string) => {
        const cleanRaw = String(value ?? '').replace(/[^0-9.]/g, '');
        const sizeVal = parseFloat(formData.size?.toString().replace(/[^0-9.]/g, '') || '0');
        const numValue = parseFloat(cleanRaw || '0');
        const updates: any = { [field]: cleanRaw };

        const isRateMode = formData.pricingMode === 'Rate';
        const isQuote = field === 'quotePrice' || field === 'quoteRatePrice';
        const isRental = isRentalIntentValue(formData.intent);

        if (isRateMode) {
            if (!isNaN(sizeVal) && sizeVal > 0 && cleanRaw !== '' && !isNaN(numValue)) {
                const total = Math.round(sizeVal * numValue);
                const totalKey = isQuote ? 'quotePrice' : 'price';
                updates[totalKey] = total.toString();
                updates[isQuote ? 'quotePriceInWords' : 'priceInWords'] = numberToIndianWords(total);
                if (isRental && !isQuote) updates.expectedRent = total.toString();
            } else {
                const totalKey = isQuote ? 'quotePrice' : 'price';
                updates[totalKey] = '';
                updates[isQuote ? 'quotePriceInWords' : 'priceInWords'] = '';
                if (isRental && !isQuote) updates.expectedRent = '';
            }
        } else {
            updates[isQuote ? 'quotePriceInWords' : 'priceInWords'] =
                cleanRaw !== '' && !isNaN(numValue) && numValue > 0 ? numberToIndianWords(numValue) : '';
            if (isRental && !isQuote) {
                updates.expectedRent = cleanRaw;
            }
            if (!isNaN(sizeVal) && sizeVal > 0 && cleanRaw !== '' && !isNaN(numValue)) {
                const rate = Math.round(numValue / sizeVal);
                updates[isQuote ? 'quoteRatePrice' : 'ratePrice'] = rate.toString();
            } else {
                updates[isQuote ? 'quoteRatePrice' : 'ratePrice'] = '';
            }
        }
        setFormData((prev: any) => ({ ...prev, ...updates }));
    };

    const handleSave = async () => {
        if (!formData.projectName || (!formData.intent && !formData.stage)) {
            Alert.alert("Missing Info", "Project is required.");
            return;
        }

        const isRentalDealPayload = isRentalIntentValue(formData.intent);
        if (isRentalDealPayload && formData.inventoryId) {
            if (unitFloorsMeta.hasSavedBuiltupFloors && !formData.floor) {
                Alert.alert("Floor Required", "Please select a saved Floor from Built-up Details for this Rent/Lease deal.");
                return;
            }
            if (formData.floor && unitFloorsMeta.floors.length > 0) {
                const matched = unitFloorsMeta.floors.find(
                    (f) => normalizeFloorKey(f.floor) === normalizeFloorKey(formData.floor)
                );
                if (matched) {
                    const st = formatFloorOptionStatus(matched, id ? String(id) : null);
                    if (!st.selectable) {
                        Alert.alert("Floor Unavailable", `${matched.floor} cannot be selected (${st.label}).`);
                        return;
                    }
                }
            }
            if (!unitFloorsMeta.hasSavedBuiltupFloors && !formData.floor && unitFloorsMeta.wholeUnitConflict) {
                const wc = unitFloorsMeta.wholeUnitConflict;
                const conflictIsOther = wc.hasMandate || wc.hasTenancy || (wc.hasDeal && String(wc.dealId || "") !== String(id || ""));
                if (conflictIsOther) {
                    Alert.alert("Unit Occupied", "This whole unit already has an active rental deal, mandate, or tenancy.");
                    return;
                }
            }
        }

        setIsSaving(true);
        try {
            const payload: any = {
                ...formData,
                floor: isRentalDealPayload ? (formData.floor || null) : null,
                floorKey: isRentalDealPayload ? normalizeFloorKey(formData.floor) : undefined,
                rentalScope: isRentalDealPayload ? (formData.floor ? "FLOOR_WISE" : "WHOLE_UNIT") : undefined,
                floorBuiltupSummary: isRentalDealPayload && formData.floor ? formData.floorBuiltupSummary : null,
            };

            // Clean specific numeric fields to avoid MongoDB cast errors from empty strings
            const toCleanNumber = (raw: any): number | undefined => {
                if (raw === "" || raw === null || raw === undefined) return undefined;
                const parsed = Number(String(raw).replace(/[^0-9.-]/g, '').trim());
                return Number.isFinite(parsed) ? parsed : undefined;
            };

            const numFields = [
                'price', 'quotePrice', 'ratePrice', 'quoteRatePrice',
                'size', 'dealProbability', 'flexiblePercentage',
                'expectedRent', 'securityDeposit', 'leaseTermMonths', 'lockInMonths',
                'escalationPercent', 'maintenanceCharges', 'mandateExpiryDays',
                'commissionPercent', 'ownerBrokerageAmount', 'tenantBrokerageAmount',
                'maxOccupants', 'heartbeatIntervalDays'
            ];
            numFields.forEach((f: string) => {
                const n = toCleanNumber(payload[f]);
                if (n === undefined) {
                    delete payload[f];
                } else {
                    payload[f] = n;
                }
            });

            // Map projectName back to projectId
            const selectedProj = projects.find(p => p.name === formData.projectName);
            if (selectedProj) {
                payload.projectId = selectedProj._id || selectedProj.id;
            }

            // Map Lookup String Values / Objects to their ObjectId references (Web CRM parity)
            const referenceLookupFields = ['Category', 'SubCategory', 'Unit Type', 'Property Type', 'Source'];

            const lookupMeta: Record<string, string> = {
                'Category': 'category',
                'SubCategory': 'subCategory',
                'Unit Type': 'unitType',
                'Property Type': 'propertyType',
                'Status': 'status',
                'Deal Type': 'dealType',
                'Transaction Type': 'transactionType',
                'Source': 'source',
                'Intent': 'intent'
            };

            referenceLookupFields.forEach(lookupKey => {
                const fieldKey = lookupMeta[lookupKey];
                if (!fieldKey || !payload[fieldKey]) return;
                if (typeof payload[fieldKey] === 'object') {
                    payload[fieldKey] = payload[fieldKey]._id || payload[fieldKey].id || payload[fieldKey].lookup_value || '';
                }
                if (typeof payload[fieldKey] === 'string') {
                    const rawStr = payload[fieldKey].trim();
                    if (/^[0-9a-fA-F]{24}$/.test(rawStr)) {
                        payload[fieldKey] = rawStr;
                        return;
                    }
                    const lookupsForType = getLookupsByType(lookupKey);
                    const foundId = lookupsForType.find(
                        (l: any) => String(l.lookup_value || '').trim().toLowerCase() === rawStr.toLowerCase()
                    )?._id;
                    if (foundId) payload[fieldKey] = foundId;
                }
            });

            // Strip nested objects to strictly send IDs strings for party/lookup fields
            if (formData.isOwnerSelected && formData.owner) {
                payload.owner = typeof formData.owner === 'object' ? formData.owner._id || formData.owner.id : formData.owner;
                if (typeof formData.owner === 'object') {
                    payload.ownerName = formData.owner.name || formData.owner.fullName || undefined;
                    payload.ownerPhone = formData.owner.phones?.[0]?.number || formData.owner.phone || formData.owner.mobile || undefined;
                }
            } else {
                payload.owner = null;
            }
            if (formData.isAssociateSelected && formData.associatedContact) {
                payload.associatedContact = typeof formData.associatedContact === 'object' ? formData.associatedContact._id || formData.associatedContact.id : formData.associatedContact;
                if (typeof formData.associatedContact === 'object') {
                    payload.associateName = formData.associatedContact.name || formData.associatedContact.fullName || undefined;
                    payload.associatePhone = formData.associatedContact.phones?.[0]?.number || formData.associatedContact.phone || formData.associatedContact.mobile || undefined;
                }
            } else {
                payload.associatedContact = null;
            }

            // Website Description & Anti-Poaching Privacy Sync (Web CRM parity)
            const trimmedDesc = String(formData.description || '').trim();
            payload.description = trimmedDesc;
            payload.websiteMetadata = {
                ...(formData.websiteMetadata || {}),
                shareUnitNumber: !Boolean(formData.autoPromote?.privacy?.hideUnitNo),
                shareLocation: !Boolean(formData.autoPromote?.privacy?.hideLocation),
                description: trimmedDesc,
            };
            payload.autoPromote = {
                ...(formData.autoPromote || {}),
                privacy: {
                    hideUnitNo: Boolean(formData.autoPromote?.privacy?.hideUnitNo),
                    hideLocation: Boolean(formData.autoPromote?.privacy?.hideLocation),
                    priceOnRequest: Boolean(formData.autoPromote?.privacy?.priceOnRequest),
                },
            };

            // Unify Rental price <-> monthlyRent and build full rentalConfig + autoSyncMandate payload
            if (isRentalDealPayload) {
                const resolvedMonthlyRent = toCleanNumber(payload.price) ?? toCleanNumber(payload.expectedRent);
                if (resolvedMonthlyRent !== undefined) {
                    payload.price = resolvedMonthlyRent;
                    payload.expectedRent = resolvedMonthlyRent;
                    if (!payload.priceInWords && resolvedMonthlyRent > 0) {
                        payload.priceInWords = numberToIndianWords(resolvedMonthlyRent);
                    }
                }

                payload.financialDetails = {
                    ...(payload.financialDetails && typeof payload.financialDetails === 'object' ? payload.financialDetails : {}),
                    ...(resolvedMonthlyRent !== undefined ? { monthlyRent: resolvedMonthlyRent } : {}),
                    ...(payload.securityDeposit !== undefined ? { securityDeposit: payload.securityDeposit } : {}),
                    ...(payload.leaseTermMonths !== undefined ? { leaseTermMonths: payload.leaseTermMonths } : {}),
                    ...(payload.lockInMonths !== undefined ? { lockInMonths: payload.lockInMonths } : {}),
                    escalationPercent: payload.escalationPercent !== undefined ? payload.escalationPercent : 5,
                };

                payload.autoSyncMandate = Boolean(formData.autoSyncMandate);
                payload.rentalConfig = {
                    availableFrom: formData.availableFrom || null,
                    preferredTenantType: formData.preferredTenantType || 'Any',
                    maintenanceCharges: payload.maintenanceCharges ?? 0,
                    electricityBill: formData.electricityBill || 'Metered',
                    waterBill: formData.waterBill || 'Included',
                    parkingIncluded: Boolean(formData.parkingIncluded),
                    petAllowed: Boolean(formData.petAllowed),
                    mandateType: formData.mandateType || 'Exclusive',
                    mandateExpiryDays: payload.mandateExpiryDays ?? 15,
                    mandateExpiryDate: formData.mandateExpiryDate || null,
                    consentMethod: formData.consentMethod || 'Digital',
                    commissionType: formData.commissionType || 'Percentage',
                    commissionPercent: payload.commissionPercent ?? 100,
                    commissionNotes: formData.commissionNotes || '',
                    ownerBrokerageAmount: payload.ownerBrokerageAmount ?? 0,
                    tenantBrokerageAmount: payload.tenantBrokerageAmount ?? 0,
                    maxOccupants: payload.maxOccupants ?? null,
                    vegetarianOnly: Boolean(formData.vegetarianOnly),
                    specificRequirements: formData.specificRequirements || '',
                    internalNotes: formData.internalNotes || '',
                    autoSyncMandate: Boolean(formData.autoSyncMandate),
                    heartbeat: {
                        enabled: Boolean(formData.heartbeatEnabled),
                        intervalDays: payload.heartbeatIntervalDays ?? 3,
                    },
                };
            }

            // Other populated drop downs
            payload.teams = (formData.teams || []).map((t: any) => typeof t === 'object' ? (t?._id || t?.id) : t).filter(Boolean);
            if (payload.teams.length === 0 && formData.team) {
                const tid = typeof formData.team === 'object' ? (formData.team?._id || formData.team?.id) : formData.team;
                if (tid) payload.teams = [tid];
            }
            if (payload.assignedTo && typeof payload.assignedTo === 'object') payload.assignedTo = payload.assignedTo._id || payload.assignedTo.id;

            // Normalize legacy Won/Lost labels to canonical backend Deal stages
            if (payload.stage === "Won") payload.stage = "Closed Won";
            if (payload.stage === "Lost") payload.stage = "Closed Lost";
            payload.status = payload.stage || payload.status || "Open";

            // Optional: If units is loaded, set inventoryId to sync inventory status
            const selectedUnit = units.find(u => (u.unitNo === formData.unitNo || u.unitNumber === formData.unitNo));
            if (selectedUnit && selectedUnit._id) {
                payload.inventoryId = selectedUnit._id;
            }

            // ── Enterprise Field Rules Validation (Backend Rules) ──────────
            // Admin-configured mandatory/pattern rules from backend.
            // Cached 5 min — no extra latency on repeated form opens.
            const validationResult = await validateWithFieldRules('deal', payload);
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
                console.log('[Deal] Saving deal keys:', Object.keys(payload).length);
            }

            const res = id
                ? await safeApiCallSingle<any>(() => api.put(`/deals/${id}`, payload))
                : await safeApiCallSingle<any>(() => api.post('/deals', payload));

            
            if (!res.error) {
                // Global Sync Dispatch
                const { emitSyncEvent, SyncEvents } = require("@/utils/sync-events");
                emitSyncEvent(SyncEvents.DEAL_UPDATED, { id: id || res.data?._id });

                Alert.alert("✅ Success", `Deal ${id ? "updated" : "created"} successfully!`);
                router.dismissAll();
                router.replace("/(tabs)/deals");
            } else {
                throw new Error(res.error || "Failed to save deal.");
            }
        } catch (e: any) {
            console.error("Deal save network/runtime error:", e);
            Alert.alert("Save Error", e.message || "An unexpected error occurred while saving.");
        } finally {
            setIsSaving(false);
        }
    };

    // Remove blocking spinner for "Instant Open" experience

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title={id ? "Edit Deal" : "New Deal"}
                subtitle={`Step ${step + 1} of ${FORM_STEPS.length} • ${FORM_STEPS[step]}`}
                badgeLabel={id ? "Edit" : "New"}
                badgeColor={id ? "#D97706" : "#2563EB"}
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/deals"))}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionLoading={isSaving}
            />

            {/* Steps */}
            <FormStepBar steps={FORM_STEPS} currentStep={step} onStepPress={(i) => setStep(i)} />

            <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 110 }]}>
                {step === 0 && (
                    <View>
                        <SectionTitle title="Intent" icon="🎯" />
                        <View style={styles.intentRow}>
                            {["Sell", "Rent", "Lease"].map(opt => (
                                <TouchableOpacity
                                    key={opt}
                                    style={[styles.intentBtn, formData.intent === opt && styles.intentBtnActive]}
                                    onPress={() => {
                                        if (!isRentalIntentValue(opt)) {
                                            setFormData((prev: any) => ({
                                                ...prev,
                                                intent: opt,
                                                floor: "",
                                                rentalScope: "WHOLE_UNIT",
                                                floorBuiltupSummary: null,
                                                builtupDetails: unitFloorsMeta.fullBuiltupRows.length > 0 ? unitFloorsMeta.fullBuiltupRows : prev.builtupDetails,
                                            }));
                                        } else {
                                            setFormData((prev: any) => ({ ...prev, intent: opt }));
                                        }
                                    }}
                                >
                                    <Text style={[styles.intentText, formData.intent === opt && styles.intentTextActive]}>{opt}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <SectionTitle title="Property Details" icon="🏢" />
                        <FormLabel label="Project Name" required />
                        <TouchableOpacity style={styles.pickerContainer} onPress={() => setActiveDropdown('project')}>
                            <Text style={[styles.nativeSelect, !formData.projectName && { color: '#94A3B8' }]}>
                                {formData.projectName || "Select Project"}
                            </Text>
                            <Ionicons name="chevron-down" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                        </TouchableOpacity>

                        <View style={styles.row}>
                            <View style={{ flex: 1, marginRight: 8 }}>
                                <FormLabel label="Block" />
                                <TouchableOpacity
                                    style={[styles.pickerContainer, !formData.projectName && { opacity: 0.6 }]}
                                    onPress={() => formData.projectName && setActiveDropdown('block')}
                                >
                                    <Text style={[styles.nativeSelect, !formData.block && { color: '#94A3B8' }]}>
                                        {formData.block || "Select Block"}
                                    </Text>
                                    <Ionicons name="chevron-down" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                                </TouchableOpacity>
                            </View>
                            <View style={{ flex: 1 }}>
                                <FormLabel label="Unit No." />
                                {(() => {
                                    const projObj = projects.find(p => p.name === formData.projectName);
                                    const hasBlocks = Boolean(
                                        projObj?.blocks?.some((b: any) => Boolean(typeof b === 'string' ? b : b?.name))
                                    );
                                    const unitDisabled = !formData.projectName || (hasBlocks && !formData.block) || isLoadingUnits;
                                    return (
                                        <TouchableOpacity
                                            testID="add-deal-unit-trigger"
                                            style={[styles.pickerContainer, unitDisabled && { opacity: 0.6 }]}
                                            onPress={() => !unitDisabled && setActiveDropdown('unit')}
                                        >
                                            <Text style={[styles.nativeSelect, !formData.unitNo && { color: '#94A3B8' }]}>
                                                {isLoadingUnits ? "Loading..." : (formData.unitNo || "Select Unit")}
                                            </Text>
                                            <Ionicons name="chevron-down" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                                        </TouchableOpacity>
                                    );
                                })()}
                            </View>
                        </View>

                        {isRentalIntentValue(formData.intent) && (
                            <View style={{ marginTop: 4 }}>
                                <FormLabel label="Floor (Saved Built-up Only)" required={unitFloorsMeta.hasSavedBuiltupFloors} />
                                <TouchableOpacity
                                    testID="add-deal-floor-trigger"
                                    style={[styles.pickerContainer, (!formData.unitNo || !formData.inventoryId || unitFloorsMeta.loading) && { opacity: 0.6 }]}
                                    onPress={() => {
                                        if (formData.unitNo && formData.inventoryId && !unitFloorsMeta.loading) {
                                            setActiveDropdown('floor');
                                        }
                                    }}
                                >
                                    <Text style={[styles.nativeSelect, !formData.floor && { color: '#94A3B8' }]}>
                                        {!formData.unitNo
                                            ? "Select Unit First"
                                            : unitFloorsMeta.loading
                                                ? "Loading Saved Floors..."
                                                : formData.floor
                                                    ? `${formData.floor}${formData.floorBuiltupSummary?.totalArea ? ` (${formData.floorBuiltupSummary.totalArea} ${formData.floorBuiltupSummary.areaUnit || 'Sq.Ft.'})` : ''}`
                                                    : unitFloorsMeta.hasSavedBuiltupFloors
                                                        ? "Select Saved Floor..."
                                                        : "No Saved Floors — Whole Unit"}
                                    </Text>
                                    <Ionicons name="chevron-down" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                                </TouchableOpacity>

                                {formData.unitNo && formData.inventoryId && !unitFloorsMeta.loading ? (
                                    !unitFloorsMeta.hasSavedBuiltupFloors ? (
                                        <View
                                            testID="mobile-no-saved-floors-banner"
                                            style={{
                                                marginTop: 10,
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: "#FFFBEB",
                                                borderWidth: 1,
                                                borderColor: "#FDE68A",
                                                gap: 8,
                                            }}
                                        >
                                            <Text style={{ fontSize: 12, fontWeight: "700", color: "#92400E" }}>
                                                No floor-wise built-up saved for Unit #{formData.unitNo}. Add built-up rows to rent floor-by-floor, or save as a Whole Unit deal.
                                            </Text>
                                            <TouchableOpacity
                                                testID="mobile-add-builtup-btn"
                                                onPress={() => router.push(`/add-builtup-details?id=${formData.inventoryId}&type=Inventory`)}
                                                style={{
                                                    alignSelf: "flex-start",
                                                    backgroundColor: "#D97706",
                                                    paddingHorizontal: 12,
                                                    paddingVertical: 7,
                                                    borderRadius: 8,
                                                    flexDirection: "row",
                                                    alignItems: "center",
                                                    gap: 6,
                                                }}
                                            >
                                                <Ionicons name="add-circle-outline" size={14} color="#FFFFFF" />
                                                <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "800" }}>Add Built-up Details</Text>
                                            </TouchableOpacity>
                                        </View>
                                    ) : formData.floor ? (
                                        <View
                                            testID="mobile-selected-floor-specs"
                                            style={{
                                                marginTop: 10,
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: "#ECFDF5",
                                                borderWidth: 1,
                                                borderColor: "#A7F3D0",
                                                gap: 8,
                                            }}
                                        >
                                            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                                                <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#065F46" }}>
                                                    {formData.floor} • {formData.floorBuiltupSummary?.totalArea || 0} {formData.floorBuiltupSummary?.areaUnit || "Sq.Ft."}
                                                </Text>
                                                <TouchableOpacity
                                                    onPress={() => router.push(`/add-builtup-details?id=${formData.inventoryId}&type=Inventory`)}
                                                >
                                                    <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#047857", textDecorationLine: "underline" }}>
                                                        Edit Built-up
                                                    </Text>
                                                </TouchableOpacity>
                                            </View>
                                            {Array.isArray(formData.builtupDetails) && formData.builtupDetails.length > 0 && (
                                                <View style={{ gap: 4 }}>
                                                    {formData.builtupDetails.map((row: any, rIdx: number) => (
                                                        <View key={`${row.cluster || 'r'}-${rIdx}`} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#FFFFFF", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: "#D1FAE5" }}>
                                                            <Text style={{ fontSize: 12, fontWeight: "700", color: "#0F172A" }}>{row.cluster || `Section ${rIdx + 1}`}</Text>
                                                            <Text style={{ fontSize: 11.5, fontWeight: "600", color: "#475569" }}>
                                                                {row.width && row.length ? `${row.width}×${row.length} ft · ` : ""}{row.totalArea ? `${row.totalArea} Sq.Ft.` : "—"}
                                                            </Text>
                                                        </View>
                                                    ))}
                                                </View>
                                            )}
                                        </View>
                                    ) : (
                                        <View style={{ marginTop: 8, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 4 }}>
                                            <Text style={{ fontSize: 11.5, fontWeight: "600", color: "#047857" }}>
                                                {unitFloorsMeta.floors.length} saved floor(s) ready — pick a floor above
                                            </Text>
                                            <TouchableOpacity onPress={() => router.push(`/add-builtup-details?id=${formData.inventoryId}&type=Inventory`)}>
                                                <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#047857", textDecorationLine: "underline" }}>+ Manage Floors</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )
                                ) : null}
                            </View>
                        )}

                        {formData.unitNo && (formData.unitOwners?.length > 0 || formData.unitAssociates?.length > 0) ? (
                            <View testID="mobile-deal-parties-card" style={[styles.partyBox, { marginTop: 12 }]}>
                                <Text style={styles.partyBoxTitle}>Unit Contacts & Parties</Text>

                                {formData.unitOwners?.length > 0 && (
                                    <View style={[styles.toggleRow, { marginVertical: 4, marginBottom: 8 }]}>
                                        <Text style={styles.toggleLabel}>Include Owner on Deal</Text>
                                        <Switch
                                            testID="deal-include-owner-switch"
                                            value={Boolean(formData.isOwnerSelected)}
                                            onValueChange={(v) => setFormData((prev: any) => ({
                                                ...prev,
                                                isOwnerSelected: v,
                                                owner: v ? (prev.owner || prev.unitOwners?.[0] || null) : prev.owner,
                                            }))}
                                        />
                                    </View>
                                )}

                                {formData.unitOwners?.map((owner: any, idx: number) => {
                                    const isSelectedOwner = Boolean(formData.isOwnerSelected && extractEntityId(formData.owner) === extractEntityId(owner));
                                    return (
                                        <TouchableOpacity
                                            key={`owner-${idx}`}
                                            onPress={() => setFormData((prev: any) => ({ ...prev, owner, isOwnerSelected: true }))}
                                            style={[
                                                styles.partyItem,
                                                idx === formData.unitOwners.length - 1 && !formData.unitAssociates?.length && { borderBottomWidth: 0 },
                                                isSelectedOwner && { backgroundColor: '#EFF6FF', borderRadius: 10, paddingHorizontal: 8 },
                                            ]}
                                        >
                                            <View style={styles.partyAvatar}>
                                                <Ionicons name={isSelectedOwner ? "checkmark-circle" : "person"} size={14} color="#1E3A8A" />
                                            </View>
                                            <View style={{ flex: 1, marginLeft: 12 }}>
                                                <Text style={styles.partyLabel}>Owner {formData.unitOwners.length > 1 ? idx + 1 : ''}</Text>
                                                <Text style={styles.partyText}>{owner.name || owner.fullName || "—"}</Text>
                                                {formatPhone(owner.phone || owner.mobile || owner.phones?.[0]?.number) && (
                                                    <Text style={styles.partySubText}>{formatPhone(owner.phone || owner.mobile || owner.phones?.[0]?.number)}</Text>
                                                )}
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}

                                {formData.unitAssociates?.length > 0 && (
                                    <View style={[styles.toggleRow, { marginVertical: 4, marginTop: 10, marginBottom: 8 }]}>
                                        <Text style={styles.toggleLabel}>Include Associate / Dealer</Text>
                                        <Switch
                                            testID="deal-include-associate-switch"
                                            value={Boolean(formData.isAssociateSelected)}
                                            onValueChange={(v) => setFormData((prev: any) => ({
                                                ...prev,
                                                isAssociateSelected: v,
                                                associatedContact: v ? (prev.associatedContact || prev.unitAssociates?.[0] || null) : prev.associatedContact,
                                            }))}
                                        />
                                    </View>
                                )}

                                {formData.unitAssociates?.map((assoc: any, idx: number) => {
                                    const isSelectedAssoc = Boolean(formData.isAssociateSelected && extractEntityId(formData.associatedContact) === extractEntityId(assoc));
                                    return (
                                        <TouchableOpacity
                                            key={`assoc-${idx}`}
                                            onPress={() => setFormData((prev: any) => ({ ...prev, associatedContact: assoc, isAssociateSelected: true }))}
                                            style={[
                                                styles.partyItem,
                                                idx === formData.unitAssociates.length - 1 && { borderBottomWidth: 0 },
                                                isSelectedAssoc && { backgroundColor: '#EEF2FF', borderRadius: 10, paddingHorizontal: 8 },
                                            ]}
                                        >
                                            <View style={[styles.partyAvatar, { backgroundColor: '#EEF2FF' }]}>
                                                <Ionicons name={isSelectedAssoc ? "checkmark-circle" : "people"} size={14} color="#6366F1" />
                                            </View>
                                            <View style={{ flex: 1, marginLeft: 12 }}>
                                                <Text style={[styles.partyLabel, { color: '#6366F1' }]}>Agent/Associate {formData.unitAssociates.length > 1 ? idx + 1 : ''}</Text>
                                                <Text style={styles.partyText}>{assoc.name || assoc.fullName || "—"}</Text>
                                                {formatPhone(assoc.phone || assoc.mobile || assoc.phones?.[0]?.number) && (
                                                    <Text style={styles.partySubText}>{formatPhone(assoc.phone || assoc.mobile || assoc.phones?.[0]?.number)}</Text>
                                                )}
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        ) : null}
                    </View>
                )}

                {step === 1 && (
                    <View>
                        <SectionTitle title="Financials & Pricing" icon="💰" />

                        {formData.size ? (
                            <View style={{ backgroundColor: '#F0F9FF', padding: 12, borderRadius: 12, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#BAE6FD' }}>
                                <Ionicons name="expand-outline" size={16} color="#0369A1" />
                                <Text style={{ fontSize: 14, color: '#0369A1', fontWeight: '700' }}>
                                    Property Size: {formData.size} {formData.sizeUnit || 'Sq.Ft.'}
                                </Text>
                            </View>
                        ) : null}

                        <View style={styles.intentRow}>
                            <TouchableOpacity
                                style={[styles.intentBtn, formData.pricingMode === 'Total' && styles.intentBtnActive]}
                                onPress={() => setFormData({ ...formData, pricingMode: 'Total' })}
                            >
                                <Text style={[styles.intentText, formData.pricingMode === 'Total' && styles.intentTextActive]}>Total Amount</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.intentBtn, formData.pricingMode === 'Rate' && styles.intentBtnActive]}
                                onPress={() => setFormData({ ...formData, pricingMode: 'Rate' })}
                            >
                                <Text style={[styles.intentText, formData.pricingMode === 'Rate' && styles.intentTextActive]}>Per Unit Rate</Text>
                            </TouchableOpacity>
                        </View>

                        {priceSuggestion?.priceBands ? (
                            <View style={{ backgroundColor: '#ECFDF5', padding: 12, borderRadius: 12, marginBottom: 14, borderWidth: 1, borderColor: '#A7F3D0' }}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#065F46' }}>AI Benchmark Price Suggestion</Text>
                                    {priceSuggestion.priceBands.recommended ? (
                                        <TouchableOpacity
                                            onPress={() => handlePriceChange('quotePrice', String(Math.round(priceSuggestion.priceBands.recommended)))}
                                            style={{ backgroundColor: '#059669', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}
                                        >
                                            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Apply</Text>
                                        </TouchableOpacity>
                                    ) : null}
                                </View>
                                <Text style={{ fontSize: 12, color: '#047857', marginTop: 4, fontWeight: '600' }}>
                                    Range: ₹{Number(priceSuggestion.priceBands.min || 0).toLocaleString('en-IN')} – ₹{Number(priceSuggestion.priceBands.max || 0).toLocaleString('en-IN')}
                                    {priceSuggestion.priceBands.recommended ? ` • Recommended: ₹${Number(priceSuggestion.priceBands.recommended).toLocaleString('en-IN')}` : ''}
                                </Text>
                            </View>
                        ) : null}

                        <FormLabel label={`${isRentalIntentValue(formData.intent) ? 'Expected Monthly Rent' : 'Expected Price'} ${formData.pricingMode === 'Rate' ? '(Rate)' : '(Total)'}`} />
                        <TextInput
                            testID="deal-expected-price-input"
                            style={styles.input}
                            value={formData.pricingMode === 'Total' ? (formData.price || (isRentalIntentValue(formData.intent) ? formData.expectedRent : '')) : formData.ratePrice}
                            keyboardType="numeric"
                            placeholder={isRentalIntentValue(formData.intent) ? `Enter monthly ${formData.intent.toLowerCase()} (₹)` : "Enter expected price"}
                            onChangeText={t => handlePriceChange(formData.pricingMode === 'Total' ? 'price' : 'ratePrice', t)}
                        />
                        {formData.priceInWords ? <Text style={styles.wordsText}>({formData.priceInWords} Rupees Only)</Text> : null}

                        <FormLabel label={`${isRentalIntentValue(formData.intent) ? 'Quote Monthly Rent' : 'Quote Price'} ${formData.pricingMode === 'Rate' ? '(Rate)' : '(Total)'}`} />
                        <TextInput
                            testID="deal-quote-price-input"
                            style={styles.input}
                            value={formData.pricingMode === 'Total' ? formData.quotePrice : formData.quoteRatePrice}
                            keyboardType="numeric"
                            onChangeText={t => handlePriceChange(formData.pricingMode === 'Total' ? 'quotePrice' : 'quoteRatePrice', t)}
                        />
                        {formData.quotePriceInWords ? <Text style={styles.wordsText}>({formData.quotePriceInWords} Rupees Only)</Text> : null}

                        <View style={styles.toggleRow}>
                            <Text style={styles.toggleLabel}>Negotiable</Text>
                            <Switch
                                testID="deal-negotiable-switch"
                                value={Boolean(formData.pricingNature.negotiable)}
                                onValueChange={v => setFormData((prev: any) => ({
                                    ...prev,
                                    pricingNature: { negotiable: v, fixed: v ? false : prev.pricingNature.fixed },
                                }))}
                            />
                        </View>
                        <View style={styles.toggleRow}>
                            <Text style={styles.toggleLabel}>Fixed Price</Text>
                            <Switch
                                testID="deal-fixed-switch"
                                value={Boolean(formData.pricingNature.fixed)}
                                onValueChange={v => setFormData((prev: any) => ({
                                    ...prev,
                                    pricingNature: { fixed: v, negotiable: v ? false : prev.pricingNature.negotiable },
                                }))}
                            />
                        </View>

                        {isRentalIntentValue(formData.intent) && (
                            <View testID="mobile-rental-mandate-card" style={{ marginTop: 20, padding: 16, backgroundColor: '#f0f9ff', borderRadius: 16, borderWidth: 1, borderColor: '#bae6fd' }}>
                                <SectionTitle title="Rental Commercials & Owner Mandate" icon="📜" />

                                <View style={[styles.toggleRow, { marginTop: 4, borderColor: formData.autoSyncMandate ? '#2563EB' : '#E2E8F0', backgroundColor: formData.autoSyncMandate ? '#EFF6FF' : '#FFFFFF' }]}>
                                    <View style={{ flex: 1, paddingRight: 8 }}>
                                        <Text style={[styles.toggleLabel, { color: '#1E3A8A', fontWeight: '700' }]}>Auto-Sync Rental Mandate</Text>
                                        <Text style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>Creates Draft Mandate + Heartbeat on Save so unit is ready for booking</Text>
                                    </View>
                                    <Switch
                                        testID="deal-auto-sync-mandate-switch"
                                        value={Boolean(formData.autoSyncMandate)}
                                        onValueChange={v => setFormData((prev: any) => ({ ...prev, autoSyncMandate: v }))}
                                    />
                                </View>

                                <FormLabel label="Security Deposit (₹)" />
                                <TextInput
                                    testID="deal-security-deposit-input"
                                    style={styles.input}
                                    value={formData.securityDeposit}
                                    keyboardType="numeric"
                                    onChangeText={t => setFormData({ ...formData, securityDeposit: t })}
                                    placeholder="Enter security deposit amount"
                                />

                                <View style={styles.row}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <FormLabel label="Lease Term (Months)" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.leaseTermMonths}
                                            keyboardType="numeric"
                                            onChangeText={t => setFormData({ ...formData, leaseTermMonths: t })}
                                            placeholder="11"
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <FormLabel label="Lock-in (Months)" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.lockInMonths}
                                            keyboardType="numeric"
                                            onChangeText={t => setFormData({ ...formData, lockInMonths: t })}
                                            placeholder="6"
                                        />
                                    </View>
                                </View>

                                <View style={styles.row}>
                                    <View style={{ flex: 1, marginRight: 8 }}>
                                        <FormLabel label="Escalation (%)" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.escalationPercent}
                                            keyboardType="numeric"
                                            onChangeText={t => setFormData({ ...formData, escalationPercent: t })}
                                            placeholder="5"
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <FormLabel label="Maintenance (₹/mo)" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.maintenanceCharges}
                                            keyboardType="numeric"
                                            onChangeText={t => setFormData({ ...formData, maintenanceCharges: t })}
                                            placeholder="0"
                                        />
                                    </View>
                                </View>

                                <FormLabel label="Available From (YYYY-MM-DD)" />
                                <TextInput
                                    style={styles.input}
                                    value={formData.availableFrom}
                                    onChangeText={t => setFormData({ ...formData, availableFrom: t })}
                                    placeholder="YYYY-MM-DD"
                                />

                                <TouchableOpacity
                                    testID="toggle-rental-advanced-btn"
                                    onPress={() => setShowRentalAdvanced(v => !v)}
                                    style={{ marginTop: 14, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#E0F2FE', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                                >
                                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0369A1' }}>
                                        Utilities, Tenant Profile & Mandate Config
                                    </Text>
                                    <Ionicons name={showRentalAdvanced ? "chevron-up" : "chevron-down"} size={16} color="#0369A1" />
                                </TouchableOpacity>

                                {showRentalAdvanced && (
                                    <View style={{ marginTop: 8 }}>
                                        <FormLabel label="Mandate Type" />
                                        <SelectButton
                                            value={formData.mandateType}
                                            placeholder="Mandate Type"
                                            options={["Exclusive", "Non-Exclusive"].map(s => ({ label: s, value: s }))}
                                            onSelect={v => v && setFormData({ ...formData, mandateType: v })}
                                        />

                                        <View style={styles.row}>
                                            <View style={{ flex: 1, marginRight: 8 }}>
                                                <FormLabel label="Mandate Term (Days)" />
                                                <TextInput
                                                    style={styles.input}
                                                    value={formData.mandateExpiryDays}
                                                    keyboardType="numeric"
                                                    onChangeText={t => setFormData({ ...formData, mandateExpiryDays: t })}
                                                    placeholder="15"
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <FormLabel label="Max Occupants" />
                                                <TextInput
                                                    style={styles.input}
                                                    value={formData.maxOccupants}
                                                    keyboardType="numeric"
                                                    onChangeText={t => setFormData({ ...formData, maxOccupants: t })}
                                                    placeholder="Optional"
                                                />
                                            </View>
                                        </View>

                                        <FormLabel label="Consent Method" />
                                        <SelectButton
                                            value={formData.consentMethod}
                                            placeholder="Consent Method"
                                            options={["Digital", "WhatsApp", "Physical", "Phone Call", "Email"].map(s => ({ label: s, value: s }))}
                                            onSelect={v => v && setFormData({ ...formData, consentMethod: v })}
                                        />

                                        <FormLabel label="Commission Model" />
                                        <SelectButton
                                            value={formData.commissionType}
                                            placeholder="Commission Model"
                                            options={[
                                                { label: "% of Monthly Rent", value: "Percentage" },
                                                { label: "Fixed Amount (₹)", value: "Fixed" }
                                            ]}
                                            onSelect={v => v && setFormData({ ...formData, commissionType: v })}
                                        />

                                        <View style={styles.row}>
                                            <View style={{ flex: 1, marginRight: 8 }}>
                                                <FormLabel label={formData.commissionType === 'Percentage' ? "Owner Commission (%)" : "Owner Brokerage (₹)"} />
                                                <TextInput
                                                    style={styles.input}
                                                    value={formData.commissionType === 'Percentage' ? formData.commissionPercent : formData.ownerBrokerageAmount}
                                                    keyboardType="numeric"
                                                    onChangeText={t => setFormData(
                                                        formData.commissionType === 'Percentage'
                                                            ? { ...formData, commissionPercent: t }
                                                            : { ...formData, ownerBrokerageAmount: t }
                                                    )}
                                                    placeholder={formData.commissionType === 'Percentage' ? "100" : "Fixed ₹"}
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <FormLabel label="Tenant Brokerage (₹)" />
                                                <TextInput
                                                    style={styles.input}
                                                    value={formData.tenantBrokerageAmount}
                                                    keyboardType="numeric"
                                                    onChangeText={t => setFormData({ ...formData, tenantBrokerageAmount: t })}
                                                    placeholder="0"
                                                />
                                            </View>
                                        </View>

                                        <FormLabel label="Preferred Tenant" />
                                        <SelectButton
                                            value={formData.preferredTenantType}
                                            placeholder="Preferred Tenant"
                                            options={["Any", "Family", "Bachelor", "Working Professional", "Company/Corporate"].map(s => ({ label: s, value: s }))}
                                            onSelect={v => v && setFormData({ ...formData, preferredTenantType: v })}
                                        />

                                        <FormLabel label="Electricity Bill" />
                                        <SelectButton
                                            value={formData.electricityBill}
                                            placeholder="Electricity"
                                            options={["Metered", "Separate", "Included"].map(s => ({ label: s, value: s }))}
                                            onSelect={v => v && setFormData({ ...formData, electricityBill: v })}
                                        />

                                        <FormLabel label="Water Bill" />
                                        <SelectButton
                                            value={formData.waterBill}
                                            placeholder="Water"
                                            options={["Included", "Separate", "Fixed"].map(s => ({ label: s, value: s }))}
                                            onSelect={v => v && setFormData({ ...formData, waterBill: v })}
                                        />

                                        <View style={styles.toggleRow}>
                                            <Text style={styles.toggleLabel}>Parking Included</Text>
                                            <Switch value={Boolean(formData.parkingIncluded)} onValueChange={v => setFormData({ ...formData, parkingIncluded: v })} />
                                        </View>
                                        <View style={styles.toggleRow}>
                                            <Text style={styles.toggleLabel}>Pets Allowed</Text>
                                            <Switch value={Boolean(formData.petAllowed)} onValueChange={v => setFormData({ ...formData, petAllowed: v })} />
                                        </View>
                                        <View style={styles.toggleRow}>
                                            <Text style={styles.toggleLabel}>Vegetarian Only</Text>
                                            <Switch value={Boolean(formData.vegetarianOnly)} onValueChange={v => setFormData({ ...formData, vegetarianOnly: v })} />
                                        </View>
                                        <View style={styles.toggleRow}>
                                            <Text style={styles.toggleLabel}>Enable Availability Heartbeat</Text>
                                            <Switch value={Boolean(formData.heartbeatEnabled)} onValueChange={v => setFormData({ ...formData, heartbeatEnabled: v })} />
                                        </View>

                                        {formData.heartbeatEnabled && (
                                            <>
                                                <FormLabel label="Heartbeat Interval (Days)" />
                                                <TextInput
                                                    style={styles.input}
                                                    value={formData.heartbeatIntervalDays}
                                                    keyboardType="numeric"
                                                    onChangeText={t => setFormData({ ...formData, heartbeatIntervalDays: t })}
                                                    placeholder="3"
                                                />
                                            </>
                                        )}

                                        <FormLabel label="Specific Tenant Requirements" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.specificRequirements}
                                            onChangeText={t => setFormData({ ...formData, specificRequirements: t })}
                                            placeholder="e.g. Working family, no loud parties"
                                        />

                                        <FormLabel label="Mandate Internal Notes" />
                                        <TextInput
                                            style={styles.input}
                                            value={formData.internalNotes}
                                            onChangeText={t => setFormData({ ...formData, internalNotes: t })}
                                            placeholder="Key handover timing, owner constraints..."
                                        />
                                    </View>
                                )}
                            </View>
                        )}


                    </View>
                )}

                {step === 2 && (
                    <View>
                        <SectionTitle title="Deal Details" icon="📊" />

                        <FormLabel label="Deal Stage" />
                        <SelectButton
                            value={formData.stage}
                            placeholder="Stage"
                            options={DEFAULT_DEAL_STAGES.map(s => ({ label: s, value: s }))}
                            onSelect={v => setFormData({ ...formData, stage: v, status: v })}
                        />

                        {!isRentalIntentValue(formData.intent) && (
                            <>
                                <FormLabel label="Deal Type (Documentation)" />
                                <SelectButton
                                    value={formData.dealType}
                                    placeholder="Type"
                                    options={(dealMasterFields?.dealTypes?.length ? dealMasterFields.dealTypes : DEFAULT_DEAL_TYPES).map((s: any) => {
                                        const val = typeof s === 'string' ? s : (s?.lookup_value || s?.label || String(s));
                                        return { label: val, value: val };
                                    })}
                                    onSelect={v => setFormData({ ...formData, dealType: v })}
                                />

                                <FormLabel label="Transaction Type" />
                                <SelectButton
                                    value={formData.transactionType}
                                    placeholder="Select"
                                    options={["Full White", "Collector Rate", "Flexible"].map(s => ({ label: s, value: s }))}
                                    onSelect={v => setFormData({ ...formData, transactionType: v })}
                                />

                                {formData.transactionType === "Flexible" && (
                                    <View style={styles.sliderBox}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                                            <Text style={styles.sliderLabel}>White Component</Text>
                                            <Text style={styles.sliderValue}>{formData.flexiblePercentage}%</Text>
                                        </View>
                                        <TextInput
                                            style={styles.input}
                                            keyboardType="numeric"
                                            value={String(formData.flexiblePercentage)}
                                            onChangeText={t => setFormData({ ...formData, flexiblePercentage: parseInt(t) || 0 })}
                                            placeholder="Enter percentage 0-100"
                                        />
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                                            <Text style={styles.sliderHint}>0% (Full Cash)</Text>
                                            <Text style={styles.sliderHint}>100% (Full White)</Text>
                                        </View>
                                    </View>
                                )}
                            </>
                        )}

                        <FormLabel label="Source" />
                        <SelectButton
                            value={formData.source}
                            placeholder="Select Source"
                            options={(() => {
                                const rawSources: string[] = (dealMasterFields?.sources?.length ? dealMasterFields.sources : DEFAULT_DEAL_SOURCES)
                                    .map((s: any) => (typeof s === 'string' ? s : (s?.lookup_value || s?.label || String(s))))
                                    .filter(Boolean);
                                const merged = formData.source && !rawSources.includes(formData.source)
                                    ? [formData.source, ...rawSources]
                                    : rawSources;
                                return merged.map((s: string) => ({ label: s, value: s }));
                            })()}
                            onSelect={v => setFormData({ ...formData, source: v })}
                        />
                    </View>
                )}

                {step === 3 && (
                    <View>
                        <SectionTitle title="Marketing Command Center" icon="🚀" />
                        <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 15, paddingHorizontal: 4 }}>Select platforms to automatically publish this deal. Our AI engine will generate platform-specific content.</Text>
                        
                        <SectionTitle title="Publish On" icon="📢" />
                        <View style={styles.gridContainer}>
                            {[
                                { id: 'website', icon: 'globe', label: 'Website', color: '#2563eb' },
                                { id: 'facebook', icon: 'logo-facebook', label: 'Facebook', color: '#1877f2' },
                                { id: 'instagram', icon: 'logo-instagram', label: 'Instagram', color: '#e4405f' },
                                { id: 'whatsapp', icon: 'logo-whatsapp', label: 'WhatsApp', color: '#25d366' },
                                { id: 'linkedin', icon: 'logo-linkedin', label: 'LinkedIn', color: '#0077b5' },
                                { id: 'x', icon: 'logo-twitter', label: 'X', color: '#000000' }
                            ].map(platform => (
                                <TouchableOpacity
                                    key={platform.id}
                                    style={[styles.gridBtn, formData.publishOn[platform.id] && { borderColor: platform.color, backgroundColor: `${platform.color}15` }]}
                                    onPress={() => setFormData({
                                        ...formData,
                                        publishOn: { ...formData.publishOn, [platform.id]: !formData.publishOn[platform.id] }
                                    })}
                                >
                                    <Ionicons name={platform.icon as any} size={16} color={formData.publishOn[platform.id] ? platform.color : '#64748b'} />
                                    <Text style={[styles.gridBtnText, formData.publishOn[platform.id] && { color: platform.color }]}>{platform.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <View style={{ marginTop: 20 }}>
                            <SectionTitle title="AI Lead Matching & Outreach" icon="🎯" />
                            <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 15, paddingHorizontal: 4 }}>Automatically notify matching leads via selected channels upon deal creation.</Text>
                        </View>
                        
                        <SectionTitle title="Send Matched Deal" icon="✉️" />
                        <View style={styles.gridContainer}>
                            {[
                                { id: 'sms', icon: 'chatbubble-ellipses', label: 'SMS', color: '#6366f1' },
                                { id: 'whatsapp', icon: 'logo-whatsapp', label: 'WhatsApp', color: '#25d366' },
                                { id: 'email', icon: 'mail', label: 'Email', color: '#ef4444' },
                                { id: 'rcs', icon: 'chatbubbles', label: 'RCS', color: '#3b82f6' }
                            ].map(option => (
                                <TouchableOpacity
                                    key={option.id}
                                    style={[styles.gridBtn, formData.sendMatchedDeal[option.id] && { borderColor: option.color, backgroundColor: `${option.color}10` }]}
                                    onPress={() => setFormData({
                                        ...formData,
                                        sendMatchedDeal: { ...formData.sendMatchedDeal, [option.id]: !formData.sendMatchedDeal[option.id] }
                                    })}
                                >
                                    <Ionicons name={option.icon as any} size={16} color={formData.sendMatchedDeal[option.id] ? option.color : '#64748b'} />
                                    <Text style={[styles.gridBtnText, formData.sendMatchedDeal[option.id] && { color: option.color }]}>{option.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <SectionTitle title="System & Assignment" icon="⚙️" />
                        <FormLabel label="Team(s)" />
                        <TouchableOpacity style={styles.pickerContainer} onPress={() => setActiveDropdown('teams')}>
                            <Text style={[styles.nativeSelect, (formData.teams || []).length === 0 && { color: '#94A3B8' }]}>
                                {formData.teams && formData.teams.length > 0 ? `${formData.teams.length} Team(s) Selected` : "Select Teams"}
                            </Text>
                            <Ionicons name="people-outline" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                        </TouchableOpacity>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                            {formData.teams?.map((tid: string) => (
                                <View key={tid} style={{ backgroundColor: '#1E3A8A15', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginRight: 6, marginBottom: 6 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#1E3A8A' }}>{teams.find(t => (t._id || t.id) === tid)?.name || tid}</Text>
                                </View>
                            ))}
                        </View>

                        <FormLabel label="Assigned RM" />
                        <TouchableOpacity testID="add-deal-agent-trigger" style={styles.pickerContainer} onPress={() => setActiveDropdown('agent')}>
                            <Text style={[styles.nativeSelect, !formData.assignedTo && { color: '#94A3B8' }]}>
                                {(() => {
                                    const picked = users.find(u => (u._id || u.id) === formData.assignedTo);
                                    return picked ? (picked.fullName || picked.name || "Select Agent") : "Select Agent";
                                })()}
                            </Text>
                            <Ionicons name="chevron-down" size={18} color="#64748B" style={{ position: 'absolute', right: 12 }} />
                        </TouchableOpacity>

                        <FormLabel label="Visibility" />
                        <SelectButton value={formData.visibleTo} placeholder="Visibility" options={["Private", "Team", "Everyone"].map(v => ({ label: v, value: v }))} onSelect={v => setFormData({ ...formData, visibleTo: v })} />

                        <SectionTitle title="Website & Anti-Poaching Privacy" icon="🛡️" />
                        <View style={styles.toggleRow}>
                            <Text style={styles.toggleLabel}>Mask Unit # on Website</Text>
                            <Switch
                                testID="deal-mask-unit-switch"
                                value={Boolean(formData.autoPromote?.privacy?.hideUnitNo)}
                                onValueChange={v => setFormData((prev: any) => ({
                                    ...prev,
                                    autoPromote: { ...(prev.autoPromote || {}), privacy: { ...(prev.autoPromote?.privacy || {}), hideUnitNo: v } },
                                }))}
                            />
                        </View>
                        <View style={styles.toggleRow}>
                            <Text style={styles.toggleLabel}>Hide Exact Location Pin</Text>
                            <Switch
                                value={Boolean(formData.autoPromote?.privacy?.hideLocation)}
                                onValueChange={v => setFormData((prev: any) => ({
                                    ...prev,
                                    autoPromote: { ...(prev.autoPromote || {}), privacy: { ...(prev.autoPromote?.privacy || {}), hideLocation: v } },
                                }))}
                            />
                        </View>
                        <View style={styles.toggleRow}>
                            <Text style={styles.toggleLabel}>Price on Request (Hide Price)</Text>
                            <Switch
                                value={Boolean(formData.autoPromote?.privacy?.priceOnRequest)}
                                onValueChange={v => setFormData((prev: any) => ({
                                    ...prev,
                                    autoPromote: { ...(prev.autoPromote || {}), privacy: { ...(prev.autoPromote?.privacy || {}), priceOnRequest: v } },
                                }))}
                            />
                        </View>

                        <FormLabel label="Public Website Description" />
                        <TextInput
                            testID="deal-public-description-input"
                            style={[styles.input, { height: 100 }]}
                            multiline
                            value={formData.description}
                            onChangeText={t => setFormData({ ...formData, description: t })}
                            placeholder="Engaging property overview for public website & brochures..."
                        />

                        <FormLabel label="Internal Remarks / Notes" />
                        <TextInput style={[styles.input, { height: 100 }]} multiline value={formData.remarks} onChangeText={t => setFormData({ ...formData, remarks: t })} />
                    </View>
                )}
            </ScrollView>

            {/* Modals & Dropdowns */}
            <SearchableDropdown
                visible={activeDropdown === 'project'}
                onClose={() => setActiveDropdown(null)}
                options={projects.map(p => ({ label: p.name, value: p.name }))}
                placeholder="Select Project"
                onSelect={handleProjectChange}
            />
            <SearchableDropdown
                visible={activeDropdown === 'block'}
                onClose={() => setActiveDropdown(null)}
                options={projects.find(p => p.name === formData.projectName)?.blocks?.map((b: any) => ({ label: typeof b === 'string' ? b : b.name, value: typeof b === 'string' ? b : b.name })) || []}
                placeholder="Select Block"
                onSelect={val => setFormData({ ...formData, block: val, unitNo: "", floor: "", rentalScope: "WHOLE_UNIT", floorBuiltupSummary: null, inventoryId: "", builtupDetails: [], propertyType: "", size: "" })}
            />
            <SearchableDropdown
                visible={activeDropdown === 'unit'}
                onClose={() => setActiveDropdown(null)}
                options={units.map(u => ({ label: u.unitNo || u.unitNumber, value: u.unitNo || u.unitNumber }))}
                placeholder="Select Unit"
                onSelect={handleUnitChange}
            />
            <FormSelectorModal
                visible={activeDropdown === 'floor'}
                onClose={() => setActiveDropdown(null)}
                title="Select Saved Floor"
                subtitle={`Unit #${formData.unitNo || '—'} · From Built-up Details`}
                accentColor="#059669"
                icon="layers-outline"
                selectedValue={formData.floor}
                options={
                    unitFloorsMeta.hasSavedBuiltupFloors
                        ? unitFloorsMeta.floors.map((f) => {
                            const st = formatFloorOptionStatus(f, id ? String(id) : null);
                            return {
                                label: `${f.floor}${f.totalArea ? ` (${f.totalArea} ${f.areaUnit || 'Sq.Ft.'})` : ''}`,
                                value: f.floor,
                                subtitle: `${st.selectable ? '✓' : '✕'} ${st.label}${f.clusters?.length ? ` · ${f.clusters.slice(0, 3).join(', ')}` : ''}`,
                            };
                        })
                        : [{ label: 'Whole Unit (No Floor Split)', value: '', subtitle: 'Unit has no floor-wise built-up rows' }]
                }
                onSelect={(val) => {
                    handleFloorChange(val);
                    setActiveDropdown(null);
                }}
            />
            <MultiSearchableDropdown
                visible={activeDropdown === 'teams'}
                onClose={() => setActiveDropdown(null)}
                options={teams.map(t => ({ label: t.name, value: t._id || t.id }))}
                selectedValues={formData.teams}
                onToggle={(val: string) => {
                    const current = formData.teams || [];
                    const newList = current.includes(val) ? current.filter((i: string) => i !== val) : [...current, val];
                    setFormData({ ...formData, teams: newList, assignedTo: "" });
                }}
                placeholder="Select Teams"
            />
            <SearchableDropdown
                visible={activeDropdown === 'agent'}
                onClose={() => setActiveDropdown(null)}
                options={users
                    .filter((user: any) => {
                        if (!formData.teams || formData.teams.length === 0) return true;
                        const userTeamIds = extractTeamIdStrings(user);
                        return formData.teams.some((tid: string) => userTeamIds.includes(String(tid)));
                    })
                    .map((u: any) => ({ label: u.fullName || u.name || 'Unnamed Agent', value: u._id || u.id }))}
                placeholder="Select Agent"
                onSelect={val => setFormData({ ...formData, assignedTo: val })}
            />

            {/* Footer Navigation */}
            {step < FORM_STEPS.length - 1 ? (
                <FormStickyFooter
                    primaryLabel="Next Step"
                    onPrimaryPress={() => setStep(step + 1)}
                    primaryIcon="arrow-forward"
                    secondaryLabel={step > 0 ? "Previous" : undefined}
                    onSecondaryPress={step > 0 ? () => setStep(step - 1) : undefined}
                />
            ) : (
                <FormStickyFooter
                    primaryLabel="Finish & Save"
                    onPrimaryPress={handleSave}
                    primaryLoading={isSaving}
                    primaryDisabled={isSaving}
                    primaryIcon="checkmark-circle"
                    secondaryLabel="Previous"
                    onSecondaryPress={() => setStep(step - 1)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#F8FAFC" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    stepsRow: { flexDirection: "row", justifyContent: "space-around", paddingVertical: 14, borderBottomWidth: 1 },
    stepItem: { alignItems: "center", flex: 1 },
    stepCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#E2E8F0", justifyContent: "center", alignItems: "center", marginBottom: 4 },
    stepCircleActive: { backgroundColor: "#2563EB" },
    stepNumber: { fontSize: 12, fontWeight: "800", color: "#64748B" },
    stepNumberActive: { color: "#fff" },
    stepLabel: { fontSize: 10.5, fontWeight: "600", color: "#94A3B8" },
    stepLabelActive: { color: "#2563EB", fontWeight: "800" },
    scroll: { padding: 18 },
    labelContainer: { flexDirection: "row", marginBottom: 6, marginTop: 12 },
    label: { fontSize: 12.5, fontWeight: "700", color: "#475569" },
    required: { color: "#EF4444", marginLeft: 2 },
    input: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 12, padding: 12, fontSize: 15, color: "#0F172A" },
    row: { flexDirection: "row" },
    sectionTitleRow: { flexDirection: "row", alignItems: "center", marginBottom: 14, marginTop: 8 },
    sectionIcon: { fontSize: 18, marginRight: 8 },
    sectionTitle: { fontSize: 14, fontWeight: "800", color: "#0B1E3D", textTransform: "uppercase", letterSpacing: 0.4 },
    toggleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginVertical: 12, padding: 12, backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0" },
    toggleLabel: { fontSize: 14, fontWeight: "600", color: "#475569" },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0" },
    chipActive: { backgroundColor: "#0B1E3D", borderColor: "#0B1E3D" },
    chipText: { fontSize: 12, fontWeight: "700", color: "#64748B" },
    chipTextActive: { color: "#FFFFFF" },
    footer: { flexDirection: "row", padding: 16, borderTopWidth: 1, gap: 12 },
    navBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#F1F5F9" },
    navBtnPrimary: { backgroundColor: "#0B1E3D" },
    navBtnText: { fontSize: 15, fontWeight: "700", color: "#475569" },
    navBtnTextPrimary: { fontSize: 15, fontWeight: "700", color: "#fff" },
    intentRow: { flexDirection: "row", backgroundColor: "#E2E8F0", borderRadius: 12, padding: 4, marginBottom: 18 },
    intentBtn: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 9 },
    intentBtnActive: { backgroundColor: "#0B1E3D" },
    intentText: { fontSize: 14, fontWeight: "600", color: "#475569" },
    intentTextActive: { color: "#FFFFFF", fontWeight: "700" },
    pickerContainer: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 12, height: 48, justifyContent: 'center' },
    nativeSelect: { paddingHorizontal: 12, fontSize: 15, color: "#0F172A" },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: 'flex-end' },
    modalContent: { backgroundColor: "#fff", borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '80%', padding: 20 },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    modalTitle: { fontSize: 18, fontWeight: '700', color: '#1E293B' },
    modalSearchInput: { backgroundColor: '#F1F5F9', borderRadius: 12, padding: 12, marginBottom: 16, fontSize: 16 },
    modalListItem: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
    modalListItemText: { fontSize: 16, color: '#1E293B' },
    partyBox: { backgroundColor: "#F8FAFC", borderRadius: 12, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: "#E2E8F0" },
    partyBoxTitle: { fontSize: 14, fontWeight: "700", color: "#1E3A8A", marginBottom: 12 },
    partyItem: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
    partyAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center' },
    partyLabel: { fontSize: 10, fontWeight: "800", color: "#94A3B8", textTransform: 'uppercase', marginBottom: 2 },
    partyText: { fontSize: 15, color: "#1E293B", fontWeight: "700" },
    partySubText: { fontSize: 12, color: "#64748B", marginTop: 2 },
    wordsText: { fontSize: 12, color: "#6366F1", fontStyle: "italic", marginTop: 4 },
    sliderBox: { marginVertical: 12 },
    sliderLabel: { fontSize: 13, fontWeight: "600", color: "#64748B" },
    sliderValue: { fontSize: 16, fontWeight: "800", color: "#1E3A8A" },
    sliderHint: { fontSize: 11, color: "#94A3B8", marginTop: 4 },
    gridContainer: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
    gridBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: "#F1F5F9", borderWidth: 1, borderColor: "#E2E8F0" },
    gridBtnText: { fontSize: 12, fontWeight: "600", color: "#64748B" },
});
