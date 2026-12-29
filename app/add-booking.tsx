import React, { useState, useEffect, useMemo, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, Switch, StatusBar
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// [SENIOR] High-stability imports using relative paths
import api from "../services/api";
import { getBookingById, addBooking, updateBooking } from "../services/bookings.service";
import { createRentalTenancyBooking, getMandates, getRentalTenantLeads } from "../services/rentalField.service";
import { contactFullName } from "../services/contacts.service";
import { extractList, safeApiCallSingle } from "../services/api.helpers";
import { numberToIndianWords } from "../utils/format.utils";
import { useProjects } from "../context/ProjectContext";
import { useUsers } from "../context/UserContext";
import { useTheme } from "../context/ThemeContext";
import FormHeroHeader from "../components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormSelectTrigger, FormSelectorModal, FormStepBar, FormStickyFooter, useFormTheme } from "../components/form/FormPrimitives";

const FORM_STEPS = ["Client", "Deal", "Financials", "Brokerage", "Team", "Confirm"];

function extractSafeString(v: any): string {
    if (!v) return "";
    if (typeof v === "object") return String(v.lookup_value || v.name || v.label || v.value || "");
    return String(v);
}

function getDealBlock(d: any): string {
    return extractSafeString(d?.block || d?.inventoryId?.block).trim();
}

function getDealUnitNo(d: any): string {
    return extractSafeString(d?.unitNo || d?.unitNumber || d?.inventoryId?.unitNo || d?.inventoryId?.unitNumber).trim();
}

function isDealClosedOut(d: any): boolean {
    const rawStage = typeof d?.stage === "object" ? d?.stage?.lookup_value : d?.stage;
    const rawStatus = typeof d?.status === "object" ? d?.status?.lookup_value : d?.status;
    const norm = String(rawStage || rawStatus || "").trim().toLowerCase();
    return norm === "closed lost" || norm === "closed (lost)" || norm === "lost" || norm === "cancelled" || norm === "sold out";
}

function formatOwnerAddress(owner: any): string {
    if (!owner) return "N/A";
    const addr = owner.personalAddress;
    if (addr && typeof addr === "object") {
        const str = [
            extractSafeString(addr.hNo),
            extractSafeString(addr.street),
            extractSafeString(addr.locality),
            extractSafeString(addr.city),
        ].filter(Boolean).join(", ");
        if (str) return str;
    } else if (typeof addr === "string" && addr.trim()) {
        return addr.trim();
    }
    const fallback = extractSafeString(owner.address?.locality) || extractSafeString(owner.address?.city);
    return fallback || "N/A";
}

export default function AddBookingScreen() {
    const router = useRouter();
    const params = useLocalSearchParams();
    useTheme();
    const ft = useFormTheme();

    const id = params.id as string;
    const leadId = params.leadId as string;
    const dealId = params.dealId as string;

    const { projects } = useProjects();
    const { users } = useUsers();

    const [step, setStep] = useState(0);
    const [loading, setLoading] = useState(Boolean(id || dealId));
    const [isSaving, setIsSaving] = useState(false);
    const [clientSearch, setClientSearch] = useState("");
    const [partnerSearch, setPartnerSearch] = useState("");
    const [loadingDeals, setLoadingDeals] = useState(false);
    const [projectSelectorOpen, setProjectSelectorOpen] = useState(false);
    const [blockSelectorOpen, setBlockSelectorOpen] = useState(false);
    const [dealSelectorOpen, setDealSelectorOpen] = useState(false);
    const appNoManuallyEditedRef = useRef(false);
    const rentalFetchedRef = useRef(false);

    const [formData, setFormData] = useState<any>({
        type: "Sale",
        applicationNo: "",
        bookingDate: new Date().toISOString().split('T')[0],
        status: "Pending",
        lead: leadId || "",
        deal: dealId || "",
        project: "",
        block: "",
        property: "",
        unitNumber: "",
        seller: "",
        size: "",
        sizeLabel: "",
        totalDealAmount: "",
        tokenAmount: "",
        agreementAmount: "",
        agreementDate: "",
        isPartPaymentEnabled: false,
        partPayments: [{ amount: "", date: "" }],
        partPaymentAmount: "",
        partPaymentDate: "",
        finalPaymentDate: "",
        salesAgent: "",
        executiveIncentivePercent: "",
        executiveIncentiveAmount: "",
        isChannelPartnerEnabled: false,
        channelPartner: "",
        partnerSide: "Buyer Side",
        sellerBrokeragePercent: "",
        buyerBrokeragePercent: "",
        remarks: "",
        // Rental Lease fields
        tenantLeadId: leadId || "",
        visitBatchId: "",
        leaseStartDate: new Date().toISOString().split('T')[0],
        leaseDurationMonths: "11",
        billingFrequency: "Monthly",
        lockInPeriodMonths: "6",
        noticePeriodDays: "30",
        rentDueDay: "5",
        gracePeriodDays: "5",
        lateFeePerDay: "0",
        escalationPercent: "5",
        monthlyRent: "",
        maintenanceCharges: "0",
        securityDepositAmount: "",
        advanceRentAmount: "",
        ownerBrokerageAmount: "",
        tenantBrokerageAmount: "",
        reservationHoldHours: "48",
        referralIncentiveAmount: "0",
    });

    const [projectDeals, setProjectDeals] = useState<any[]>([]);
    const [contacts, setContacts] = useState<any[]>([]);
    const [tenantLeads, setTenantLeads] = useState<any[]>([]);
    const [liveMandates, setLiveMandates] = useState<any[]>([]);
    const [approvedVisits, setApprovedVisits] = useState<any[]>([]);

    const extractId = (v: any): string => {
        if (!v) return "";
        if (typeof v === "object") return String(v._id || v.id || "");
        return String(v);
    };

    const generatedAppNo = useMemo(() => {
        const projectObj = projects.find((p) => p._id === formData.project);
        const projPart = projectObj?.name ? projectObj.name.substring(0, 3).toUpperCase() : "PRJ";
        const unitPart = formData.unitNumber || "000";
        const datePart = formData.bookingDate ? formData.bookingDate.split("-").slice(1).reverse().join("") : "0000";
        return `${unitPart}/${projPart}/${datePart}`.replace(/\s+/g, "");
    }, [formData.project, formData.unitNumber, formData.bookingDate, projects]);

    useEffect(() => {
        if (id || appNoManuallyEditedRef.current) return;
        setFormData((prev: any) => (prev.applicationNo === generatedAppNo ? prev : { ...prev, applicationNo: generatedAppNo }));
    }, [generatedAppNo, id]);

    useEffect(() => {
        const init = async () => {
            try {
                const [cRes, bRes, lRes, dSingleRes] = await Promise.all([
                    api.get('/contacts?limit=40').catch(() => ({ data: [] })),
                    id ? getBookingById(id).catch(() => null) : Promise.resolve(null),
                    leadId && !id ? api.get(`/leads/${leadId}`).catch(() => null) : Promise.resolve(null),
                    dealId && !id ? api.get(`/deals/${dealId}`).catch(() => null) : Promise.resolve(null),
                ]);

                const contactsList = extractList(cRes);
                setContacts(contactsList);

                if (bRes) {
                    const b = bRes.data || bRes;
                    const resolvedPropId = extractId(b.property);
                    const resolvedProjectId = extractId(b.property?.projectId) || extractId(b.dealId?.projectId) || extractId(b.project);
                    const resolvedBlock = extractSafeString(b.block || b.property?.block || b.dealId?.block).trim();
                    const rawPartPayments = Array.isArray(b.partPayments) && b.partPayments.length > 0
                        ? b.partPayments.map((pp: any) => ({
                            amount: pp?.amount != null ? String(pp.amount) : "",
                            date: pp?.date ? String(pp.date).slice(0, 10) : "",
                        }))
                        : (b.partPaymentAmount != null
                            ? [{ amount: String(b.partPaymentAmount), date: b.partPaymentDate ? String(b.partPaymentDate).slice(0, 10) : "" }]
                            : [{ amount: "", date: "" }]);
                    const hasPartPayments = Boolean(
                        (Array.isArray(b.partPayments) && b.partPayments.length > 0) ||
                        Number(b.partPaymentAmount || 0) > 0
                    );
                    if (b.applicationNo) appNoManuallyEditedRef.current = true;
                    setFormData((prev: any) => ({
                        ...prev,
                        type: b.type || "Sale",
                        applicationNo: b.applicationNo || "",
                        bookingDate: b.bookingDate ? String(b.bookingDate).slice(0, 10) : prev.bookingDate,
                        status: b.status || "Pending",
                        lead: extractId(b.lead),
                        deal: extractId(b.dealId || b.deal),
                        project: resolvedProjectId,
                        block: resolvedBlock,
                        property: resolvedPropId,
                        unitNumber: b.unitNumber || b.property?.unitNo || b.property?.unitNumber || "",
                        seller: extractId(b.seller),
                        totalDealAmount: b.totalDealAmount != null ? String(b.totalDealAmount) : "",
                        tokenAmount: b.tokenAmount != null ? String(b.tokenAmount) : "",
                        agreementAmount: b.agreementAmount != null ? String(b.agreementAmount) : "",
                        agreementDate: b.agreementDate ? String(b.agreementDate).slice(0, 10) : "",
                        isPartPaymentEnabled: hasPartPayments,
                        partPayments: rawPartPayments,
                        partPaymentAmount: b.partPaymentAmount != null ? String(b.partPaymentAmount) : "",
                        partPaymentDate: b.partPaymentDate ? String(b.partPaymentDate).slice(0, 10) : "",
                        finalPaymentDate: b.finalPaymentDate ? String(b.finalPaymentDate).slice(0, 10) : "",
                        salesAgent: extractId(b.salesAgent),
                        executiveIncentivePercent: b.executiveIncentivePercent != null ? String(b.executiveIncentivePercent) : "",
                        executiveIncentiveAmount: b.executiveIncentiveAmount != null ? String(b.executiveIncentiveAmount) : "",
                        isChannelPartnerEnabled: Boolean(b.channelPartner),
                        channelPartner: extractId(b.channelPartner),
                        partnerSide: b.buyerSide === "External" ? "Seller Side" : (b.partnerSide || "Buyer Side"),
                        sellerBrokeragePercent: b.sellerBrokeragePercent != null ? String(b.sellerBrokeragePercent) : "",
                        buyerBrokeragePercent: b.buyerBrokeragePercent != null ? String(b.buyerBrokeragePercent) : "",
                        remarks: b.remarks || "",
                    }));
                } else if (dSingleRes) {
                    const d = dSingleRes.data?.data || dSingleRes.data || dSingleRes;
                    if (d?._id) {
                        const rawIntent = typeof d.intent === 'object' ? (d.intent?.lookup_value || d.intent?.name || '') : String(d.intent || '');
                        const mappedType = /lease/i.test(rawIntent) ? "Lease" : (/rent/i.test(rawIntent) ? "Rent" : "Sale");
                        const rentAmt = Number(d.financialDetails?.monthlyRent || d.price || 0);
                        const termMo = Number(d.financialDetails?.leaseTermMonths || 11);
                        setFormData((prev: any) => ({
                            ...prev,
                            type: mappedType,
                            deal: d._id,
                            project: extractId(d.projectId),
                            block: getDealBlock(d),
                            property: extractId(d.inventoryId),
                            unitNumber: getDealUnitNo(d),
                            seller: extractId(d.owner || d.partyStructure?.owner),
                            lead: extractId(d.associatedContact) || extractId(d.partyStructure?.buyer) || prev.lead,
                            tenantLeadId: extractId(d.leadId) || prev.tenantLeadId,
                            totalDealAmount: mappedType === "Sale"
                                ? (d.price || d.amount ? String(d.price || d.amount) : "")
                                : (rentAmt * termMo ? String(rentAmt * termMo) : ""),
                            monthlyRent: rentAmt ? String(rentAmt) : prev.monthlyRent,
                            securityDepositAmount: d.financialDetails?.securityDeposit != null
                                ? String(d.financialDetails.securityDeposit)
                                : (rentAmt ? String(rentAmt * 2) : prev.securityDepositAmount),
                            advanceRentAmount: rentAmt ? String(rentAmt) : prev.advanceRentAmount,
                            leaseDurationMonths: String(termMo),
                            lockInPeriodMonths: String(d.financialDetails?.lockInMonths ?? 6),
                            escalationPercent: String(d.financialDetails?.escalationPercent ?? 5),
                            maintenanceCharges: String(d.rentalConfig?.maintenanceCharges ?? 0),
                            ownerBrokerageAmount: d.rentalConfig?.ownerBrokerageAmount != null ? String(d.rentalConfig.ownerBrokerageAmount) : prev.ownerBrokerageAmount,
                            tenantBrokerageAmount: d.rentalConfig?.tenantBrokerageAmount != null ? String(d.rentalConfig.tenantBrokerageAmount) : prev.tenantBrokerageAmount,
                            salesAgent: extractId(d.assignedTo) || prev.salesAgent,
                        }));
                    }
                } else if (lRes) {
                    const lDoc = lRes.data?.data || lRes.data;
                    const linkedContactId = extractId(lDoc?.contactId || lDoc?.associatedContact);
                    const isRentalReq = /rent|lease/i.test(String(lDoc?.requirement?.lookup_value || lDoc?.requirement || ''));
                    setFormData((prev: any) => ({
                        ...prev,
                        ...(isRentalReq ? { type: /lease/i.test(String(lDoc?.requirement?.lookup_value || lDoc?.requirement || '')) ? 'Lease' : 'Rent' } : {}),
                        ...(linkedContactId ? { lead: linkedContactId } : {}),
                        tenantLeadId: leadId,
                    }));
                }
            } catch (e) {
                console.warn("Init load failed", e);
            } finally {
                setLoading(false);
            }
        };
        init();
    }, [id, dealId, leadId]);

    const isRentalMode = formData.type === "Rent" || formData.type === "Lease";

    // Lazily fetch heavy rental lists only when Rent/Lease mode is selected
    useEffect(() => {
        if (!isRentalMode || rentalFetchedRef.current) return;
        rentalFetchedRef.current = true;
        Promise.all([
            getRentalTenantLeads({ limit: 80 }).catch(() => []),
            getMandates({ status: 'Active', limit: 50 }).catch(() => []),
            api.get('/rental/visit-batches?limit=50').catch(() => ({ data: { data: [] } })),
        ]).then(([tlRes, mRes, vbRes]) => {
            const batches = extractList(vbRes);
            setTenantLeads(Array.isArray(tlRes) ? tlRes : []);
            setLiveMandates(Array.isArray(mRes) ? mRes : []);
            setApprovedVisits(
                batches.filter((b: any) => b?.application?.applicationStatus === "Owner Approved")
            );
        }).catch(() => {});
    }, [isRentalMode]);

    // Debounced remote contact search so initial mount stays lightweight (40 records)
    useEffect(() => {
        const q = (clientSearch || partnerSearch).trim();
        if (q.length < 2) return;
        const timer = setTimeout(async () => {
            try {
                const res = await api.get('/contacts', { params: { search: q, limit: 30 } });
                const hits = extractList(res);
                if (hits.length > 0) {
                    setContacts((prev) => {
                        const seen = new Set(prev.map((c: any) => String(c?._id)));
                        const merged = [...prev];
                        hits.forEach((h: any) => {
                            if (h?._id && !seen.has(String(h._id))) {
                                seen.add(String(h._id));
                                merged.push(h);
                            }
                        });
                        return merged;
                    });
                }
            } catch {}
        }, 250);
        return () => clearTimeout(timer);
    }, [clientSearch, partnerSearch]);

    const projectsRef = useRef(projects);
    projectsRef.current = projects;

    useEffect(() => {
        if (!formData.project) {
            setProjectDeals((prev) => (prev.length === 0 ? prev : []));
            return;
        }
        let cancelled = false;
        const fetchProjectDeals = async () => {
            setLoadingDeals(true);
            try {
                const p = projectsRef.current.find(x => x._id === formData.project);
                const params: Record<string, any> = p?.name
                    ? { project: p.name, limit: 500, sortBy: "unitNo", sortOrder: "asc" }
                    : { projectId: formData.project, limit: 500, sortBy: "unitNo", sortOrder: "asc" };
                const res = await api.get('/deals', { params });
                if (!cancelled) setProjectDeals(extractList(res));
            } catch {
                if (!cancelled) setProjectDeals([]);
            } finally {
                if (!cancelled) setLoadingDeals(false);
            }
        };
        fetchProjectDeals();
        return () => { cancelled = true; };
    }, [formData.project, projects.length]);

    const selectedProject = useMemo(
        () => projects.find((p) => p._id === formData.project) || null,
        [projects, formData.project]
    );

    const activeProjectDeals = useMemo(
        () => projectDeals.filter((d) => !isDealClosedOut(d) || d._id === formData.deal),
        [projectDeals, formData.deal]
    );

    const availableBlocks = useMemo(() => {
        if (!formData.project) return [];
        const map = new Map<string, string>();
        (selectedProject?.blocks || []).forEach((b: any) => {
            const name = extractSafeString(b).trim();
            if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), name);
        });
        let hasUnassignedBlockDeal = false;
        activeProjectDeals.forEach((d: any) => {
            const b = getDealBlock(d);
            if (!b) hasUnassignedBlockDeal = true;
            else if (!map.has(b.toLowerCase())) map.set(b.toLowerCase(), b);
        });
        const sorted = Array.from(map.values()).sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
        );
        if (hasUnassignedBlockDeal && !map.has("general")) {
            sorted.push("General");
        }
        return sorted;
    }, [formData.project, selectedProject, activeProjectDeals]);

    const dealsForSelectedBlock = useMemo(() => {
        if (!formData.project || !formData.block) return [];
        const target = formData.block.trim().toLowerCase();
        return activeProjectDeals.filter((d: any) => {
            const b = getDealBlock(d);
            if (target === "general") return !b || b.toLowerCase() === "general";
            return b.toLowerCase() === target;
        });
    }, [formData.project, formData.block, activeProjectDeals]);

    const selectedDeal = useMemo(
        () => activeProjectDeals.find((d) => d._id === formData.deal) || null,
        [activeProjectDeals, formData.deal]
    );

    useEffect(() => {
        if (formData.deal && !formData.block && selectedDeal) {
            const resolvedBlock = getDealBlock(selectedDeal) || "General";
            setFormData((prev: any) => (prev.block ? prev : { ...prev, block: resolvedBlock }));
        }
    }, [formData.deal, formData.block, selectedDeal]);

    const handleSelectDeal = (d: any) => {
        const uNo = getDealUnitNo(d);
        const dBlock = getDealBlock(d);
        const inv = typeof d.inventoryId === "object" && d.inventoryId ? d.inventoryId : null;
        const ownerObj = d.owner || d.partyStructure?.owner || inv?.owners?.[0] || null;
        const ownerId = extractId(ownerObj);
        const unitSize = d.size?.value ?? d.size ?? inv?.size?.value ?? inv?.size ?? "";
        const unitSizeLabel = extractId(d.sizeLabel || inv?.sizeLabel) || extractSafeString(d.sizeLabel || inv?.sizeLabel);
        const rawIntent = extractSafeString(d.intent);
        const mappedType = /lease/i.test(rawIntent) ? "Lease" : (/rent/i.test(rawIntent) ? "Rent" : null);
        const dealAmt = d.price || d.amount ? String(d.price || d.amount) : "";
        const rentAmt = Number(d.financialDetails?.monthlyRent || d.price || 0);
        const termMo = Number(d.financialDetails?.leaseTermMonths || 11);

        setFormData((prev: any) => ({
            ...prev,
            deal: d._id,
            property: extractId(d.inventoryId),
            unitNumber: uNo || prev.unitNumber,
            block: dBlock || prev.block,
            seller: ownerId || prev.seller,
            size: unitSize ? String(unitSize) : prev.size,
            sizeLabel: unitSizeLabel || prev.sizeLabel,
            lead: prev.lead || extractId(d.associatedContact) || extractId(d.partyStructure?.buyer) || "",
            tenantLeadId: prev.tenantLeadId || extractId(d.leadId) || "",
            salesAgent: prev.salesAgent || extractId(d.assignedTo) || "",
            totalDealAmount: prev.totalDealAmount || (mappedType
                ? (rentAmt * termMo ? String(rentAmt * termMo) : "")
                : dealAmt),
            monthlyRent: prev.monthlyRent || (rentAmt ? String(rentAmt) : ""),
            securityDepositAmount: prev.securityDepositAmount || (d.financialDetails?.securityDeposit != null
                ? String(d.financialDetails.securityDeposit)
                : (mappedType && rentAmt ? String(rentAmt * 2) : "")),
        }));
    };

    const filteredContacts = useMemo(() => {
        const q = clientSearch.trim().toLowerCase();
        if (!q) return contacts.slice(0, 25);
        return contacts.filter((c) => {
            const name = contactFullName(c).toLowerCase();
            const phone = String(c.mobile || c.phones?.[0]?.number || "").toLowerCase();
            return name.includes(q) || phone.includes(q);
        }).slice(0, 25);
    }, [contacts, clientSearch]);

    const filteredPartners = useMemo(() => {
        const agentContacts = contacts.filter((c) => {
            const sub = typeof c.professionSubCategory === "object"
                ? c.professionSubCategory?.lookup_value
                : c.professionSubCategory;
            return sub === "Real Estate Agent";
        });
        const pool = agentContacts.length > 0 ? agentContacts : contacts;
        const q = partnerSearch.trim().toLowerCase();
        if (!q) return pool.slice(0, 20);
        return contacts.filter((c) => contactFullName(c).toLowerCase().includes(q)).slice(0, 20);
    }, [contacts, partnerSearch]);

    const filteredTenantLeads = useMemo(() => {
        const q = clientSearch.trim().toLowerCase();
        if (!q) return tenantLeads.slice(0, 25);
        return tenantLeads.filter((l) => {
            const name = `${l.firstName || ""} ${l.lastName || ""} ${l.name || ""}`.trim().toLowerCase();
            const phone = String(l.mobile || l.phone || "").toLowerCase();
            return name.includes(q) || phone.includes(q);
        }).slice(0, 25);
    }, [tenantLeads, clientSearch]);

    const balanceAmount = useMemo(() => {
        const total = parseFloat(formData.totalDealAmount || "0") || 0;
        const agreement = parseFloat(formData.agreementAmount || "0") || 0;
        const partsSum = formData.isPartPaymentEnabled
            ? (formData.partPayments || []).reduce((acc: number, curr: any) => acc + (parseFloat(curr?.amount || "0") || 0), 0)
            : 0;
        return total - agreement - partsSum;
    }, [formData.totalDealAmount, formData.agreementAmount, formData.partPayments, formData.isPartPaymentEnabled]);

    const comms = useMemo(() => {
        const contractVal = isRentalMode
            ? (parseFloat(formData.totalDealAmount) || (Number(formData.monthlyRent || 0) * Number(formData.leaseDurationMonths || 11)))
            : (parseFloat(formData.totalDealAmount) || 0);
        const sP = parseFloat(formData.sellerBrokeragePercent) || 0;
        const bP = parseFloat(formData.buyerBrokeragePercent) || 0;
        const eP = parseFloat(formData.executiveIncentivePercent) || 0;

        let sAmt: number;
        let bAmt: number;
        if (isRentalMode) {
            sAmt = sP > 0 ? Math.round((contractVal * sP) / 100) : Math.round(parseFloat(formData.ownerBrokerageAmount) || 0);
            bAmt = bP > 0 ? Math.round((contractVal * bP) / 100) : Math.round(parseFloat(formData.tenantBrokerageAmount) || 0);
        } else {
            sAmt = Math.round((contractVal * sP) / 100);
            bAmt = Math.round((contractVal * bP) / 100);
        }

        let netCommission = sAmt + bAmt;
        if (formData.isChannelPartnerEnabled) {
            if (formData.partnerSide === "Buyer Side") netCommission = sAmt;
            else if (formData.partnerSide === "Seller Side") netCommission = bAmt;
        }

        const execAmt = isRentalMode && eP <= 0
            ? Math.round(parseFloat(formData.executiveIncentiveAmount) || 0)
            : Math.round((netCommission * eP) / 100);

        return { sAmt, bAmt, total: netCommission, execAmt, contractVal };
    }, [
        isRentalMode,
        formData.ownerBrokerageAmount,
        formData.tenantBrokerageAmount,
        formData.totalDealAmount,
        formData.monthlyRent,
        formData.leaseDurationMonths,
        formData.sellerBrokeragePercent,
        formData.buyerBrokeragePercent,
        formData.executiveIncentivePercent,
        formData.executiveIncentiveAmount,
        formData.isChannelPartnerEnabled,
        formData.partnerSide,
    ]);

    const addPartPaymentRow = () => {
        setFormData((prev: any) => ({
            ...prev,
            partPayments: [...(prev.partPayments || []), { amount: "", date: "" }],
        }));
    };

    const removePartPaymentRow = (idx: number) => {
        setFormData((prev: any) => {
            const next = (prev.partPayments || []).filter((_: any, i: number) => i !== idx);
            return { ...prev, partPayments: next.length ? next : [{ amount: "", date: "" }] };
        });
    };

    const updatePartPaymentRow = (idx: number, field: "amount" | "date", value: string) => {
        setFormData((prev: any) => {
            const next = [...(prev.partPayments || [])];
            next[idx] = { ...(next[idx] || { amount: "", date: "" }), [field]: value };
            return { ...prev, partPayments: next };
        });
    };

    const handleSave = async () => {
        const cleanId = (v: any) => (v && /^[a-f0-9]{24}$/i.test(String(v)) ? String(v) : undefined);

        if (isRentalMode && !id) {
            if (!cleanId(formData.tenantLeadId)) {
                Alert.alert("Required", "Please select a Tenant Lead for Rental/Lease reservation.");
                return;
            }
            if (!cleanId(formData.property) && !cleanId(formData.deal)) {
                Alert.alert("Required", "Please select a Deal / Property Unit.");
                return;
            }
            if (!(Number(formData.monthlyRent) > 0)) {
                Alert.alert("Required", "Please enter a valid Monthly Rent.");
                return;
            }
            setIsSaving(true);
            try {
                await createRentalTenancyBooking({
                    ...(cleanId(formData.property) ? { propertyId: cleanId(formData.property) } : {}),
                    ...(cleanId(formData.deal) ? { dealId: cleanId(formData.deal) } : {}),
                    tenantLeadId: cleanId(formData.tenantLeadId),
                    ...(cleanId(formData.visitBatchId) ? { visitBatchId: cleanId(formData.visitBatchId) } : {}),
                    ...(cleanId(formData.salesAgent) ? { rmId: cleanId(formData.salesAgent) } : {}),
                    leaseStartDate: formData.leaseStartDate || new Date().toISOString().split('T')[0],
                    leaseDurationMonths: Number(formData.leaseDurationMonths || 11),
                    billingFrequency: formData.billingFrequency || "Monthly",
                    lockInPeriodMonths: Number(formData.lockInPeriodMonths || 0),
                    noticePeriodDays: Number(formData.noticePeriodDays || 30),
                    rentDueDay: Number(formData.rentDueDay || 5),
                    gracePeriodDays: Number(formData.gracePeriodDays || 5),
                    lateFeePerDay: Number(formData.lateFeePerDay || 0),
                    escalationPercent: Number(formData.escalationPercent ?? 5),
                    monthlyRent: Number(formData.monthlyRent),
                    maintenanceCharges: Number(formData.maintenanceCharges || 0),
                    securityDepositAmount: Number(formData.securityDepositAmount || 0),
                    advanceRentAmount: Number(formData.advanceRentAmount || 0),
                    tokenAmount: Number(formData.tokenAmount || 0),
                    reservationHoldHours: Number(formData.reservationHoldHours || 48),
                    ownerBrokerageAmount: comms.sAmt,
                    tenantBrokerageAmount: comms.bAmt,
                    executiveIncentiveAmount: comms.execAmt,
                    referralIncentiveAmount: Number(formData.referralIncentiveAmount || 0),
                });
                Alert.alert("Success", "Rental Tenancy reserved cleanly.", [
                    { text: "OK", onPress: () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/bookings")) }
                ]);
            } catch (e: any) {
                Alert.alert("Rental Booking Failed", e?.response?.data?.error || e?.response?.data?.message || e?.message || "Failed to create rental tenancy.");
            } finally {
                setIsSaving(false);
            }
            return;
        }

        if (!formData.lead || !formData.project || (!formData.deal && !formData.property)) {
            Alert.alert("Error", "Client (Contact), Project, Block, and Deal (Unit) are required.");
            return;
        }
        setIsSaving(true);
        try {
            const toNum = (v: any) => {
                if (v === "" || v === null || v === undefined) return undefined;
                const n = Number(v);
                return Number.isFinite(n) ? n : undefined;
            };

            const validPartPayments = formData.isPartPaymentEnabled
                ? (formData.partPayments || [])
                    .map((pp: any) => ({
                        amount: toNum(pp?.amount) ?? "",
                        date: pp?.date || "",
                    }))
                    .filter((pp: any) => pp.amount !== "" || pp.date !== "")
                : [];
            const totalPartAmount = validPartPayments.reduce((s: number, pp: any) => s + (Number(pp.amount) || 0), 0);

            const payload: Record<string, any> = {
                type: isRentalMode ? formData.type : "Sale",
                status: formData.status || "Pending",
                lead: cleanId(formData.lead) || formData.lead,
                ...(cleanId(formData.deal) ? { dealId: cleanId(formData.deal) } : {}),
                ...(cleanId(formData.project) ? { project: cleanId(formData.project) } : {}),
                ...(cleanId(formData.property) ? { property: cleanId(formData.property) } : {}),
                ...(formData.unitNumber ? { unitNumber: formData.unitNumber } : {}),
                ...(cleanId(formData.seller) ? { seller: cleanId(formData.seller) } : {}),
                ...(formData.size ? { size: formData.size } : {}),
                ...(formData.sizeLabel ? { sizeLabel: formData.sizeLabel } : {}),
                ...(formData.applicationNo?.trim() ? { applicationNo: formData.applicationNo.trim() } : {}),
                ...(formData.bookingDate ? { bookingDate: formData.bookingDate } : {}),
                ...(toNum(formData.totalDealAmount) !== undefined ? { totalDealAmount: toNum(formData.totalDealAmount) } : {}),
                ...(toNum(formData.tokenAmount) !== undefined ? { tokenAmount: toNum(formData.tokenAmount) } : {}),
                ...(toNum(formData.agreementAmount) !== undefined ? { agreementAmount: toNum(formData.agreementAmount) } : {}),
                ...(formData.agreementDate ? { agreementDate: formData.agreementDate } : {}),
                isPartPaymentEnabled: Boolean(formData.isPartPaymentEnabled),
                ...(validPartPayments.length > 0 ? {
                    partPayments: validPartPayments,
                    partPaymentAmount: totalPartAmount,
                    partPaymentDate: validPartPayments[0]?.date || undefined,
                } : {}),
                ...(formData.finalPaymentDate ? { finalPaymentDate: formData.finalPaymentDate } : {}),
                ...(cleanId(formData.salesAgent) ? { salesAgent: cleanId(formData.salesAgent) } : {}),
                ...(toNum(formData.executiveIncentivePercent) !== undefined ? { executiveIncentivePercent: toNum(formData.executiveIncentivePercent), executiveIncentiveAmount: comms.execAmt } : {}),
                ...(formData.isChannelPartnerEnabled && cleanId(formData.channelPartner) ? {
                    channelPartner: cleanId(formData.channelPartner),
                    partnerSide: formData.partnerSide,
                    buyerSide: formData.partnerSide === "Seller Side" ? "External" : "Internal",
                } : {}),
                ...(toNum(formData.sellerBrokeragePercent) !== undefined ? { sellerBrokeragePercent: toNum(formData.sellerBrokeragePercent), sellerBrokerageAmount: comms.sAmt } : {}),
                ...(toNum(formData.buyerBrokeragePercent) !== undefined ? { buyerBrokeragePercent: toNum(formData.buyerBrokeragePercent), buyerBrokerageAmount: comms.bAmt } : {}),
                totalCommissionAmount: comms.total,
                ...(formData.remarks?.trim() ? { remarks: formData.remarks.trim() } : {}),
            };

            const res = id
                ? await safeApiCallSingle(() => updateBooking(id, payload))
                : await safeApiCallSingle(() => addBooking(payload));
            if (!res.error) {
                Alert.alert("Success", "Booking synchronized.", [
                    { text: "OK", onPress: () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/bookings")) }
                ]);
            } else {
                Alert.alert("Error", res.error || "Synchronization failed.");
            }
        } catch (e: any) {
            Alert.alert("Error", e?.response?.data?.message || e?.message || "Synchronization failed.");
        } finally {
            setIsSaving(false);
        }
    };

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlue} />
                <Text style={[styles.loadingTxt, { color: ft.mutedText }]}>SYNCING ENTERPRISE CORE...</Text>
            </View>
        );
    }

    const dealValueWords = numberToIndianWords(formData.totalDealAmount);
    const commWords = numberToIndianWords(comms.total);

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />

            <FormHeroHeader
                title={id ? "Edit Booking" : "New Booking"}
                subtitle={`Step ${step + 1} of ${FORM_STEPS.length}: ${FORM_STEPS[step]}`}
                badgeLabel={formData.deal ? "DEAL LINKED" : "BOOKING"}
                onBack={() => router.back()}
                rightActionLabel="SAVE"
                onRightAction={handleSave}
                rightActionDisabled={isSaving}
                rightActionLoading={isSaving}
            />

            <FormStepBar steps={FORM_STEPS} currentStep={step} onStepPress={(i) => setStep(i)} />

            <ScrollView contentContainerStyle={styles.scroll}>
                {step === 0 && (
                    <FormCard>
                        <FormSectionHeader title={isRentalMode ? "Tenant Lead & Mandate Context" : "Client & Deal Context"} icon="person-outline" color="#2563EB" />
                        <Text style={[styles.label, { color: ft.mutedText }]}>BOOKING TYPE</Text>
                        <View style={[styles.tabRow, { marginBottom: 18 }]}>
                            {["Sale", "Rent", "Lease"].map(t => {
                                const selected = formData.type === t;
                                return (
                                    <TouchableOpacity
                                        key={t}
                                        style={[
                                            styles.tab,
                                            {
                                                backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg,
                                                borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                            },
                                        ]}
                                        onPress={() => setFormData({ ...formData, type: t })}
                                    >
                                        <Text style={[styles.tabTxt, { color: selected ? "#fff" : ft.secondaryText }]}>{t}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {isRentalMode && !id && approvedVisits.length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                                <Text style={[styles.label, { color: ft.mutedText }]}>QUICK-PICK OWNER-APPROVED VISIT BATCH (OPTIONAL)</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                                    {approvedVisits.slice(0, 15).map((vb: any) => {
                                        const selected = formData.visitBatchId === vb._id;
                                        const propObj = vb.propertyId || {};
                                        const rentVal = Number(vb.negotiation?.proposedRent || vb.mandateId?.expectedMonthlyRent || 0);
                                        const depVal = Number(vb.negotiation?.proposedDeposit || rentVal * 2 || 0);
                                        const termVal = Number(vb.negotiation?.leaseTermMonths || 11);
                                        return (
                                            <TouchableOpacity
                                                key={vb._id}
                                                style={[
                                                    styles.chip,
                                                    { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                                ]}
                                                onPress={() => setFormData((prev: any) => ({
                                                    ...prev,
                                                    visitBatchId: vb._id,
                                                    project: extractId(propObj?.projectId) || extractId(vb.dealId?.projectId) || prev.project,
                                                    property: extractId(propObj) || prev.property,
                                                    unitNumber: propObj?.unitNumber || propObj?.unitNo || prev.unitNumber,
                                                    deal: extractId(vb.dealId) || prev.deal,
                                                    tenantLeadId: extractId(vb.tenantLeadId) || prev.tenantLeadId,
                                                    lead: extractId(vb.tenantLeadId) || prev.lead,
                                                    salesAgent: extractId(vb.rmId) || prev.salesAgent,
                                                    monthlyRent: rentVal ? String(rentVal) : prev.monthlyRent,
                                                    securityDepositAmount: depVal ? String(depVal) : prev.securityDepositAmount,
                                                    advanceRentAmount: rentVal ? String(rentVal) : prev.advanceRentAmount,
                                                    leaseDurationMonths: String(termVal),
                                                    totalDealAmount: rentVal ? String(rentVal * termVal) : prev.totalDealAmount,
                                                    ownerBrokerageAmount: prev.ownerBrokerageAmount || (rentVal ? String(rentVal) : ""),
                                                    tenantBrokerageAmount: prev.tenantBrokerageAmount || (rentVal ? String(rentVal) : ""),
                                                }))}
                                            >
                                                <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>
                                                    {vb.batchNumber || vb._id.slice(-6)} · {vb.tenantLeadId?.name || "Tenant"} · {propObj?.unitNumber || propObj?.unitNo || "Unit"}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            </View>
                        )}

                        {isRentalMode && !id && liveMandates.length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                                <Text style={[styles.label, { color: ft.mutedText }]}>PREFILL FROM LIVE RENTAL MANDATE (OPTIONAL)</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                                    {liveMandates.slice(0, 15).map((m: any) => {
                                        const propObj = m.propertyId || {};
                                        const mPropId = extractId(propObj);
                                        const selected = mPropId && formData.property === mPropId;
                                        const rentVal = Number(m.expectedRent ?? m.expectedMonthlyRent ?? propObj?.rentPrice?.value ?? 0);
                                        const termVal = Number(m.minimumLeaseMonths || 11);
                                        return (
                                            <TouchableOpacity
                                                key={m._id}
                                                style={[
                                                    styles.chip,
                                                    { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                                ]}
                                                onPress={() => setFormData((prev: any) => ({
                                                    ...prev,
                                                    project: extractId(propObj?.projectId) || extractId(m.projectId) || prev.project,
                                                    property: mPropId || prev.property,
                                                    unitNumber: propObj?.unitNo || propObj?.unitNumber || prev.unitNumber,
                                                    deal: extractId(m.dealId) || prev.deal,
                                                    monthlyRent: rentVal ? String(rentVal) : prev.monthlyRent,
                                                    securityDepositAmount: String(m.expectedSecurityDeposit || rentVal * 2 || ""),
                                                    advanceRentAmount: rentVal ? String(rentVal) : prev.advanceRentAmount,
                                                    leaseDurationMonths: String(termVal),
                                                    totalDealAmount: rentVal ? String(rentVal * termVal) : prev.totalDealAmount,
                                                    lockInPeriodMonths: String(m.lockInMonths ?? 6),
                                                    escalationPercent: String(m.escalationPercent ?? 5),
                                                    maintenanceCharges: String(m.maintenanceCharges ?? 0),
                                                }))}
                                            >
                                                <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>
                                                    {propObj?.unitNo || propObj?.unitNumber || m.mandateNumber || "Mandate"} · ₹{rentVal.toLocaleString('en-IN')}/mo
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            </View>
                        )}

                        <Text style={[styles.label, { color: ft.mutedText }]}>
                            {isRentalMode && !id ? "SEARCH TENANT LEAD" : "SEARCH CLIENT (CONTACT)"}
                        </Text>
                        <TextInput
                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, marginBottom: 10 }]}
                            value={clientSearch}
                            onChangeText={setClientSearch}
                            placeholder={isRentalMode && !id ? "Search tenant lead name or mobile..." : "Search contact name or mobile..."}
                            placeholderTextColor={ft.mutedText}
                        />
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                            {isRentalMode && !id ? (
                                filteredTenantLeads.map((l: any) => {
                                    const selected = formData.tenantLeadId === l._id;
                                    const display = `${l.firstName || ""} ${l.lastName || ""}`.trim() || l.name || "Tenant Lead";
                                    return (
                                        <TouchableOpacity
                                            key={l._id}
                                            style={[
                                                styles.chip,
                                                { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                            ]}
                                            onPress={() => setFormData({ ...formData, tenantLeadId: l._id })}
                                        >
                                            <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{display}</Text>
                                        </TouchableOpacity>
                                    );
                                })
                            ) : (
                                filteredContacts.map(c => {
                                    const selected = formData.lead === c._id;
                                    return (
                                        <TouchableOpacity
                                            key={c._id}
                                            style={[
                                                styles.chip,
                                                { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                            ]}
                                            onPress={() => setFormData({ ...formData, lead: c._id })}
                                        >
                                            <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{contactFullName(c)}</Text>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </ScrollView>

                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 18 }]}>APPLICATION NO. & BOOKING DATE</Text>
                        <View style={{ flexDirection: 'row', gap: 10 }}>
                            <TextInput
                                style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                value={formData.applicationNo}
                                onChangeText={t => {
                                    appNoManuallyEditedRef.current = true;
                                    setFormData({ ...formData, applicationNo: t });
                                }}
                                placeholder="Auto REF / App No."
                                placeholderTextColor={ft.mutedText}
                            />
                            <TextInput
                                style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                value={formData.bookingDate}
                                onChangeText={t => setFormData({ ...formData, bookingDate: t })}
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={ft.mutedText}
                            />
                        </View>
                    </FormCard>
                )}

                {step === 1 && (
                    <FormCard>
                        <FormSectionHeader
                            title="Deal Selection"
                            subtitle="Select Project Name, Block, and Deal (Unit Number)"
                            icon="business-outline"
                            color="#7C3AED"
                        />

                        <View style={{ marginBottom: 14 }}>
                            <Text style={[styles.label, { color: ft.mutedText }]}>PROJECT NAME *</Text>
                            <FormSelectTrigger
                                value={selectedProject?.name || ""}
                                placeholder="Select Project Name..."
                                icon="business-outline"
                                onPress={() => setProjectSelectorOpen(true)}
                            />
                        </View>

                        <View style={{ marginBottom: 14 }}>
                            <Text style={[styles.label, { color: ft.mutedText }]}>
                                BLOCK * {loadingDeals ? "(Loading...)" : formData.project ? `(${availableBlocks.length})` : ""}
                            </Text>
                            <FormSelectTrigger
                                value={formData.block || ""}
                                placeholder={!formData.project ? "Select Project first..." : loadingDeals ? "Loading blocks..." : "Select Block..."}
                                icon="grid-outline"
                                disabled={!formData.project}
                                onPress={() => setBlockSelectorOpen(true)}
                            />
                        </View>

                        <View style={{ marginBottom: 6 }}>
                            <Text style={[styles.label, { color: ft.mutedText }]}>
                                DEAL (UNIT NUMBER) * {formData.block ? `(${dealsForSelectedBlock.length})` : ""}
                            </Text>
                            <FormSelectTrigger
                                value={
                                    selectedDeal
                                        ? `Unit ${getDealUnitNo(selectedDeal) || "—"} · ${selectedDeal.dealId || selectedDeal.dealCode || String(selectedDeal._id).slice(-6).toUpperCase()}`
                                        : formData.unitNumber
                                          ? `Unit ${formData.unitNumber}`
                                          : ""
                                }
                                placeholder={
                                    !formData.project
                                        ? "Select Project first..."
                                        : !formData.block
                                          ? "Select Block first..."
                                          : loadingDeals
                                            ? "Loading deals..."
                                            : dealsForSelectedBlock.length === 0
                                              ? "No active deals in this block"
                                              : "Select Deal (Unit Number)..."
                                }
                                icon="home-outline"
                                disabled={!formData.project || !formData.block}
                                onPress={() => setDealSelectorOpen(true)}
                            />
                        </View>

                        {selectedDeal && (
                            <View style={{
                                marginTop: 14,
                                padding: 14,
                                borderRadius: 12,
                                backgroundColor: ft.accentSoft,
                                borderWidth: 1,
                                borderColor: ft.accentBlue + "40",
                                borderLeftWidth: 4,
                                borderLeftColor: "#0EA5E9",
                                gap: 6,
                            }}>
                                {(() => {
                                    const inv = typeof selectedDeal.inventoryId === "object" ? selectedDeal.inventoryId : null;
                                    const ownerObj = selectedDeal.owner || selectedDeal.partyStructure?.owner || inv?.owners?.[0] || null;
                                    const ownerName = extractSafeString(ownerObj?.name) || selectedDeal.ownerName || "";
                                    const fatherName = extractSafeString(ownerObj?.fatherName || ownerObj?.guardian);
                                    return ownerName ? (
                                        <>
                                            <Text style={{ fontSize: 10, fontWeight: "800", color: "#0284C7", letterSpacing: 0.5 }}>
                                                LINKED DEAL & REGISTERED OWNER
                                            </Text>
                                            <Text style={{ fontSize: 13.5, fontWeight: "800", color: ft.primaryText }}>
                                                {selectedDeal.dealId || selectedDeal.dealCode || "Deal"} · Unit {getDealUnitNo(selectedDeal) || "—"}
                                                {getDealBlock(selectedDeal) ? ` (${getDealBlock(selectedDeal)})` : ""}
                                            </Text>
                                            <Text style={{ fontSize: 12.5, fontWeight: "700", color: ft.secondaryText }}>
                                                Owner: {ownerName}{fatherName ? ` · S/o ${fatherName}` : ""}
                                            </Text>
                                            {!!ownerObj && (
                                                <Text style={{ fontSize: 11.5, fontWeight: "600", color: ft.mutedText }}>
                                                    Address: {formatOwnerAddress(ownerObj)}
                                                </Text>
                                            )}
                                        </>
                                    ) : (
                                        <Text style={{ fontSize: 12, fontWeight: "600", color: ft.secondaryText }}>
                                            {selectedDeal.dealId || "Deal Linked"} · Unit {getDealUnitNo(selectedDeal) || "—"} · No registered owner info linked.
                                        </Text>
                                    );
                                })()}
                            </View>
                        )}

                        <FormSelectorModal
                            visible={projectSelectorOpen}
                            onClose={() => setProjectSelectorOpen(false)}
                            title="Select Project"
                            subtitle={`${projects.length} projects available`}
                            accentColor="#2563EB"
                            icon="business-outline"
                            selectedValue={formData.project}
                            options={projects.map((p) => ({
                                label: p.name,
                                value: p._id,
                                subtitle: (p.address as any)?.locality || p.address?.location || p.address?.city || undefined,
                            }))}
                            onSelect={(projId) =>
                                setFormData((prev: any) => ({
                                    ...prev,
                                    project: projId,
                                    block: "",
                                    deal: "",
                                    property: "",
                                    unitNumber: "",
                                    seller: "",
                                    size: "",
                                    sizeLabel: "",
                                }))
                            }
                        />

                        <FormSelectorModal
                            visible={blockSelectorOpen}
                            onClose={() => setBlockSelectorOpen(false)}
                            title="Select Block"
                            subtitle={selectedProject?.name || "Select block"}
                            accentColor="#7C3AED"
                            icon="grid-outline"
                            selectedValue={formData.block}
                            options={availableBlocks.map((b) => {
                                const count = activeProjectDeals.filter((d) => {
                                    const db = getDealBlock(d);
                                    if (b.toLowerCase() === "general") return !db || db.toLowerCase() === "general";
                                    return db.toLowerCase() === b.toLowerCase();
                                }).length;
                                return {
                                    label: b,
                                    value: b,
                                    subtitle: `${count} active deal${count === 1 ? "" : "s"}`,
                                };
                            })}
                            onSelect={(blk) =>
                                setFormData((prev: any) => ({
                                    ...prev,
                                    block: blk,
                                    deal: "",
                                    property: "",
                                    unitNumber: "",
                                    seller: "",
                                    size: "",
                                    sizeLabel: "",
                                }))
                            }
                        />

                        <FormSelectorModal
                            visible={dealSelectorOpen}
                            onClose={() => setDealSelectorOpen(false)}
                            title="Select Deal (Unit No.)"
                            subtitle={`${selectedProject?.name || "Project"} • Block ${formData.block || "—"}`}
                            accentColor="#059669"
                            icon="home-outline"
                            selectedValue={formData.deal}
                            options={dealsForSelectedBlock.map((d) => {
                                const uNo = getDealUnitNo(d) || "—";
                                const code = d.dealId || d.dealCode || String(d._id).slice(-6).toUpperCase();
                                const intent = extractSafeString(d.intent) || "Deal";
                                const amt = Number(d.price || d.amount || d.financialDetails?.monthlyRent || 0);
                                const ownerName = extractSafeString(d.owner?.name) || d.ownerName || "";
                                return {
                                    label: `Unit ${uNo} · ${code}`,
                                    value: d._id,
                                    subtitle: [
                                        intent,
                                        amt > 0 ? `₹${amt.toLocaleString("en-IN")}` : "",
                                        ownerName,
                                    ].filter(Boolean).join(" · "),
                                };
                            })}
                            onSelect={(pickedDealId) => {
                                const d = dealsForSelectedBlock.find((x) => x._id === pickedDealId);
                                if (d) handleSelectDeal(d);
                            }}
                        />

                        {isRentalMode && !id ? (
                            <View style={{ marginTop: 18 }}>
                                <Text style={[styles.label, { color: ft.mutedText }]}>RESERVATION HOLD WINDOW (HOURS)</Text>
                                <TextInput
                                    style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                    keyboardType="numeric"
                                    value={formData.reservationHoldHours}
                                    onChangeText={t => setFormData({ ...formData, reservationHoldHours: t })}
                                    placeholder="48"
                                    placeholderTextColor={ft.mutedText}
                                />
                            </View>
                        ) : (
                            <>
                                <Text style={[styles.label, { color: ft.mutedText, marginTop: 18 }]}>BOOKING STAGE</Text>
                                <View style={styles.tabRow}>
                                    {["Pending", "Booked", "Agreement", "Registry"].map(st => {
                                        const selected = formData.status === st;
                                        return (
                                            <TouchableOpacity
                                                key={st}
                                                style={[styles.tab, { paddingHorizontal: 6, backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]}
                                                onPress={() => setFormData({ ...formData, status: st })}
                                            >
                                                <Text style={[styles.tabTxt, { fontSize: 11, color: selected ? "#fff" : ft.secondaryText }]}>{st}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </>
                        )}
                    </FormCard>
                )}

                {step === 2 && (
                    <FormCard>
                        <FormSectionHeader title={isRentalMode ? "Rental Lease Financials" : "Financials & Schedule"} icon="wallet-outline" color="#10B981" />
                        {isRentalMode ? (
                            <>
                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>LEASE START DATE</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.leaseStartDate} onChangeText={t => setFormData({ ...formData, leaseStartDate: t })} placeholder="YYYY-MM-DD" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>DURATION (MONTHS)</Text>
                                        <TextInput
                                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                            keyboardType="numeric"
                                            value={formData.leaseDurationMonths}
                                            onChangeText={t => {
                                                const contract = Number(formData.monthlyRent || 0) * Number(t || 0);
                                                setFormData({
                                                    ...formData,
                                                    leaseDurationMonths: t,
                                                    ...(contract > 0 ? { totalDealAmount: String(contract) } : {}),
                                                });
                                            }}
                                            placeholder="11"
                                            placeholderTextColor={ft.mutedText}
                                        />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>MONTHLY RENT (₹)</Text>
                                        <TextInput
                                            style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                            keyboardType="numeric"
                                            value={formData.monthlyRent}
                                            onChangeText={t => {
                                                const contract = Number(t || 0) * Number(formData.leaseDurationMonths || 11);
                                                setFormData({
                                                    ...formData,
                                                    monthlyRent: t,
                                                    totalDealAmount: contract > 0 ? String(contract) : "",
                                                });
                                            }}
                                            placeholder="₹ 35000"
                                            placeholderTextColor={ft.mutedText}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>SECURITY DEPOSIT (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.securityDepositAmount} onChangeText={t => setFormData({ ...formData, securityDepositAmount: t })} placeholder="₹ 70000" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>ADVANCE RENT (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.advanceRentAmount} onChangeText={t => setFormData({ ...formData, advanceRentAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>MAINTENANCE (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.maintenanceCharges} onChangeText={t => setFormData({ ...formData, maintenanceCharges: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>LEASE CONTRACT VALUE (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.totalDealAmount} onChangeText={t => setFormData({ ...formData, totalDealAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                        {Boolean(dealValueWords) && <Text style={{ color: ft.accentBlue, fontSize: 11, fontWeight: "700", marginTop: 4 }}>{dealValueWords}</Text>}
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>RENTAL TOKEN AMOUNT (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.tokenAmount} onChangeText={t => setFormData({ ...formData, tokenAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <Text style={[styles.label, { color: ft.mutedText, marginTop: 14 }]}>BILLING FREQUENCY</Text>
                                <View style={styles.tabRow}>
                                    {["Monthly", "Quarterly", "Half-Yearly", "Yearly"].map(freq => {
                                        const selected = formData.billingFrequency === freq;
                                        return (
                                            <TouchableOpacity
                                                key={freq}
                                                style={[styles.tab, { padding: 8, backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]}
                                                onPress={() => setFormData({ ...formData, billingFrequency: freq })}
                                            >
                                                <Text style={[styles.tabTxt, { fontSize: 10, color: selected ? "#fff" : ft.secondaryText }]}>{freq}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>LOCK-IN (MO)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.lockInPeriodMonths} onChangeText={t => setFormData({ ...formData, lockInPeriodMonths: t })} placeholder="6" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>NOTICE (DAYS)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.noticePeriodDays} onChangeText={t => setFormData({ ...formData, noticePeriodDays: t })} placeholder="30" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>ESCALATION (%)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.escalationPercent} onChangeText={t => setFormData({ ...formData, escalationPercent: t })} placeholder="5" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>RENT DUE DAY</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.rentDueDay} onChangeText={t => setFormData({ ...formData, rentDueDay: t })} placeholder="5" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>GRACE (DAYS)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.gracePeriodDays} onChangeText={t => setFormData({ ...formData, gracePeriodDays: t })} placeholder="5" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>LATE FEE / DAY</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.lateFeePerDay} onChangeText={t => setFormData({ ...formData, lateFeePerDay: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ marginTop: 14 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>REFERRAL INCENTIVE (₹)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.referralIncentiveAmount} onChangeText={t => setFormData({ ...formData, referralIncentiveAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                </View>
                            </>
                        ) : (
                            <>
                                <Text style={[styles.label, { color: ft.mutedText }]}>TOTAL DEAL VALUE</Text>
                                <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.totalDealAmount} onChangeText={t => setFormData({ ...formData, totalDealAmount: t })} placeholder="₹ 0.00" placeholderTextColor={ft.mutedText} />
                                {Boolean(dealValueWords) && (
                                    <Text style={{ color: ft.accentBlue, fontSize: 11.5, fontWeight: "700", marginTop: 4 }}>{dealValueWords} Only</Text>
                                )}

                                <Text style={[styles.label, { color: ft.mutedText, marginTop: 16 }]}>TOKEN AMOUNT</Text>
                                <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.tokenAmount} onChangeText={t => setFormData({ ...formData, tokenAmount: t })} placeholder="₹ 0.00" placeholderTextColor={ft.mutedText} />

                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>AGREEMENT AMOUNT</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.agreementAmount} onChangeText={t => setFormData({ ...formData, agreementAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>AGREEMENT DATE</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.agreementDate} onChangeText={t => setFormData({ ...formData, agreementDate: t })} placeholder="YYYY-MM-DD" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>

                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
                                    <Text style={[styles.label, { color: ft.primaryText, marginBottom: 0 }]}>PART PAYMENTS (INSTALLMENTS)</Text>
                                    <Switch
                                        value={Boolean(formData.isPartPaymentEnabled)}
                                        onValueChange={(v) => setFormData({ ...formData, isPartPaymentEnabled: v })}
                                    />
                                </View>

                                {formData.isPartPaymentEnabled && (
                                    <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder, gap: 10 }}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <Text style={{ fontSize: 11, fontWeight: '800', color: ft.mutedText }}>SCHEDULED INSTALLMENTS</Text>
                                            <TouchableOpacity
                                                onPress={addPartPaymentRow}
                                                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: ft.accentBlueSolid, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                                            >
                                                <Ionicons name="add" size={14} color="#FFFFFF" />
                                                <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Add Installment</Text>
                                            </TouchableOpacity>
                                        </View>
                                        {(formData.partPayments || []).map((pp: any, idx: number) => (
                                            <View key={idx} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                                                <TextInput
                                                    style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                                    keyboardType="numeric"
                                                    placeholder={`Amount #${idx + 1}`}
                                                    placeholderTextColor={ft.mutedText}
                                                    value={String(pp?.amount || "")}
                                                    onChangeText={(val) => updatePartPaymentRow(idx, "amount", val)}
                                                />
                                                <TextInput
                                                    style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]}
                                                    placeholder="YYYY-MM-DD"
                                                    placeholderTextColor={ft.mutedText}
                                                    value={String(pp?.date || "")}
                                                    onChangeText={(val) => updatePartPaymentRow(idx, "date", val)}
                                                />
                                                <TouchableOpacity
                                                    onPress={() => removePartPaymentRow(idx)}
                                                    style={{ width: 38, height: 42, borderRadius: 10, backgroundColor: "#FEE2E2", alignItems: 'center', justifyContent: 'center' }}
                                                >
                                                    <Ionicons name="trash-outline" size={16} color="#EF4444" />
                                                </TouchableOpacity>
                                            </View>
                                        ))}
                                    </View>
                                )}

                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>REMAINING BALANCE</Text>
                                        <View style={[styles.input, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder, justifyContent: 'center' }]}>
                                            <Text style={{ fontWeight: '900', fontSize: 14, color: balanceAmount < 0 ? '#EF4444' : '#10B981' }}>
                                                ₹{balanceAmount.toLocaleString('en-IN')}
                                            </Text>
                                        </View>
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>FULL & FINAL DUE DATE</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.finalPaymentDate} onChangeText={t => setFormData({ ...formData, finalPaymentDate: t })} placeholder="YYYY-MM-DD" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                            </>
                        )}
                    </FormCard>
                )}

                {step === 3 && (
                    <FormCard>
                        <FormSectionHeader title="Brokerage & Partner" icon="cash-outline" color="#D97706" />
                        {isRentalMode ? (
                            <View style={{ gap: 12 }}>
                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>OWNER RATE (%)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.sellerBrokeragePercent} onChangeText={t => setFormData({ ...formData, sellerBrokeragePercent: t })} placeholder="0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 2 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>OWNER BROKERAGE (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.ownerBrokerageAmount} onChangeText={t => setFormData({ ...formData, ownerBrokerageAmount: t })} placeholder="e.g. 15000" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>TENANT RATE (%)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.buyerBrokeragePercent} onChangeText={t => setFormData({ ...formData, buyerBrokeragePercent: t })} placeholder="0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 2 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>TENANT BROKERAGE (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.tenantBrokerageAmount} onChangeText={t => setFormData({ ...formData, tenantBrokerageAmount: t })} placeholder="e.g. 15000" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                            </View>
                        ) : (
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>SELLER BROKERAGE (%)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.sellerBrokeragePercent} onChangeText={t => setFormData({ ...formData, sellerBrokeragePercent: t })} placeholder="e.g. 1" placeholderTextColor={ft.mutedText} />
                                    <Text style={{ color: ft.mutedText, fontSize: 11, marginTop: 4 }}>≈ ₹{comms.sAmt.toLocaleString('en-IN')}</Text>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>BUYER BROKERAGE (%)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.buyerBrokeragePercent} onChangeText={t => setFormData({ ...formData, buyerBrokeragePercent: t })} placeholder="e.g. 1" placeholderTextColor={ft.mutedText} />
                                    <Text style={{ color: ft.mutedText, fontSize: 11, marginTop: 4 }}>≈ ₹{comms.bAmt.toLocaleString('en-IN')}</Text>
                                </View>
                            </View>
                        )}
                        <View style={{ marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: ft.subBoxBg, borderWidth: 1, borderColor: ft.cardBorder }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: ft.mutedText }}>
                                NET CRM COMMISSION {formData.isChannelPartnerEnabled ? `(EXCLUDING ${formData.partnerSide.toUpperCase()})` : ""}
                            </Text>
                            <Text style={{ fontSize: 18, fontWeight: '900', color: ft.accentBlue, marginTop: 4 }}>₹{comms.total.toLocaleString('en-IN')}</Text>
                            {Boolean(commWords) && <Text style={{ color: ft.mutedText, fontSize: 11, fontWeight: '600', marginTop: 2 }}>{commWords} Only</Text>}
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
                            <Text style={[styles.label, { color: ft.primaryText, marginBottom: 0 }]}>CHANNEL PARTNER INVOLVED</Text>
                            <Switch value={Boolean(formData.isChannelPartnerEnabled)} onValueChange={(v) => setFormData({ ...formData, isChannelPartnerEnabled: v })} />
                        </View>
                        {formData.isChannelPartnerEnabled && (
                            <View style={{ marginTop: 12 }}>
                                <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, marginBottom: 8 }]} value={partnerSearch} onChangeText={setPartnerSearch} placeholder="Search channel partner..." placeholderTextColor={ft.mutedText} />
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                                    {filteredPartners.map(c => {
                                        const selected = formData.channelPartner === c._id;
                                        return (
                                            <TouchableOpacity key={c._id} style={[styles.chip, { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder }]} onPress={() => setFormData({ ...formData, channelPartner: c._id })}>
                                                <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{contactFullName(c)}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                                <View style={[styles.tabRow, { marginTop: 8 }]}>
                                    {["Buyer Side", "Seller Side"].map(side => {
                                        const selected = formData.partnerSide === side;
                                        return (
                                            <TouchableOpacity key={side} style={[styles.tab, { backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]} onPress={() => setFormData({ ...formData, partnerSide: side })}>
                                                <Text style={[styles.tabTxt, { color: selected ? "#fff" : ft.secondaryText }]}>{side}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>
                        )}
                    </FormCard>
                )}

                {step === 4 && (
                    <FormCard>
                        <FormSectionHeader title="Team & Incentives" icon="people-outline" color="#2563EB" />
                        <Text style={[styles.label, { color: ft.mutedText }]}>CLOSING SALES EXECUTIVE</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                            {users.map((u: any) => {
                                const uid = u._id || u.id;
                                const selected = formData.salesAgent === uid;
                                return (
                                    <TouchableOpacity key={uid} style={[styles.chip, { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder }]} onPress={() => setFormData({ ...formData, salesAgent: uid })}>
                                        <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{u.fullName || u.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.label, { color: ft.mutedText }]}>EXECUTIVE INCENTIVE (%)</Text>
                                <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.executiveIncentivePercent} onChangeText={t => setFormData({ ...formData, executiveIncentivePercent: t })} placeholder="e.g. 10" placeholderTextColor={ft.mutedText} />
                            </View>
                            {isRentalMode && (
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>INCENTIVE AMOUNT (₹)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.executiveIncentiveAmount} onChangeText={t => setFormData({ ...formData, executiveIncentiveAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                </View>
                            )}
                        </View>
                        <Text style={{ color: ft.mutedText, fontSize: 11, marginTop: 4 }}>Incentive Payout ≈ ₹{comms.execAmt.toLocaleString('en-IN')}</Text>
                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 16 }]}>REMARKS</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText, minHeight: 80, textAlignVertical: 'top' }]} multiline value={formData.remarks} onChangeText={t => setFormData({ ...formData, remarks: t })} placeholder="Special conditions or booking notes..." placeholderTextColor={ft.mutedText} />
                    </FormCard>
                )}

                {step === 5 && (
                    <FormCard>
                        <FormSectionHeader title={isRentalMode ? "Confirm Rental Reservation Summary" : "Confirm Booking Summary"} icon="checkmark-done-outline" color="#10B981" />
                        {(isRentalMode
                            ? [
                                { label: "Application No", value: formData.applicationNo || "Auto" },
                                { label: "Tenant Lead", value: (() => { const l = tenantLeads.find((x: any) => x._id === formData.tenantLeadId); return l ? `${l.firstName || ""} ${l.lastName || ""}`.trim() || l.name : (formData.tenantLeadId || "Not selected"); })() },
                                { label: "Type / Frequency", value: `${formData.type} • ${formData.billingFrequency}` },
                                { label: "Project", value: projects.find(p => p._id === formData.project)?.name || "Not selected" },
                                { label: "Unit No", value: formData.unitNumber || "Not specified" },
                                { label: "Lease Start / Term", value: `${formData.leaseStartDate || "—"} (${formData.leaseDurationMonths || 11} mos)` },
                                { label: "Monthly Rent", value: formData.monthlyRent ? `₹${Number(formData.monthlyRent).toLocaleString('en-IN')}/mo` : "—" },
                                { label: "Security Deposit", value: formData.securityDepositAmount ? `₹${Number(formData.securityDepositAmount).toLocaleString('en-IN')}` : "—" },
                                { label: "Total Brokerage", value: `₹${comms.total.toLocaleString('en-IN')}` },
                                { label: "RM", value: users.find((u: any) => (u._id || u.id) === formData.salesAgent)?.fullName || users.find((u: any) => (u._id || u.id) === formData.salesAgent)?.name || "Current RM" },
                            ]
                            : [
                                { label: "Application No", value: formData.applicationNo || "Auto" },
                                { label: "Client", value: contactFullName(contacts.find(c => c._id === formData.lead)) || formData.lead || "Not selected" },
                                { label: "Type / Stage", value: `${formData.type} • ${formData.status}` },
                                { label: "Project", value: projects.find(p => p._id === formData.project)?.name || "Not selected" },
                                { label: "Unit No", value: formData.unitNumber || "Not specified" },
                                { label: "Total Deal Value", value: formData.totalDealAmount ? `₹${Number(formData.totalDealAmount).toLocaleString('en-IN')}` : "—" },
                                { label: "Token Amount", value: formData.tokenAmount ? `₹${Number(formData.tokenAmount).toLocaleString('en-IN')}` : "—" },
                                { label: "Remaining Balance", value: `₹${balanceAmount.toLocaleString('en-IN')}` },
                                { label: "Net Commission", value: `₹${comms.total.toLocaleString('en-IN')}` },
                                { label: "Sales Agent", value: users.find((u: any) => (u._id || u.id) === formData.salesAgent)?.fullName || users.find((u: any) => (u._id || u.id) === formData.salesAgent)?.name || "Unassigned" },
                            ]
                        ).map((row, idx) => (
                            <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: ft.cardBorder }}>
                                <Text style={{ color: ft.mutedText, fontSize: 12, fontWeight: '700' }}>{row.label}</Text>
                                <Text style={{ color: ft.primaryText, fontSize: 13, fontWeight: '800' }}>{row.value}</Text>
                            </View>
                        ))}
                    </FormCard>
                )}
            </ScrollView>

            {step < 5 ? (
                <FormStickyFooter
                    primaryLabel="CONTINUE"
                    onPrimaryPress={() => setStep(step + 1)}
                    primaryIcon="arrow-forward"
                    secondaryLabel={step > 0 ? "BACK" : undefined}
                    onSecondaryPress={step > 0 ? () => setStep(step - 1) : undefined}
                />
            ) : (
                <FormStickyFooter
                    primaryLabel="FINALIZE BOOKING"
                    onPrimaryPress={handleSave}
                    primaryLoading={isSaving}
                    primaryDisabled={isSaving}
                    primaryIcon="checkmark-circle"
                    secondaryLabel="BACK"
                    onSecondaryPress={() => setStep(step - 1)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    loadingTxt: { marginTop: 15, fontSize: 12, fontWeight: "900", letterSpacing: 2 },
    scroll: { padding: 16, paddingBottom: 110 },
    label: { fontSize: 10, fontWeight: "800", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 },
    input: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, fontSize: 14, fontWeight: "700" },
    chipRow: { flexDirection: "row", marginBottom: 10 },
    chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, marginRight: 8, borderColor: "#E2E8F0" },
    chipTxt: { fontSize: 12, fontWeight: "700" },
    tabRow: { flexDirection: "row", gap: 10 },
    tab: { flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: "center" },
    tabTxt: { fontWeight: "800", fontSize: 12 },
});
