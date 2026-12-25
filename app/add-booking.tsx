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
import { leadName } from "../services/leads.service";
import { extractList } from "../services/api.helpers";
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
        isPartPaymentEnabled: false,
        partPayments: [{ amount: "", date: "" }],
        salesAgent: "",
        executiveIncentivePercent: "",
        executiveIncentiveAmount: 0,
        isChannelPartnerEnabled: false,
        channelPartner: "",
        partnerSide: "Buyer Side",
        sellerBrokeragePercent: "",
        buyerBrokeragePercent: "",
        remarks: "",
    });

    const [leads, setLeads] = useState<any[]>([]);
    const [deals, setDeals] = useState<any[]>([]);
    const [units, setUnits] = useState<any[]>([]);
    const [contacts, setContacts] = useState<any[]>([]);

    useEffect(() => {
        const init = async () => {
            try {
                const [lRes, dRes, cRes, bRes] = await Promise.all([
                    api.get('/leads?limit=200').catch(() => ({ data: [] })),
                    api.get('/deals?limit=100').catch(() => ({ data: [] })),
                    api.get('/contacts?limit=200').catch(() => ({ data: [] })),
                    id ? getBookingById(id).catch(() => null) : Promise.resolve(null),
                ]);

                setLeads(extractList(lRes));
                setDeals(extractList(dRes));
                setContacts(extractList(cRes));

                if (bRes) {
                    const b = bRes.data || bRes;
                    setFormData((prev: any) => ({
                        ...prev,
                        ...b,
                        partPayments: Array.isArray(b.partPayments) ? b.partPayments : [{ amount: "", date: "" }],
                        totalDealAmount: String(b.totalDealAmount || ""),
                        tokenAmount: String(b.tokenAmount || ""),
                        agreementAmount: String(b.agreementAmount || ""),
                        sellerBrokeragePercent: String(b.sellerBrokeragePercent || ""),
                        buyerBrokeragePercent: String(b.buyerBrokeragePercent || ""),
                        executiveIncentivePercent: String(b.executiveIncentivePercent || ""),
                    }));
                } else if (dealId) {
                    const d = extractList(dRes).find((x: any) => x._id === dealId);
                    if (d) {
                        setFormData((prev: any) => ({
                            ...prev,
                            deal: d._id,
                            project: d.projectId?._id || d.projectId || "",
                            property: d.inventoryId?._id || d.inventoryId || "",
                            lead: d.partyStructure?.buyer?._id || d.partyStructure?.buyer || prev.lead,
                            totalDealAmount: String(d.price || d.amount || ""),
                        }));
                    }
                }
            } catch (e) {
                console.warn("Init load failed", e);
            } finally {
                setLoading(false);
            }
        };
        init();
    }, [id, dealId]);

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

    const comms = useMemo(() => {
        const total = parseFloat(formData.totalDealAmount) || 0;
        const sP = parseFloat(formData.sellerBrokeragePercent) || 0;
        const bP = parseFloat(formData.buyerBrokeragePercent) || 0;
        const sAmt = (total * sP) / 100;
        const bAmt = (total * bP) / 100;
        return { sAmt, bAmt, total: sAmt + bAmt };
    }, [formData.totalDealAmount, formData.sellerBrokeragePercent, formData.buyerBrokeragePercent]);

    const handleSave = async () => {
        if (!formData.lead || !formData.project) {
            Alert.alert("Error", "Client and Project are required.");
            return;
        }
        setIsSaving(true);
        try {
            const payload = { ...formData, sellerBrokerageAmount: comms.sAmt, buyerBrokerageAmount: comms.bAmt };
            const res = id ? await updateBooking(id, payload) : await addBooking(payload);
            if (res) {
                Alert.alert("Success", "Booking synchronized.");
                router.back();
            }
        } catch (e) {
            Alert.alert("Error", "Synchronization failed.");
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
                        <FormSectionHeader title="Client Context" icon="person-outline" color="#2563EB" />
                        <Text style={[styles.label, { color: ft.mutedText }]}>SELECT CLIENT (LEAD)</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                            {leads.slice(0, 15).map(l => {
                                const selected = formData.lead === l._id;
                                return (
                                    <TouchableOpacity
                                        key={l._id}
                                        style={[
                                            styles.chip,
                                            { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlue : ft.cardBorder },
                                        ]}
                                        onPress={() => setFormData({ ...formData, lead: l._id })}
                                    >
                                        <Text style={[styles.chipTxt, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{leadName(l)}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 18 }]}>BOOKING TYPE</Text>
                        <View style={styles.tabRow}>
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
                                {units.slice(0, 20).map(u => {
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
                    </FormCard>
                )}

                {step === 2 && (
                    <FormCard>
                        <FormSectionHeader title="Financials" icon="wallet-outline" color="#10B981" />
                        <Text style={[styles.label, { color: ft.mutedText }]}>TOTAL DEAL VALUE</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.totalDealAmount} onChangeText={t => setFormData({ ...formData, totalDealAmount: t })} placeholder="₹ 0.00" placeholderTextColor={ft.mutedText} />
                        <Text style={[styles.label, { color: ft.mutedText, marginTop: 18 }]}>TOKEN AMOUNT</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder, color: ft.primaryText }]} keyboardType="numeric" value={formData.tokenAmount} onChangeText={t => setFormData({ ...formData, tokenAmount: t })} placeholder="₹ 0.00" placeholderTextColor={ft.mutedText} />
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
