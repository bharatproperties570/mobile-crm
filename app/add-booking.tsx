import React, { useState, useEffect, useMemo } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, Switch, Platform, StatusBar
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// [SENIOR] High-stability imports using relative paths
import api from "../services/api";
import { getBookingById, addBooking, updateBooking } from "../services/bookings.service";
import { createRentalTenancyBooking, getMandates, getRentalTenantLeads } from "../services/rentalField.service";
import { contactFullName } from "../services/contacts.service";
import { extractList, safeApiCallSingle } from "../services/api.helpers";
import { useProjects } from "../context/ProjectContext";
import { useUsers } from "../context/UserContext";
import { useTheme } from "../context/ThemeContext";
import FormHeroHeader from "../components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStepBar, FormStickyFooter, useFormTheme } from "../components/form/FormPrimitives";

const FORM_STEPS = ["Client", "Property", "Financials", "Brokerage", "Team", "Confirm"];

export default function AddBookingScreen() {
    const router = useRouter();
    const params = useLocalSearchParams();
    const { theme } = useTheme();
    const ft = useFormTheme();
    
    // Casting params for safety
    const id = params.id as string;
    const leadId = params.leadId as string;
    const dealId = params.dealId as string;

    const { projects, loading: projectsLoading } = useProjects();
    const { users, loading: usersLoading } = useUsers();

    const [step, setStep] = useState(0);
    const [loading, setLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [clientSearch, setClientSearch] = useState("");
    const [partnerSearch, setPartnerSearch] = useState("");

    const [formData, setFormData] = useState<any>({
        type: "Sale",
        applicationNo: "",
        bookingDate: new Date().toISOString().split('T')[0],
        status: "Pending",
        lead: leadId || "",
        deal: dealId || "",
        project: "",
        property: "",
        unitNumber: "",
        totalDealAmount: "",
        tokenAmount: "",
        agreementAmount: "",
        agreementDate: "",
        partPaymentAmount: "",
        partPaymentDate: "",
        finalPaymentDate: "",
        salesAgent: "",
        executiveIncentivePercent: "",
        executiveIncentiveAmount: 0,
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
    });

    const [deals, setDeals] = useState<any[]>([]);
    const [units, setUnits] = useState<any[]>([]);
    const [contacts, setContacts] = useState<any[]>([]);
    const [tenantLeads, setTenantLeads] = useState<any[]>([]);
    const [liveMandates, setLiveMandates] = useState<any[]>([]);

    const extractId = (v: any): string => {
        if (!v) return "";
        if (typeof v === "object") return String(v._id || v.id || "");
        return String(v);
    };

    useEffect(() => {
        const init = async () => {
            try {
                const [dRes, cRes, bRes, lRes, tlRes, mRes] = await Promise.all([
                    api.get('/deals?limit=100').catch(() => ({ data: [] })),
                    api.get('/contacts?limit=200').catch(() => ({ data: [] })),
                    id ? getBookingById(id).catch(() => null) : Promise.resolve(null),
                    leadId && !id ? api.get(`/leads/${leadId}`).catch(() => null) : Promise.resolve(null),
                    getRentalTenantLeads({ limit: 100 }).catch(() => []),
                    getMandates({ status: 'Active', limit: 50 }).catch(() => []),
                ]);

                const dealsList = extractList(dRes);
                const contactsList = extractList(cRes);
                setDeals(dealsList);
                setContacts(contactsList);
                setTenantLeads(Array.isArray(tlRes) ? tlRes : []);
                setLiveMandates(Array.isArray(mRes) ? mRes : []);

                if (bRes) {
                    const b = bRes.data || bRes;
                    const resolvedPropId = extractId(b.property);
                    const resolvedProjectId = extractId(b.property?.projectId) || extractId(b.project);
                    setFormData((prev: any) => ({
                        ...prev,
                        type: b.type || "Sale",
                        applicationNo: b.applicationNo || "",
                        bookingDate: b.bookingDate ? String(b.bookingDate).slice(0, 10) : prev.bookingDate,
                        status: b.status || "Pending",
                        lead: extractId(b.lead),
                        deal: extractId(b.dealId || b.deal),
                        project: resolvedProjectId,
                        property: resolvedPropId,
                        unitNumber: b.unitNumber || b.property?.unitNo || b.property?.unitNumber || "",
                        totalDealAmount: b.totalDealAmount != null ? String(b.totalDealAmount) : "",
                        tokenAmount: b.tokenAmount != null ? String(b.tokenAmount) : "",
                        agreementAmount: b.agreementAmount != null ? String(b.agreementAmount) : "",
                        agreementDate: b.agreementDate ? String(b.agreementDate).slice(0, 10) : "",
                        partPaymentAmount: b.partPaymentAmount != null ? String(b.partPaymentAmount) : "",
                        partPaymentDate: b.partPaymentDate ? String(b.partPaymentDate).slice(0, 10) : "",
                        finalPaymentDate: b.finalPaymentDate ? String(b.finalPaymentDate).slice(0, 10) : "",
                        salesAgent: extractId(b.salesAgent),
                        executiveIncentivePercent: b.executiveIncentivePercent != null ? String(b.executiveIncentivePercent) : "",
                        executiveIncentiveAmount: Number(b.executiveIncentiveAmount) || 0,
                        isChannelPartnerEnabled: Boolean(b.channelPartner),
                        channelPartner: extractId(b.channelPartner),
                        partnerSide: b.buyerSide === "External" ? "Seller Side" : (b.partnerSide || "Buyer Side"),
                        sellerBrokeragePercent: b.sellerBrokeragePercent != null ? String(b.sellerBrokeragePercent) : "",
                        buyerBrokeragePercent: b.buyerBrokeragePercent != null ? String(b.buyerBrokeragePercent) : "",
                        remarks: b.remarks || "",
                    }));
                } else if (dealId) {
                    const d = dealsList.find((x: any) => x._id === dealId);
                    if (d) {
                        const rawIntent = typeof d.intent === 'object' ? (d.intent?.lookup_value || d.intent?.name || '') : String(d.intent || '');
                        const mappedType = /lease/i.test(rawIntent) ? "Lease" : (/rent/i.test(rawIntent) ? "Rent" : "Sale");
                        const rentAmt = Number(d.financialDetails?.monthlyRent || d.price || 0);
                        const termMo = Number(d.financialDetails?.leaseTermMonths || 11);
                        setFormData((prev: any) => ({
                            ...prev,
                            type: mappedType,
                            deal: d._id,
                            project: extractId(d.projectId),
                            property: extractId(d.inventoryId),
                            unitNumber: d.unitNo || d.inventoryId?.unitNo || d.inventoryId?.unitNumber || "",
                            lead: extractId(d.associatedContact) || extractId(d.partyStructure?.buyer) || prev.lead,
                            tenantLeadId: extractId(d.leadId) || prev.tenantLeadId,
                            totalDealAmount: d.price || d.amount ? String(d.price || d.amount) : "",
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

    useEffect(() => {
        if (!formData.project) return;
        const fetchUnits = async () => {
            try {
                const p = projects.find(x => x._id === formData.project);
                if (p) {
                    const res = await api.get(`/inventory?project=${encodeURIComponent(p.name)}&limit=500`);
                    setUnits(extractList(res));
                }
            } catch (e) {}
        };
        fetchUnits();
    }, [formData.project, projects]);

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
        const q = partnerSearch.trim().toLowerCase();
        if (!q) return contacts.slice(0, 20);
        return contacts.filter((c) => contactFullName(c).toLowerCase().includes(q)).slice(0, 20);
    }, [contacts, partnerSearch]);

    const isRentalMode = formData.type === "Rent" || formData.type === "Lease";

    const filteredTenantLeads = useMemo(() => {
        const q = clientSearch.trim().toLowerCase();
        if (!q) return tenantLeads.slice(0, 25);
        return tenantLeads.filter((l) => {
            const name = `${l.firstName || ""} ${l.lastName || ""} ${l.name || ""}`.trim().toLowerCase();
            const phone = String(l.mobile || l.phone || "").toLowerCase();
            return name.includes(q) || phone.includes(q);
        }).slice(0, 25);
    }, [tenantLeads, clientSearch]);

    const comms = useMemo(() => {
        const eP = parseFloat(formData.executiveIncentivePercent) || 0;
        if (isRentalMode) {
            const sAmt = Math.round(parseFloat(formData.ownerBrokerageAmount) || 0);
            const bAmt = Math.round(parseFloat(formData.tenantBrokerageAmount) || 0);
            const totalComm = sAmt + bAmt;
            const execAmt = Math.round((totalComm * eP) / 100);
            return { sAmt, bAmt, total: totalComm, execAmt };
        }
        const total = parseFloat(formData.totalDealAmount) || 0;
        const sP = parseFloat(formData.sellerBrokeragePercent) || 0;
        const bP = parseFloat(formData.buyerBrokeragePercent) || 0;
        const sAmt = Math.round((total * sP) / 100);
        const bAmt = Math.round((total * bP) / 100);
        const totalComm = sAmt + bAmt;
        const execAmt = Math.round((totalComm * eP) / 100);
        return { sAmt, bAmt, total: totalComm, execAmt };
    }, [
        isRentalMode,
        formData.ownerBrokerageAmount,
        formData.tenantBrokerageAmount,
        formData.totalDealAmount,
        formData.sellerBrokeragePercent,
        formData.buyerBrokeragePercent,
        formData.executiveIncentivePercent,
    ]);

    const handleSave = async () => {
        const cleanId = (v: any) => (v && /^[a-f0-9]{24}$/i.test(String(v)) ? String(v) : undefined);

        if (isRentalMode && !id) {
            if (!cleanId(formData.tenantLeadId)) {
                Alert.alert("Required", "Please select a Tenant Lead for Rental/Lease reservation.");
                return;
            }
            if (!cleanId(formData.property)) {
                Alert.alert("Required", "Please select a Property Unit with an Active Rental Mandate.");
                return;
            }
            if (!(Number(formData.monthlyRent) > 0)) {
                Alert.alert("Required", "Please enter a valid Monthly Rent.");
                return;
            }
            setIsSaving(true);
            try {
                await createRentalTenancyBooking({
                    propertyId: cleanId(formData.property),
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
                    reservationHoldHours: Number(formData.reservationHoldHours || 48),
                    ownerBrokerageAmount: comms.sAmt,
                    tenantBrokerageAmount: comms.bAmt,
                    executiveIncentiveAmount: comms.execAmt,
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

        if (!formData.lead || !formData.project) {
            Alert.alert("Error", "Client (Contact) and Project are required.");
            return;
        }
        setIsSaving(true);
        try {
            const toNum = (v: any) => {
                if (v === "" || v === null || v === undefined) return undefined;
                const n = Number(v);
                return Number.isFinite(n) ? n : undefined;
            };

            const payload: Record<string, any> = {
                type: isRentalMode ? formData.type : "Sale",
                status: formData.status || "Pending",
                lead: cleanId(formData.lead) || formData.lead,
                ...(cleanId(formData.deal) ? { dealId: cleanId(formData.deal) } : {}),
                ...(cleanId(formData.property) ? { property: cleanId(formData.property) } : {}),
                ...(formData.applicationNo?.trim() ? { applicationNo: formData.applicationNo.trim() } : {}),
                ...(formData.bookingDate ? { bookingDate: formData.bookingDate } : {}),
                ...(toNum(formData.totalDealAmount) !== undefined ? { totalDealAmount: toNum(formData.totalDealAmount) } : {}),
                ...(toNum(formData.tokenAmount) !== undefined ? { tokenAmount: toNum(formData.tokenAmount) } : {}),
                ...(toNum(formData.agreementAmount) !== undefined ? { agreementAmount: toNum(formData.agreementAmount) } : {}),
                ...(formData.agreementDate ? { agreementDate: formData.agreementDate } : {}),
                ...(toNum(formData.partPaymentAmount) !== undefined ? { partPaymentAmount: toNum(formData.partPaymentAmount) } : {}),
                ...(formData.partPaymentDate ? { partPaymentDate: formData.partPaymentDate } : {}),
                ...(formData.finalPaymentDate ? { finalPaymentDate: formData.finalPaymentDate } : {}),
                ...(cleanId(formData.salesAgent) ? { salesAgent: cleanId(formData.salesAgent) } : {}),
                ...(toNum(formData.executiveIncentivePercent) !== undefined ? { executiveIncentivePercent: toNum(formData.executiveIncentivePercent), executiveIncentiveAmount: comms.execAmt } : {}),
                ...(formData.isChannelPartnerEnabled && cleanId(formData.channelPartner) ? { channelPartner: cleanId(formData.channelPartner), buyerSide: formData.partnerSide === "Seller Side" ? "External" : "Internal" } : {}),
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

    if (loading || projectsLoading || usersLoading) {
        return (
            <View style={[styles.center, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlue} />
                <Text style={[styles.loadingTxt, { color: ft.mutedText }]}>SYNCING ENTERPRISE CORE...</Text>
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />

            <FormHeroHeader
                title={id ? "Edit Booking" : "New Booking"}
                subtitle={`Step ${step + 1} of ${FORM_STEPS.length}: ${FORM_STEPS[step]}`}
                badgeLabel="BOOKING"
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
                        <FormSectionHeader title={isRentalMode ? "Tenant Lead & Mandate Context" : "Client Context"} icon="person-outline" color="#2563EB" />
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
                        {isRentalMode && !id && liveMandates.length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                                <Text style={[styles.label, { color: ft.mutedText }]}>PREFILL FROM LIVE RENTAL MANDATE (OPTIONAL)</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                                    {liveMandates.slice(0, 15).map((m: any) => {
                                        const propObj = m.propertyId || {};
                                        const mPropId = extractId(propObj);
                                        const selected = mPropId && formData.property === mPropId;
                                        const rentVal = Number(m.expectedRent ?? m.expectedMonthlyRent ?? propObj?.rentPrice?.value ?? 0);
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
                                                    leaseDurationMonths: String(m.minimumLeaseMonths || 11),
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
                            <TextInput style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.applicationNo} onChangeText={t => setFormData({ ...formData, applicationNo: t })} placeholder="App No." placeholderTextColor={ft.mutedText} />
                            <TextInput style={[styles.input, { flex: 1, backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.bookingDate} onChangeText={t => setFormData({ ...formData, bookingDate: t })} placeholder="YYYY-MM-DD" placeholderTextColor={ft.mutedText} />
                        </View>
                    </FormCard>
                )}

                {step === 1 && (
                    <FormCard>
                        <FormSectionHeader title="Property Selection" icon="business-outline" color="#7C3AED" />
                        <Text style={[styles.label, { color: ft.mutedText }]}>SELECT PROJECT</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                            {projects.map(p => {
                                const selected = formData.project === p._id;
                                return (
                                    <TouchableOpacity
                                        key={p._id}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                        ]}
                                        onPress={() => setFormData({ ...formData, project: p._id, property: "" })}
                                    >
                                        <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{p.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 18 }]}>SELECT UNIT</Text>
                        {units.length === 0 ? <Text style={{ color: ft.mutedText, fontStyle: 'italic' }}>Select project first...</Text> : (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                                {units.slice(0, 50).map(u => {
                                    const selected = formData.property === u._id;
                                    return (
                                        <TouchableOpacity
                                            key={u._id}
                                            style={[
                                                styles.chip,
                                                { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                            ]}
                                            onPress={() => setFormData({ ...formData, property: u._id, unitNumber: u.unitNo || u.unitNumber })}
                                        >
                                            <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{u.unitNo || u.unitNumber}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}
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
                                    {["Pending", "Booked", "Agreement"].map(st => {
                                        const selected = formData.status === st;
                                        return (
                                            <TouchableOpacity
                                                key={st}
                                                style={[styles.tab, { backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]}
                                                onPress={() => setFormData({ ...formData, status: st })}
                                            >
                                                <Text style={[styles.tabTxt, { color: selected ? "#fff" : ft.secondaryText }]}>{st}</Text>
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
                        <FormSectionHeader title={isRentalMode ? "Rental Lease Financials" : "Financials"} icon="wallet-outline" color="#10B981" />
                        {isRentalMode ? (
                            <>
                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>LEASE START DATE</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} value={formData.leaseStartDate} onChangeText={t => setFormData({ ...formData, leaseStartDate: t })} placeholder="YYYY-MM-DD" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>DURATION (MONTHS)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.leaseDurationMonths} onChangeText={t => setFormData({ ...formData, leaseDurationMonths: t })} placeholder="11" placeholderTextColor={ft.mutedText} />
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>MONTHLY RENT (₹)</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.monthlyRent} onChangeText={t => setFormData({ ...formData, monthlyRent: t })} placeholder="₹ 35000" placeholderTextColor={ft.mutedText} />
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
                            </>
                        ) : (
                            <>
                                <Text style={[styles.label, { color: ft.mutedText }]}>TOTAL DEAL VALUE</Text>
                                <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.totalDealAmount} onChangeText={t => setFormData({ ...formData, totalDealAmount: t })} placeholder="₹ 0.00" placeholderTextColor={ft.mutedText} />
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
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>PART PAYMENT</Text>
                                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.partPaymentAmount} onChangeText={t => setFormData({ ...formData, partPaymentAmount: t })} placeholder="₹ 0" placeholderTextColor={ft.mutedText} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.label, { color: ft.mutedText }]}>FINAL DUE DATE</Text>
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
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>OWNER BROKERAGE (₹)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.ownerBrokerageAmount} onChangeText={t => setFormData({ ...formData, ownerBrokerageAmount: t })} placeholder="e.g. 15000" placeholderTextColor={ft.mutedText} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.label, { color: ft.mutedText }]}>TENANT BROKERAGE (₹)</Text>
                                    <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.tenantBrokerageAmount} onChangeText={t => setFormData({ ...formData, tenantBrokerageAmount: t })} placeholder="e.g. 15000" placeholderTextColor={ft.mutedText} />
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
                            <Text style={{ fontSize: 11, fontWeight: '700', color: ft.mutedText }}>TOTAL EXPECTED COMMISSION</Text>
                            <Text style={{ fontSize: 18, fontWeight: '900', color: ft.accentBlue, marginTop: 4 }}>₹{comms.total.toLocaleString('en-IN')}</Text>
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
                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 16 }]}>EXECUTIVE INCENTIVE (%)</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.executiveIncentivePercent} onChangeText={t => setFormData({ ...formData, executiveIncentivePercent: t })} placeholder="e.g. 10" placeholderTextColor={ft.mutedText} />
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
                                { label: "Client", value: contactFullName(contacts.find(c => c._id === formData.lead)) || formData.lead || "Not selected" },
                                { label: "Type / Stage", value: `${formData.type} • ${formData.status}` },
                                { label: "Project", value: projects.find(p => p._id === formData.project)?.name || "Not selected" },
                                { label: "Unit No", value: formData.unitNumber || "Not specified" },
                                { label: "Total Deal Value", value: formData.totalDealAmount ? `₹${Number(formData.totalDealAmount).toLocaleString('en-IN')}` : "—" },
                                { label: "Token Amount", value: formData.tokenAmount ? `₹${Number(formData.tokenAmount).toLocaleString('en-IN')}` : "—" },
                                { label: "Total Commission", value: `₹${comms.total.toLocaleString('en-IN')}` },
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
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingBottom: 15, borderBottomWidth: 1 },
    headerTitle: { fontSize: 16, fontWeight: "900", letterSpacing: 1 },
    backBtn: { padding: 5 },
    saveBtn: { fontWeight: "900" },
    stepBar: { flexDirection: "row", paddingTop: 10, paddingBottom: 4, justifyContent: "space-between", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 12, paddingHorizontal: 8 },
    stepItem: { alignItems: "center", flex: 1 },
    stepDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.22)", marginBottom: 4 },
    stepDotActive: { backgroundColor: "#60A5FA" },
    stepLabel: { fontSize: 9, fontWeight: "700", textTransform: "uppercase", color: "rgba(226,232,240,0.65)" },
    stepLabelActive: { color: "#FFFFFF", fontWeight: "900" },
    scroll: { padding: 16, paddingBottom: 110 },
    section: { marginBottom: 16, backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#E2E8F0" },
    sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 0.8, marginBottom: 14 },
    label: { fontSize: 10, fontWeight: "800", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 },
    input: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, fontSize: 14, fontWeight: "700" },
    chipRow: { flexDirection: "row", marginBottom: 10 },
    chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, marginRight: 8, borderColor: "#E2E8F0" },
    chipTxt: { fontSize: 12, fontWeight: "700" },
    tabRow: { flexDirection: "row", gap: 10 },
    tab: { flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: "center" },
    tabTxt: { fontWeight: "800", fontSize: 12 },
    footer: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, paddingBottom: 24, flexDirection: "row", borderTopWidth: 1 },
    navBtn: { paddingVertical: 14, paddingHorizontal: 22, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
    navBtnTxt: { fontWeight: "800", fontSize: 14 }
});
