import React, { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    ActivityIndicator, Alert, Animated, Switch
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import api from '@/services/api';
import { getDealById } from '@/services/deals.service';
import { getMatchingLeads } from '@/services/leads.service';
import { getCompanyGroups, type CompanyGroup } from '@/services/companyGroups.service';
import * as Haptics from 'expo-haptics';
import FormHeroHeader from '@/components/form/FormHeroHeader';
import { FormCard, FormSectionHeader, FormStickyFooter, useFormTheme } from '@/components/form/FormPrimitives';

export default function MarketingBroadcastScreen() {
    const { dealId } = useLocalSearchParams<{ dealId: string }>();
    const router = useRouter();
    const ft = useFormTheme();
    const isDark = ft.isDark;

    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [deal, setDeal] = useState<any>(null);
    const [groups, setGroups] = useState<CompanyGroup[]>([]);
    const [matchedLeads, setMatchedLeads] = useState<any[]>([]);
    const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
    const [templates, setTemplates] = useState<any[]>([]);
    const [selectedTemplate, setSelectedTemplate] = useState<any>(null);
    const [registry, setRegistry] = useState<any>({});
    const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
    const [channels, setChannels] = useState({ whatsapp: true, email: false, sms: false });

    useEffect(() => {
        const fetchData = async () => {
            try {
                const [dealRes, groupsRes, templatesRes, registryRes, leadsRes] = await Promise.all([
                    getDealById(dealId as string),
                    getCompanyGroups(),
                    api.get('/marketing/whatsapp/templates'),
                    api.get('/marketing/whatsapp/variable-registry').catch(() => ({ data: { data: { "1": "customer_name", "2": "property_list_default" } } })),
                    getMatchingLeads(dealId as string).catch(() => ({ data: [] })),
                ]);
                
                setDeal(dealRes.data.data || dealRes.data || dealRes);
                setGroups(groupsRes.data.data || []);
                const leadsList = Array.isArray(leadsRes?.matchingLeads)
                    ? leadsRes.matchingLeads
                    : Array.isArray(leadsRes?.data)
                    ? leadsRes.data
                    : (Array.isArray(leadsRes) ? leadsRes : []);
                setMatchedLeads(leadsList);
                
                const approved = (templatesRes.data.templates || []).filter((t: any) => t.status === 'APPROVED');
                setTemplates(approved);
                setRegistry(registryRes.data?.data || {});
            } catch (error) {
                console.error("Fetch error:", error);
                Alert.alert("Error", "Could not load broadcast details.");
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [dealId]);

    const toggleGroup = (id: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setSelectedGroups(prev => 
            prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id]
        );
    };

    const handleLaunch = async () => {
        if (selectedGroups.length === 0 && selectedLeadIds.length === 0) {
            Alert.alert("Target Missing", "Please select at least one broker group or matched lead.");
            return;
        }

        const selectedChannels = Object.entries(channels)
            .filter(([_, val]) => val)
            .map(([key]) => key);

        if (selectedChannels.length === 0) {
            Alert.alert("Channel Missing", "Please select at least one channel (WhatsApp/Email/SMS).");
            return;
        }

        if (selectedChannels.includes('whatsapp') && !selectedTemplate && templates.length > 0) {
            Alert.alert("Template Required", "Please select a WhatsApp template before launching.");
            return;
        }

        setSending(true);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

        try {
            const res = await api.post('/marketing/broadcast/bna', {
                dealId,
                groupIds: selectedGroups,
                leadIds: selectedLeadIds,
                channels: selectedChannels,
                templateId: selectedTemplate?.name,
                language: selectedTemplate?.language
            });

            if (res.data.success) {
                Alert.alert(
                    "Success", 
                    `Broadcast launched successfully to ${res.data.dispatchCount} brokers.`,
                    [{ text: "Great", onPress: () => router.canGoBack() ? router.back() : router.replace('/(tabs)/deals') }]
                );
            }
        } catch (error: any) {
            Alert.alert("Broadcast Failed", error.response?.data?.error || "System error during distribution.");
        } finally {
            setSending(false);
        }
    };

    if (loading) return <View style={[styles.center, { backgroundColor: ft.pageBg }]}><ActivityIndicator size="large" color={ft.accentBlue} /></View>;

    const meta = deal?.broadcastMetadata;

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Broadcast Deal"
                subtitle={meta?.title || deal?.unitNo || "Broker Network Distribution"}
                badgeLabel="BNA"
                onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/deals')}
            />

            <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 110 }]}>
                {/* Deal Summary Card */}
                <FormCard>
                    <Text style={[styles.dealTitle, { color: ft.primaryText }]}>{meta?.title || deal?.unitNo}</Text>
                    <Text style={[styles.dealPrice, { color: ft.accentBlue }]}>{meta?.price || 'Price TBA'}</Text>
                    <View style={styles.locRow}>
                        <Ionicons name="location" size={14} color={ft.mutedText} />
                        <Text style={[styles.locText, { color: ft.mutedText }]}>{meta?.location}</Text>
                    </View>
                </FormCard>

                {/* Group Selector */}
                <FormCard>
                    <FormSectionHeader title="Select Broker Groups" icon="people-outline" color="#2563EB" />
                    {groups.length === 0 ? (
                        <Text style={{ color: ft.mutedText, fontStyle: 'italic' }}>No groups found. Create one in Companies tab.</Text>
                    ) : (
                        <View style={styles.groupsContainer}>
                            {groups.map(group => {
                                const selected = selectedGroups.includes(group._id);
                                return (
                                    <TouchableOpacity 
                                        key={group._id}
                                        style={[
                                            styles.groupBtn, 
                                            {
                                                backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg,
                                                borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                            }
                                        ]}
                                        onPress={() => toggleGroup(group._id)}
                                    >
                                        <Ionicons 
                                            name={selected ? "checkbox" : "square-outline"} 
                                            size={20} 
                                            color={selected ? "#fff" : ft.mutedText} 
                                        />
                                        <Text style={[styles.groupName, { color: selected ? "#fff" : ft.primaryText }]}>{group.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}
                </FormCard>

                {/* Matched Leads Selector */}
                {matchedLeads.length > 0 && (
                    <FormCard>
                        <FormSectionHeader title={`Matched Leads (${matchedLeads.length})`} icon="sparkles-outline" color="#10B981" />
                        <View style={styles.groupsContainer}>
                            {matchedLeads.slice(0, 12).map((m: any, idx: number) => {
                                const l = m.lead || m;
                                const lId = String(l._id || idx);
                                const selected = selectedLeadIds.includes(lId);
                                const lName = [l.firstName, l.lastName].filter(Boolean).join(' ') || l.name || 'Prospect';
                                return (
                                    <TouchableOpacity
                                        key={lId}
                                        style={[
                                            styles.groupBtn,
                                            {
                                                backgroundColor: selected ? '#10B981' : ft.subBoxBg,
                                                borderColor: selected ? '#10B981' : ft.cardBorder,
                                            }
                                        ]}
                                        onPress={() => setSelectedLeadIds(prev => prev.includes(lId) ? prev.filter(x => x !== lId) : [...prev, lId])}
                                    >
                                        <Ionicons name={selected ? "checkbox" : "square-outline"} size={20} color={selected ? "#fff" : ft.mutedText} />
                                        <Text style={[styles.groupName, { color: selected ? "#fff" : ft.primaryText }]}>{lName}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </FormCard>
                )}

                {/* Channel Selector */}
                <FormCard>
                    <FormSectionHeader title="Distribution Channels" icon="megaphone-outline" color="#7C3AED" />
                    <View style={[styles.card, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                        <View style={styles.channelRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                <Ionicons name="logo-whatsapp" size={24} color="#128C7E" />
                                <Text style={[styles.channelLabel, { color: ft.primaryText }]}>WhatsApp Business</Text>
                            </View>
                            <Switch 
                                value={channels.whatsapp} 
                                onValueChange={(val) => setChannels({ ...channels, whatsapp: val })}
                                trackColor={{ false: "#767577", true: ft.accentBlueSolid }}
                            />
                        </View>
                        <View style={[styles.divider, { backgroundColor: ft.cardBorder }]} />
                        <View style={styles.channelRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                <Ionicons name="mail" size={24} color="#EF4444" />
                                <Text style={[styles.channelLabel, { color: ft.primaryText }]}>Professional Email</Text>
                            </View>
                            <Switch 
                                value={channels.email} 
                                onValueChange={(val) => setChannels({ ...channels, email: val })}
                                trackColor={{ false: "#767577", true: ft.accentBlueSolid }}
                            />
                        </View>
                        <View style={[styles.divider, { backgroundColor: ft.cardBorder }]} />
                        <View style={styles.channelRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                <Ionicons name="chatbubble-ellipses" size={24} color="#F59E0B" />
                                <Text style={[styles.channelLabel, { color: ft.primaryText }]}>SMS (DLT)</Text>
                            </View>
                            <Switch 
                                value={channels.sms} 
                                onValueChange={(val) => setChannels({ ...channels, sms: val })}
                                trackColor={{ false: "#767577", true: ft.accentBlueSolid }}
                            />
                        </View>
                    </View>
                </FormCard>

                {/* Template Selection */}
                {channels.whatsapp && templates.length > 0 && (
                    <FormCard>
                        <FormSectionHeader title="WhatsApp Template" icon="chatbubbles-outline" color="#22C55E" />
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.templatesScroll}>
                            {templates.map(t => {
                                const selected = (selectedTemplate?.id || selectedTemplate?.name) === (t.id || t.name);
                                return (
                                    <TouchableOpacity 
                                        key={t.id || t.name}
                                        style={[
                                            styles.templateTab,
                                            {
                                                backgroundColor: selected ? ft.accentBlueSolid : ft.subBoxBg,
                                                borderColor: selected ? ft.accentBlueSolid : ft.cardBorder,
                                            }
                                        ]}
                                        onPress={() => setSelectedTemplate(t)}
                                    >
                                        <Text style={[styles.templateTabText, { color: selected ? '#fff' : ft.primaryText }]}>
                                            {t.name.replace(/_/g, ' ')}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </FormCard>
                )}

                {/* Message Preview */}
                <FormCard>
                    <FormSectionHeader title="Live Preview" icon="eye-outline" color="#0EA5E9" />
                    <View style={[styles.previewBox, { backgroundColor: isDark ? '#1E293B' : '#DCF8C6', borderLeftWidth: 4, borderLeftColor: '#25D366' }]}>
                        <Text style={[styles.previewText, { color: isDark ? '#CBD5E1' : '#075E54' }]}>
                            {selectedTemplate ? (
                                (() => {
                                    const bodyComp = selectedTemplate.components?.find((c: any) => c.type?.toUpperCase() === 'BODY');
                                    const body = bodyComp?.text || selectedTemplate.body || selectedTemplate.content || '';
                                    
                                    const resolveSource = (source: string) => {
                                        switch(source) {
                                            case 'customer_name': return '[Broker Company Name]';
                                            case 'property_list_default':
                                            case 'matchListDefault':
                                                return `1️⃣ 🏢 ${meta?.title || 'Project'} | 📐 ${meta?.features?.[0] || 'Size'} | 💰 ${meta?.price || 'Price'}`;
                                            default: return `[${source}]`;
                                        }
                                    };
                                    let preview = body;
                                    const varMatches = preview.match(/{{(\d+)}}/g) || [];
                                    varMatches.forEach((m: string) => {
                                        const idx = m.replace(/[{}]/g, '');
                                        const config = registry[idx];
                                        const source = typeof config === 'object' ? config.source : config;
                                        preview = preview.replace(m, resolveSource(source || idx));
                                    });
                                    return preview || 'Message content loading...';
                                })()
                            ) : (
                                `🏢 BROKER UPDATE: ${meta?.title}\n\n💰 Price: ${meta?.price}\n📍 Location: ${meta?.location}\n📐 Specs: ${meta?.features?.join(' | ')}\n\nRef: ${deal?.shareableId}`
                            )}
                        </Text>
                        {selectedTemplate && (
                            <View style={styles.previewFooter}>
                                <Ionicons name="time-outline" size={10} color={isDark ? '#94A3B8' : '#128C7E'} />
                                <Text style={[styles.previewTime, { color: isDark ? '#94A3B8' : '#128C7E' }]}>Just now</Text>
                            </View>
                        )}
                    </View>
                </FormCard>
            </ScrollView>

            <FormStickyFooter
                primaryLabel="Launch Broadcast"
                onPrimaryPress={handleLaunch}
                primaryLoading={sending}
                primaryDisabled={sending}
                primaryIcon="rocket"
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
    backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontSize: 18, fontWeight: '800' },
    scroll: { padding: 20 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    dealCard: { padding: 20, borderRadius: 16, borderWidth: 1, marginBottom: 24 },
    dealTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
    dealPrice: { fontSize: 22, fontWeight: '900', marginBottom: 8 },
    locRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    locText: { fontSize: 14, fontWeight: '600' },
    section: { marginBottom: 24 },
    sectionTitle: { fontSize: 11, fontWeight: '900', marginBottom: 12, letterSpacing: 1 },
    groupsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    groupBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1 },
    groupName: { fontSize: 14, fontWeight: '700' },
    card: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
    channelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
    channelLabel: { fontSize: 15, fontWeight: '700' },
    divider: { height: 1 },
    templatesScroll: { marginBottom: 10 },
    templateTab: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1, marginRight: 10 },
    templateTabText: { fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
    previewBox: { padding: 16, borderRadius: 12, elevation: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 2 },
    previewText: { fontSize: 13, lineHeight: 20 },
    previewFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 8 },
    previewTime: { fontSize: 10, fontWeight: '600' },
    footer: { padding: 20, borderTopWidth: 1 },
    launchBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 18, borderRadius: 16 },
    launchBtnText: { color: '#fff', fontSize: 16, fontWeight: '900' }
});
