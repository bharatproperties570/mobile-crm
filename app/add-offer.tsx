import React, { useState, useEffect } from "react";
import {
    View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
    ActivityIndicator, Alert, SafeAreaView, Platform, Dimensions
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import api from "@/services/api";
import { addDealOffer } from "@/services/deals.service";
import { useTheme } from "@/context/ThemeContext";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

export default function AddOffer() {
    const ft = useFormTheme();
    const { theme } = useTheme();
    const isDark = ft.isDark;
    const router = useRouter();
    const { dealId } = useLocalSearchParams<{ dealId: string }>();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [deal, setDeal] = useState<any>(null);
    const [matchingLeads, setMatchingLeads] = useState<any[]>([]);
    
    const [formData, setFormData] = useState({
        leadId: "",
        leadName: "",
        amount: "",
        counterAmount: "",
        status: "Active",
        conditions: ""
    });

    const [searchText, setSearchText] = useState("");
    const [searchingLeads, setSearchingLeads] = useState(false);
    const [allLeads, setAllLeads] = useState<any[]>([]);
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        const fetchData = async () => {
            if (!dealId) {
                setLoading(false);
                return;
            }
            try {
                const [dealRes, matchRes] = await Promise.all([
                    api.get(`/deals/${dealId}`),
                    api.get(`/leads/match`, { params: { dealId } })
                ]);

                if (dealRes.data) {
                    const d = dealRes.data.data || dealRes.data;
                    setDeal(d);
                    
                    // Pre-select Associated Contact
                    const contact = d.associatedContact || d.partyStructure?.buyer;
                    if (contact) {
                        setFormData(prev => ({ 
                            ...prev, 
                            leadId: contact._id || contact.id,
                            leadName: contact.fullName || contact.name || "Associated Party"
                        }));
                    }
                }
                
                if (matchRes.data && matchRes.data.success) {
                    const matched = matchRes.data.matchingLeads || matchRes.data.data || [];
                    setMatchingLeads(Array.isArray(matched) ? matched : []);
                }
            } catch (error) {
                console.error("Error fetching offer context:", error);
                // Silence alert to avoid blocking splash screen if this is called early
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [dealId]);

    const handleSearchLeads = async () => {
        if (searchText.length < 3) {
            Alert.alert("Input Needed", "Please enter at least 3 characters to search.");
            return;
        }
        setSearchingLeads(true);
        try {
            const res = await api.get("/leads", { params: { search: searchText, limit: 15 } });
            const data = res.data.records || res.data.data?.records || res.data.data || [];
            setAllLeads(Array.isArray(data) ? data : []);
            setShowAll(true);
        } catch (e) {
            Alert.alert("Search Error", "Could not fetch leads list.");
        } finally {
            setSearchingLeads(false);
        }
    };

    const handleSave = async () => {
        if (!formData.leadId || !formData.amount) {
            Alert.alert("Required", "Please select a prospect and enter an offer amount.");
            return;
        }

        if (!deal) {
            Alert.alert("Error", "Deal data not fully loaded yet.");
            return;
        }

        setSaving(true);
        try {
            const offerBy = formData.leadName || "Prospect";
            const round = (deal.negotiationRounds || []).length + 1;
            const amountNum = Number(formData.amount);
            const counterNum = formData.counterAmount ? Number(formData.counterAmount) : 0;

            // Atomically record in BOTH deal.offerHistory and deal.negotiationRounds via dedicated offer endpoint
            const offerRes = await addDealOffer(String(dealId), {
                round,
                date: new Date().toISOString(),
                offerBy,
                amount: amountNum,
                counterAmount: counterNum,
                status: formData.status,
                conditions: formData.conditions,
                note: formData.conditions,
            });

            if (offerRes?.success) {
                const nextStage = deal.stage === 'Closed' || deal.stage === 'Lost' ? deal.stage : 'Negotiation';
                if (deal.stage !== nextStage) {
                    await api.put(`/deals/${dealId}`, { stage: nextStage }).catch(() => {});
                }
                Alert.alert("Success", "Offer recorded and deal updated.");
                router.back();
            } else {
                throw new Error(offerRes?.error || "Failed to save offer");
            }
        } catch (error: any) {
            console.error("[CRITICAL] Offer Save Error:", error.response?.data || error.message);
            const serverError = error.response?.data?.error || error.response?.data?.message || error.message;
            Alert.alert("Save Failed", serverError);
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <View style={[styles.loadingContainer, { backgroundColor: ft.pageBg }]}>
                <ActivityIndicator size="large" color={ft.accentBlueSolid} />
            </View>
        );
    }

    const displayLeads = showAll ? allLeads : matchingLeads;

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Register Offer"
                subtitle={deal?.projectName || "Deal Negotiation"}
                badgeLabel="OFFER"
                onBack={() => router.back()}
                rightActionLabel="SAVE"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                {/* Visual Header */}
                <FormCard style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <View style={[styles.iconCircle, { backgroundColor: ft.accentSoft }]}>
                        <Ionicons name="briefcase-outline" size={24} color={ft.accentBlue} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.dealName, { color: ft.primaryText }]}>{deal?.unitNo || "Unit"} • {deal?.projectName || "Direct Deal"}</Text>
                        <Text style={[styles.dealBudget, { color: ft.secondaryText }]}>Expectation: ₹{Number(deal?.price || 0).toLocaleString('en-IN')}</Text>
                    </View>
                </FormCard>

                {/* Lead Selection */}
                <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: ft.secondaryText }]}>{showAll ? "SEARCH RESULTS" : "BEST MATCHES"}</Text>
                    {!!(!showAll && matchingLeads.length > 0) && <Ionicons name="sparkles" size={14} color="#FBBF24" />}
                </View>

                {/* Unified Search Bar */}
                <View style={[styles.searchBox, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                    <TextInput
                        placeholder="Search another prospect..."
                        placeholderTextColor={ft.mutedText}
                        style={[styles.searchInput, { color: ft.primaryText }]}
                        value={searchText}
                        onChangeText={setSearchText}
                        onSubmitEditing={handleSearchLeads}
                    />
                    <TouchableOpacity onPress={handleSearchLeads} disabled={searchingLeads}>
                        {searchingLeads ? (
                            <ActivityIndicator size="small" color={ft.accentBlue} />
                        ) : (
                            <Ionicons name="search" size={20} color={ft.accentBlue} />
                        )}
                    </TouchableOpacity>
                </View>

                <View style={styles.leadsGrid}>
                    {displayLeads.length === 0 && !formData.leadId ? (
                        <View style={[styles.emptyBox, { borderColor: ft.cardBorder, borderStyle: 'dotted' }]}>
                            <Text style={{ color: ft.secondaryText, textAlign: 'center' }}>
                                {showAll ? "No results found for search." : "No automatic matches found. Use search to find a prospect."}
                            </Text>
                        </View>
                    ) : (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 10 }}>
                            {displayLeads.map((m: any) => (
                                <TouchableOpacity
                                    key={m._id}
                                    style={[
                                        styles.leadCard,
                                        { backgroundColor: ft.cardBg, borderColor: ft.cardBorder },
                                        formData.leadId === m._id && { borderColor: ft.accentBlueSolid, backgroundColor: ft.accentSoft }
                                    ]}
                                    onPress={() => setFormData({ 
                                        ...formData, 
                                        leadId: m._id, 
                                        leadName: m.fullName || m.name || `${m.firstName || m.name} ${m.lastName || ""}` 
                                    })}
                                >
                                    <View style={[styles.avatar, { backgroundColor: ft.accentSoft }]}>
                                        <Text style={[styles.avatarText, { color: ft.accentBlue }]}>{(m.firstName?.[0] || m.fullName?.[0] || m.name?.[0] || 'U').toUpperCase()}</Text>
                                    </View>
                                    <Text style={[styles.leadLabel, { color: ft.primaryText }]} numberOfLines={1}>
                                         {m.fullName || `${m.firstName || ""} ${m.lastName || ""}`.trim() || m.name || "Lead"}
                                    </Text>
                                    <View style={[styles.scoreTag, { backgroundColor: m.score > 80 ? '#def7ec' : '#fef3c7' }]}>
                                        <Text style={[styles.scoreText, { color: m.score > 80 ? '#03543f' : '#92400e' }]}>{m.score || 0}%</Text>
                                    </View>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    )}
                    
                    {!!formData.leadId && (
                         <View style={[styles.selectedIndicator, { backgroundColor: ft.accentBlueSolid }]}>
                             <Text style={styles.selectedIndicatorText}>Selected: {formData.leadName}</Text>
                             <TouchableOpacity onPress={() => setFormData({...formData, leadId: "", leadName: ""})}>
                                 <Ionicons name="close-circle" size={18} color="#fff" />
                             </TouchableOpacity>
                         </View>
                    )}
                </View>

                {/* Financials */}
                <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: ft.secondaryText }]}>FINANCIAL TERMS</Text>
                    <Ionicons name="cash-outline" size={14} color={ft.secondaryText} />
                </View>

                <View style={styles.inputContainer}>
                    <View style={styles.inputBox}>
                        <Text style={[styles.inputLabel, { color: ft.secondaryText }]}>Buyer Offer (₹)</Text>
                        <TextInput
                            style={[styles.premiumInput, { color: ft.primaryText, backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]}
                            value={formData.amount}
                            onChangeText={(v) => setFormData({ ...formData, amount: v })}
                            keyboardType="numeric"
                            placeholder="0.00"
                            placeholderTextColor={ft.mutedText}
                        />
                    </View>

                    <View style={styles.inputBox}>
                        <Text style={[styles.inputLabel, { color: ft.secondaryText }]}>Counter Expectation (₹)</Text>
                        <TextInput
                            style={[styles.premiumInput, { color: ft.primaryText, backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]}
                            value={formData.counterAmount}
                            onChangeText={(v) => setFormData({ ...formData, counterAmount: v })}
                            keyboardType="numeric"
                            placeholder="Optional"
                            placeholderTextColor={ft.mutedText}
                        />
                    </View>
                </View>

                {/* Status Selection */}
                <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: ft.secondaryText }]}>OFFER DISPOSITION</Text>
                </View>
                <View style={styles.chipsRow}>
                    {["Active", "Pending", "Accepted", "Rejected"].map(s => (
                        <TouchableOpacity 
                            key={s} 
                            onPress={() => setFormData({ ...formData, status: s })}
                            style={[
                                styles.chip, 
                                { backgroundColor: ft.cardBg, borderColor: ft.cardBorder },
                                formData.status === s && { backgroundColor: ft.accentBlueSolid, borderColor: ft.accentBlueSolid }
                            ]}
                        >
                            <Text style={[styles.chipText, { color: ft.secondaryText }, formData.status === s && { color: '#fff' }]}>{s}</Text>
                        </TouchableOpacity>
                    ))}
                </View>

                {/* Notes */}
                <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: ft.secondaryText }]}>NEGOTIATION NOTES</Text>
                </View>
                <TextInput
                    style={[styles.textArea, { backgroundColor: ft.cardBg, color: ft.primaryText, borderColor: ft.cardBorder }]}
                    value={formData.conditions}
                    onChangeText={(v) => setFormData({ ...formData, conditions: v })}
                    multiline
                    placeholder="Describe contingencies, payment terms, or reasons for counter..."
                    placeholderTextColor={ft.mutedText}
                />

                <View style={{ height: 40 }} />
            </ScrollView>

            <FormStickyFooter
                primaryLabel="Confirm Negotiated Offer"
                onPrimaryPress={handleSave}
                primaryLoading={saving}
                primaryDisabled={!formData.leadId}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { height: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, borderBottomWidth: 1 },
    backBtn: { width: 40, height: 40, justifyContent: 'center' },
    headerTitle: { fontSize: 18, fontWeight: '900', letterSpacing: -0.5 },
    saveText: { fontSize: 14, fontWeight: '800' },
    scrollContent: { padding: 16 },
    
    dealBranding: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
    iconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
    dealName: { fontSize: 15, fontWeight: '800' },
    dealBudget: { fontSize: 12, fontWeight: '600', marginTop: 2 },

    sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, marginTop: 12 },
    sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },

    searchBox: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 48, borderRadius: 12, borderWidth: 1, marginBottom: 14 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600' },

    leadsGrid: { marginBottom: 20 },
    leadCard: { width: 100, padding: 12, borderRadius: 16, borderWidth: 1, alignItems: 'center', gap: 6 },
    avatar: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
    avatarText: { fontSize: 15, fontWeight: '900' },
    leadLabel: { fontSize: 12, fontWeight: '800', textAlign: 'center' },
    scoreTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
    scoreText: { fontSize: 10, fontWeight: '900' },
    emptyBox: { padding: 18, borderRadius: 16, borderWidth: 1 },
    
    selectedIndicator: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 12, marginTop: 10 },
    selectedIndicatorText: { color: '#fff', fontSize: 12, fontWeight: '700' },

    inputContainer: { gap: 14, marginBottom: 20 },
    inputBox: { gap: 6 },
    inputLabel: { fontSize: 12, fontWeight: '700' },
    premiumInput: { height: 50, borderRadius: 12, paddingHorizontal: 16, fontSize: 16, fontWeight: '800', borderWidth: 1, borderColor: '#E2E8F0' },

    chipsRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
    chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1 },
    chipText: { fontSize: 13, fontWeight: '800' },

    textArea: { padding: 14, borderRadius: 12, borderWidth: 1, height: 110, textAlignVertical: 'top', fontSize: 14, fontWeight: '600' },

    footerBtn: { position: 'absolute', bottom: 24, left: 16, right: 16, height: 54, borderRadius: 14, justifyContent: 'center', alignItems: 'center', elevation: 6, shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
    footerBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' }
});
