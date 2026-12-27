import React, { useState, useEffect, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    TextInput, ActivityIndicator, Alert, StatusBar
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { getLeadById, updateLead } from "@/services/leads.service";
import { addActivity } from "@/services/activities.service";
import { createIdempotencyKey } from "@/services/offlineQueue.service";
import { updateLeadStage } from "@/services/stageEngine.service";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormCard, FormSectionHeader, FormStepBar, FormStickyFooter, useFormTheme } from "@/components/form/FormPrimitives";

export default function ReviveLeadScreen() {
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const params = useLocalSearchParams();
    const id = params.id as string;
    const ft = useFormTheme();
    const { theme } = useTheme();
    const { propertyConfig, getLookupsByType } = useLookup();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [step, setStep] = useState(1);
    const [lead, setLead] = useState<any>(null);
    const reviveActivityKeyRef = useRef<string | null>(null);

    const [formData, setFormData] = useState({
        description: "",
        requirement: "Buy",
        propertyType: [] as string[],
        subType: [] as string[],
        unitType: [] as string[],
        budgetMin: "",
        budgetMax: "",
        locCity: "",
        locArea: "",
        projectName: [] as string[],
        facing: [] as string[],
        direction: [] as string[]
    });

    const requirements = getLookupsByType("Requirement");
    const categories = getLookupsByType("Category");
    const subCategories = getLookupsByType("SubCategory");
    const unitTypes = getLookupsByType("UnitType");
    const facings = getLookupsByType("Facing");
    const directions = getLookupsByType("Direction");

    useEffect(() => {
        if (id) fetchLead();
    }, [id]);

    const fetchLead = async () => {
        try {
            const res = await getLeadById(id);
            const data = res?.data ?? res;
            setLead(data);
            
            const rid = data.requirement?._id || data.requirement || "";
            const pts = Array.isArray(data.propertyType) ? data.propertyType.map((x: any) => x?._id || x) : [];
            const sts = Array.isArray(data.subType) ? data.subType.map((x: any) => x?._id || x) : [];
            const uts = Array.isArray(data.unitType) ? data.unitType.map((x: any) => x?._id || x) : [];
            const fcs = Array.isArray(data.facing) ? data.facing.map((x: any) => x?._id || x) : [];
            const drs = Array.isArray(data.direction) ? data.direction.map((x: any) => x?._id || x) : [];

            setFormData(prev => ({
                ...prev,
                requirement: rid || "Buy",
                budgetMin: data.budgetMin ? String(data.budgetMin) : "",
                budgetMax: data.budgetMax ? String(data.budgetMax) : "",
                locCity: data.locCity || "",
                locArea: data.locArea || "",
                propertyType: pts,
                subType: sts,
                unitType: uts,
                projectName: Array.isArray(data.projectName) ? data.projectName : [],
                facing: fcs,
                direction: drs,
            }));
        } catch (error) {
            Alert.alert("Error", "Failed to load lead data");
        } finally {
            setLoading(false);
        }
    };

    const handleRevive = async () => {
        if (!formData.description.trim()) {
            Alert.alert("Required", "Please provide revival notes.");
            return;
        }
        setSaving(true);
        try {
            // 1. Transition stage out of Terminal State FIRST so PUT /leads/:id is authorized
            const stageRes = await updateLeadStage(id, "Prospect", {
                activityType: "Call",
                outcome: "Interested",
                reason: formData.description.trim(),
                triggeredBy: "activity"
            });
            if (stageRes?.success === false) {
                throw new Error(stageRes?.error || "Could not transition lead stage to Prospect.");
            }

            // 2. Update lead requirements (never overwrite Lead.description with revival call note)
            const leadUpdates: Record<string, any> = {
                requirement: formData.requirement || undefined,
                propertyType: formData.propertyType,
                subType: formData.subType,
                unitType: formData.unitType,
                budgetMin: formData.budgetMin ? Number(formData.budgetMin) : undefined,
                budgetMax: formData.budgetMax ? Number(formData.budgetMax) : undefined,
                locCity: formData.locCity || undefined,
                locArea: formData.locArea || undefined,
                projectName: formData.projectName,
                facing: formData.facing,
                direction: formData.direction,
            };
            await updateLead(id, leadUpdates as any);

            // 3. Log completed re-engagement activity
            const activityPayload = {
                type: "Call",
                subject: "Lead Revival Call",
                entityId: id,
                entityType: "Lead",
                dueDate: new Date().toISOString().split('T')[0],
                dueTime: new Date().toTimeString().slice(0, 5),
                priority: "High",
                status: "Completed",
                description: `[Mobile Revival] ${formData.description.trim()}`,
                details: {
                    purpose: "Revival / Re-engagement",
                    callOutcome: "Connected",
                    direction: "Outgoing Call",
                }
            };
            if (!reviveActivityKeyRef.current) {
                reviveActivityKeyRef.current = createIdempotencyKey('revive_act');
            }
            await addActivity(activityPayload, { idempotencyKey: reviveActivityKeyRef.current });
            reviveActivityKeyRef.current = null;
            Alert.alert("Success", "Lead revived!", [{ text: "OK", onPress: () => router.push(`/lead-detail?id=${id}`) }]);
        } catch (error: any) {
            Alert.alert("Error", error?.response?.data?.message || error?.message || "Revival failed");
        } finally {
            setSaving(false);
        }
    };

    const renderStepContent = () => {
        if (step === 1) {
            return (
                <FormCard>
                    <FormSectionHeader title="Re-Engagement Notes" icon="call-outline" color="#2563EB" />
                    <View style={[styles.infoBox, { backgroundColor: ft.accentSoft, borderColor: ft.accentBorder }]}>
                        <Ionicons name="information-circle" size={20} color={ft.accentBlue} />
                        <Text style={[styles.infoText, { color: ft.primaryText }]}>Summarize the re-engagement call to proceed.</Text>
                    </View>
                    <Text style={[styles.label, { color: ft.secondaryText }]}>Notes</Text>
                    <TextInput
                        style={[styles.textArea, { backgroundColor: ft.inputBg, color: ft.primaryText, borderColor: ft.cardBorder }]}
                        multiline
                        placeholder="Call summary..."
                        placeholderTextColor={ft.mutedText}
                        value={formData.description}
                        onChangeText={(val) => setFormData(p => ({ ...p, description: val }))}
                    />
                </FormCard>
            );
        }

        return (
            <FormCard>
                <FormSectionHeader title="Update Requirements" icon="options-outline" color="#7C3AED" />
                <Text style={[styles.label, { color: ft.secondaryText }]}>Intent</Text>
                <View style={styles.chipRow}>
                    {requirements.map(it => {
                        const selected = formData.requirement === it._id;
                        return (
                            <TouchableOpacity
                                key={it._id}
                                style={[
                                    styles.chip,
                                    {
                                        backgroundColor: selected ? ft.accentSoft : ft.subBoxBg,
                                        borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                    },
                                ]}
                                onPress={() => setFormData(p => ({ ...p, requirement: it._id }))}
                            >
                                <Text style={[styles.chipText, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{it.lookup_value}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
                {categories.length > 0 && (
                    <>
                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 14 }]}>Property Category</Text>
                        <View style={styles.chipRow}>
                            {categories.map(it => {
                                const selected = formData.propertyType.includes(it._id);
                                return (
                                    <TouchableOpacity
                                        key={it._id}
                                        style={[styles.chip, { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]}
                                        onPress={() => setFormData(p => ({
                                            ...p,
                                            propertyType: selected ? p.propertyType.filter(x => x !== it._id) : [...p.propertyType, it._id]
                                        }))}
                                    >
                                        <Text style={[styles.chipText, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{it.lookup_value}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </>
                )}
                {subCategories.length > 0 && (
                    <>
                        <Text style={[styles.label, { color: ft.secondaryText, marginTop: 14 }]}>Property Type</Text>
                        <View style={styles.chipRow}>
                            {subCategories.map(it => {
                                const selected = formData.subType.includes(it._id);
                                return (
                                    <TouchableOpacity
                                        key={it._id}
                                        style={[styles.chip, { backgroundColor: selected ? ft.accentSoft : ft.subBoxBg, borderColor: selected ? ft.accentBlueSolid : ft.cardBorder }]}
                                        onPress={() => setFormData(p => ({
                                            ...p,
                                            subType: selected ? p.subType.filter(x => x !== it._id) : [...p.subType, it._id]
                                        }))}
                                    >
                                        <Text style={[styles.chipText, { color: selected ? ft.accentBlue : ft.secondaryText }]}>{it.lookup_value}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </>
                )}
                <View style={[styles.row, { marginTop: 14 }]}>
                    <View style={styles.flex1}>
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Min Budget</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, color: ft.primaryText, borderColor: ft.cardBorder }]} keyboardType="numeric" value={formData.budgetMin} onChangeText={v => setFormData(p => ({ ...p, budgetMin: v }))} />
                    </View>
                    <View style={[styles.flex1, { marginLeft: 10 }]}>
                        <Text style={[styles.label, { color: ft.secondaryText }]}>Max Budget</Text>
                        <TextInput style={[styles.input, { backgroundColor: ft.inputBg, color: ft.primaryText, borderColor: ft.cardBorder }]} keyboardType="numeric" value={formData.budgetMax} onChangeText={v => setFormData(p => ({ ...p, budgetMax: v }))} />
                    </View>
                </View>
            </FormCard>
        );
    };

    // ── Active UI ──────────────────────────────────────────────────────────
    if (loading) return <View style={[styles.center, { backgroundColor: ft.pageBg }]}><ActivityIndicator size="large" color={ft.accentBlue} /></View>;

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />
            <FormHeroHeader
                title="Revive Lead"
                subtitle={`Step ${step} of 2`}
                badgeLabel="REVIVE"
                onBack={() => router.back()}
                rightActionLabel={step === 1 ? "Next" : "Finish"}
                onRightAction={() => step === 1 ? setStep(2) : handleRevive()}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />
            <FormStepBar
                steps={["Call Notes", "Requirements"]}
                currentStep={step - 1}
                onStepPress={(i) => setStep(i + 1)}
            />

            <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 }]}>
                {renderStepContent()}
            </ScrollView>

            <FormStickyFooter
                primaryLabel={step === 1 ? "Continue" : "Finish & Revive"}
                onPrimaryPress={() => step === 1 ? setStep(2) : handleRevive()}
                primaryLoading={saving}
                primaryDisabled={saving}
                primaryIcon={step === 1 ? "arrow-forward" : "checkmark-circle"}
                secondaryLabel={step === 2 ? "Back" : undefined}
                onSecondaryPress={step === 2 ? () => setStep(1) : undefined}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    header: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
    backBtn: { width: 40, height: 40, justifyContent: 'center' },
    headerTitleContainer: { flex: 1 },
    headerTitle: { fontSize: 18, fontWeight: '900' },
    headerSub: { fontSize: 12, fontWeight: '600' },
    nextBtn: { fontSize: 16, fontWeight: '800' },
    scrollContent: { padding: 20 },
    section: { gap: 16 },
    sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 8 },
    infoBox: { flexDirection: 'row', padding: 16, borderRadius: 16, borderWidth: 1, gap: 12, marginBottom: 8 },
    infoText: { flex: 1, fontSize: 13, lineHeight: 18 },
    label: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
    textArea: { borderRadius: 12, borderWidth: 1, padding: 12, fontSize: 15, height: 120, textAlignVertical: 'top' },
    input: { borderRadius: 12, borderWidth: 1, padding: 12, fontSize: 15, height: 48 },
    row: { flexDirection: 'row' },
    flex1: { flex: 1 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
    chipText: { fontSize: 13, fontWeight: '700' },
});
