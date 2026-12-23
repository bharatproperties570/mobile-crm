import { useCallback, useEffect, useState, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    ActivityIndicator, Linking, Alert, Dimensions,
    Animated, FlatList, Modal, Share
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import { getLeadById, leadName, getMatchingInventory, type Lead } from "@/services/leads.service";
import { getActivities, getOrCreateCallActivity, getUnifiedTimeline } from "@/services/activities.service";
import { getInventoryByContact } from "@/services/inventory.service";
import { getMatchingDeals } from "@/services/deals.service";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { STAGE_COLORS } from "@/services/stageEngine.service";
import api from "@/services/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLeadIntelligence } from "@/hooks/useLeadIntelligence";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_lead_detail_";

const TABS = ["Requirement", "Details", "Intelligence", "Activities", "Match", "Inventory", "Resources"];

function lv(field: unknown): string {
    if (!field) return "";
    if (Array.isArray(field)) {
        return field.map(item => lv(item)).filter(Boolean).join(", ");
    }
    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field) return (field as any).lookup_value || "";
        if ("fullName" in field) return (field as any).fullName || "";
        if ("name" in field) return (field as any).name || "";
    }
    const val = String(field).trim();
    if (val === "—" || val === "undefined" || val === "null" || val === "None") return "";
    return val;
}

function getLeadScore(lead: any, isDark = false) {
    const bgOpacity = isDark ? '20' : '10';
    const scoreVal = lead.leadScore || lead.intent_index || 50;
    let color = "#64748B";
    if (scoreVal >= 81) color = "#8B5CF6";
    else if (scoreVal >= 61) color = "#EF4444";
    else if (scoreVal >= 31) color = "#F59E0B";
    return { val: scoreVal, color, bg: color + bgOpacity };
}

function InfoRow({ label, value, accent, icon }: { label: string; value: string; accent?: boolean; icon?: any }) {
    const { theme } = useTheme();
    if (!value || value === "—" || value === "") return null;
    return (
        <View style={[styles.infoRow, { borderBottomColor: theme.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {icon && <Ionicons name={icon} size={14} color={theme.textLight} />}
                <Text style={[styles.infoLabel, { color: theme.textLight }]}>{label}</Text>
            </View>
            <Text style={[styles.infoValue, { color: theme.text }, accent && { color: theme.primary }]}>{value}</Text>
        </View>
    );
}

function resolvePhoneFromObject(obj: any): string {
    if (!obj) return "";
    if (typeof obj === 'string') return obj;
    if (obj.mobile) return String(obj.mobile);
    if (obj.phone) return String(obj.phone);
    if (Array.isArray(obj.phones) && obj.phones.length > 0) {
        return String(obj.phones[0].number || obj.phones[0]);
    }
    return "";
}

function resolveEmailFromObject(obj: any): string {
    if (!obj) return "";
    if (typeof obj === 'string') return obj;
    if (obj.email) return String(obj.email);
    if (Array.isArray(obj.emails) && obj.emails.length > 0) {
        return String(obj.emails[0].address || obj.emails[0]);
    }
    return "";
}

const RibbonButton = ({ icon, color, onPress }: { icon: any; color: string; onPress: () => void }) => {
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A';
    return (
        <TouchableOpacity 
            style={[styles.ribbonBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#fff', borderColor: isDark ? 'rgba(255,255,255,0.1)' : theme.border, borderWidth: 1 }]} 
            onPress={onPress}
            activeOpacity={0.7}
        >
            <Ionicons name={icon} size={20} color={color} />
        </TouchableOpacity>
    );
};

export default function LeadDetailScreen() {
    const insets = useSafeAreaInsets();
    const { trackCall } = useCallTracking();
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A';
    const { getLookupValue } = useLookup();


    const [lead, setLead] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [matchingDeals, setMatchingDeals] = useState<any[]>([]);
    const [ownedInventory, setOwnedInventory] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    // --- Phase D: Manual Match Dispatch States ---
    const [isSendModalVisible, setIsSendModalVisible] = useState(false);
    const [selectedDealIds, setSelectedDealIds] = useState<string[]>([]); // For multi-send
    const [selectedChannels, setSelectedChannels] = useState(['whatsapp', 'email']); // Default
    const [isSending, setIsSending] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const [selectedStageIntel, setSelectedStageIntel] = useState<{ id: string, label: string, color: string, activities: any[], days: number } | null>(null);
    const lastFetchRef = useRef<number>(0);

    const scrollX = useRef(new Animated.Value(0)).current;
    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;

    const [stageHistory, setStageHistory] = useState<any[]>([]);
    const [deleting, setDeleting] = useState(false);

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Lead",
        entityId: id as string,
        legacyDocuments: lead?.documents || []
    });
    const hasFocusedDocsRef = useRef<boolean>(false);

    const handleDelete = () => {
        Alert.alert(
            "Delete Lead",
            "Are you sure you want to permanently delete this lead? This action cannot be undone.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: async () => {
                        setDeleting(true);
                        try {
                            const res = await api.delete(`/leads/${id}`);
                            if (res.status === 200 || res.status === 204) {
                                Alert.alert("Success", "Lead deleted successfully.");
                                router.replace("/(tabs)/leads");
                            } else {
                                throw new Error("Failed to delete");
                            }
                        } catch (err) {
                            console.error("Delete Error:", err);
                            Alert.alert("Error", "Could not delete lead. Please try again.");
                        } finally {
                            setDeleting(false);
                        }
                    }
                }
            ]
        );
    };

    const fetchData = useCallback(async (isRefresh = false) => {
        if (!id) {
            console.warn("[LeadDetail] No ID provided in search params");
            setLoading(false);
            return;
        }

        const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
        const now = Date.now();
        
        // Prevent excessive re-fetches within 2 minutes unless forced
        if (!isRefresh && lastFetchRef.current && (now - lastFetchRef.current < 120000)) {
            setLoading(false);
            return;
        }

        try {
            console.log("[LeadDetail] Fetching data for ID:", id);
            
            // 1. Load from Cache for Instant UI
            if (loading) {
                const cachedData = await AsyncStorage.getItem(cacheKey);
                if (cachedData) {
                    try {
                        const parsed = JSON.parse(cachedData);
                        setLead(parsed.lead);
                        setActivities(parsed.activities || []);
                        setMatchingDeals(parsed.matchingDeals || []);
                        setOwnedInventory(parsed.ownedInventory || []);
                        setStageHistory(parsed.stageHistory || []);
                        setLoading(false);
                        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
                    } catch (e) {
                        console.warn("[LeadDetail] Cache parse error");
                    }
                }
            }

            // 2. Parallel API Fetch
            const [leadRes, timelineRes, matchRes, historyRes] = await Promise.all([
                getLeadById(id as string).catch(e => { console.warn("Lead Fetch Error:", e); return null; }),
                getUnifiedTimeline("Lead", id as string).catch(e => { console.warn("Timeline Fetch Error:", e); return null; }),
                getMatchingDeals(id as string).catch(e => { console.warn("Match Fetch Error:", e); return null; }),
                api.get(`/stage-engine/leads/${id}/history`).catch(e => { console.warn("History Fetch Error:", e); return null; })
            ]);

            const currentLead = leadRes?.data ?? leadRes;
            
            if (!currentLead) {
                console.warn("[LeadDetail] Lead not found in API response");
                // If we didn't have cache, we stay with lead=null and show "Lead not found"
            }

            const currentActivities = Array.isArray(timelineRes?.data) ? timelineRes.data : (Array.isArray(timelineRes) ? timelineRes : []);
            const currentMatchingDeals = Array.isArray(matchRes?.data) ? matchRes.data : (Array.isArray(matchRes) ? matchRes : []);
            const currentHistory = historyRes?.data?.stageHistory || [];
            
            let currentOwnedInventory: any[] = [];
            if (currentLead && currentLead.contactDetails?._id) {
                try {
                    const ownedRes = await getInventoryByContact(currentLead.contactDetails._id).catch(() => null);
                    currentOwnedInventory = Array.isArray(ownedRes?.records) ? ownedRes.records : (Array.isArray(ownedRes?.data) ? ownedRes.data : (Array.isArray(ownedRes) ? ownedRes : []));
                } catch (e) { console.warn("Owned Inventory Error"); }
            }

            // Sync States
            setLead(currentLead);
            setActivities(currentActivities);
            setMatchingDeals(currentMatchingDeals);
            setOwnedInventory(currentOwnedInventory);
            setStageHistory(currentHistory);
            lastFetchRef.current = Date.now();

            // Persist to Cache
            AsyncStorage.setItem(cacheKey, JSON.stringify({
                lead: currentLead,
                activities: currentActivities,
                matchingDeals: currentMatchingDeals,
                ownedInventory: currentOwnedInventory,
                stageHistory: currentHistory,
                timestamp: Date.now()
            })).catch(() => {});

            Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
        } catch (error) {
            console.error("Lead Detail Fetch Critical Error:", error);
        } finally {
            setLoading(false);
        }
    }, [id, loading, fadeAnim]);

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
    );

    useFocusEffect(
        useCallback(() => {
            if (hasFocusedDocsRef.current) {
                refreshDocuments();
            } else {
                hasFocusedDocsRef.current = true;
            }
        }, [refreshDocuments])
    );

    // Global Sync Listener
    useEffect(() => {
        const { DeviceEventEmitter } = require('react-native');
        const { SyncEvents } = require("@/utils/sync-events");
        
        const handleSync = (detail: any) => {
            console.log("[LeadDetail] Sync event received, forcing refresh:", detail);
            fetchData(true); // Force refresh bypassing the 2-minute cache
        };

        const sub1 = DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync);
        const sub2 = DeviceEventEmitter.addListener(SyncEvents.LEAD_UPDATED, handleSync);
        const sub3 = DeviceEventEmitter.addListener(SyncEvents.NOTE_ADDED, handleSync);

        return () => {
            sub1.remove();
            sub2.remove();
            sub3.remove();
        };
    }, [fetchData]);

    const onTabPress = (index: number) => {
        setActiveTab(index);
        contentScrollViewRef.current?.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
    };

    const onScroll = (event: any) => {
        const offsetX = event.nativeEvent.contentOffset.x;
        const index = Math.round(offsetX / SCREEN_WIDTH);
        if (index !== activeTab) {
            setActiveTab(index);
        }
    };

    const intel = useLeadIntelligence(lead, activities);
    
    if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={theme.primary} /></View>;
    if (!lead) return <View style={styles.center}><Text style={styles.noData}>Lead not found</Text></View>;

    const score = getLeadScore(lead, isDark);
    const name = leadName(lead);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <SafeAreaView style={[styles.headerCard, { backgroundColor: theme.card }]} edges={['top', 'left', 'right']}>
                <View style={[styles.headerTop, { backgroundColor: isDark ? theme.glassBg : theme.card }]}>
                    <TouchableOpacity 
                        onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/leads")} 
                        style={[styles.backBtnCircle, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }]}
                    >
                        <Ionicons name="chevron-back" size={22} color={theme.text} />
                    </TouchableOpacity>
                    <View style={styles.headerTitleContainer}>
                        <Text style={[styles.headerNamePremium, { color: theme.text }]} numberOfLines={1}>{name}</Text>
                        <View style={styles.headerBadgeRow}>
                            <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : theme.primary + '20' }]}>
                                <Text style={[styles.miniBadgeText, { color: isDark ? theme.textSecondary : theme.primary }]}>{lead.mobile}</Text>
                            </View>
                            {!!lead.email ? (
                                <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : theme.border + '40' }]}>
                                    <Text style={[styles.miniBadgeText, { color: theme.textLight }]}>{lead.email}</Text>
                                </View>
                            ) : null}
                        </View>
                    </View>
                    <View style={styles.scoreContainer}>
                        <View style={[styles.scoreRing, { borderColor: score.color + (isDark ? '40' : '20') }]}>
                            <Text style={[styles.scoreValue, { color: score.color }]}>{score.val}</Text>
                        </View>
                    </View>
                </View>

                <View style={[styles.strategyBar, { borderTopColor: theme.border, borderBottomColor: theme.border }]}>
                    {/* Block 1: Marketing Intel (Left) */}
                    <View style={styles.strategyBlock}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight }]}>MARKETING INTEL</Text>
                        <View style={{ gap: 4 }}>
                            <View style={styles.strategyValueRow}>
                                <Ionicons name="megaphone-outline" size={12} color={theme.primary} />
                                <Text style={[styles.strategyValue, { color: theme.text, fontSize: 11 }]} numberOfLines={1}>
                                    {lv(lead.source) || "Direct"}
                                </Text>
                            </View>
                            {(!!lead.subSource || (lead.tags && lead.tags.length > 0)) && (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                    {!!lead.subSource && (
                                        <Text style={{ fontSize: 9, color: theme.textSecondary, fontWeight: '700' }}>• {lv(lead.subSource)}</Text>
                                    )}
                                    {Array.isArray(lead.tags) && lead.tags.slice(0, 2).map((t: string, i: number) => (
                                        <View key={i} style={{ backgroundColor: theme.primary + '15', paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 }}>
                                            <Text style={{ fontSize: 8, color: theme.primary, fontWeight: '800' }}>#{t.toUpperCase()}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>
                    </View>

                    <View style={[styles.strategyDivider, { backgroundColor: theme.border }]} />

                    {/* Block 2: Assignment Data (Center & Right) */}
                    <View style={[styles.strategyBlock, { flex: 2, paddingLeft: 10 }]}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight, textAlign: 'left', letterSpacing: 0.5 }]}>ASSIGNMENT</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                            <View style={{ flex: 1, paddingRight: 8 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <View style={{ backgroundColor: theme.primary + '15', padding: 3, borderRadius: 4 }}>
                                        <Ionicons name="people" size={11} color={theme.primary} />
                                    </View>
                                    <Text style={[styles.strategyValue, { color: theme.text, fontSize: 11, fontWeight: '700' }]} numberOfLines={1}>
                                        {lead.assignment?.team?.length > 0 ? lv(lead.assignment.team) : (lead.teams?.length > 0 ? lv(lead.teams) : "No Team")}
                                    </Text>
                                </View>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                                    <View style={{ backgroundColor: theme.border + '30', padding: 3, borderRadius: 4 }}>
                                        <Ionicons name="person" size={11} color={theme.textLight} />
                                    </View>
                                    <Text style={{ fontSize: 10, color: theme.textLight, fontWeight: '600' }} numberOfLines={1}>
                                        {lead.assignment?.assignedTo ? lv(lead.assignment.assignedTo) : (lead.owner ? lv(lead.owner) : "Unassigned")}
                                    </Text>
                                </View>
                            </View>
                            <View style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: lead.visibility === 'private' ? '#EF444415' : '#10B98115', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 }}>
                                    <Ionicons 
                                        name={lead.visibility === 'private' ? "lock-closed" : "earth"} 
                                        size={10} 
                                        color={lead.visibility === 'private' ? "#EF4444" : "#10B981"} 
                                    />
                                    <Text style={{ fontSize: 9, color: lead.visibility === 'private' ? "#EF4444" : "#10B981", fontWeight: '800', textTransform: 'uppercase' }}>
                                        {lead.visibility === 'private' ? 'Private' : 'Public'}
                                    </Text>
                                </View>
                                <Text style={{ fontSize: 9, color: theme.textLight, fontWeight: '500', marginTop: 4 }}>
                                    {new Date(lead.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </Text>
                            </View>
                        </View>
                    </View>
                </View>


                <View style={{ marginTop: 15 }}>
                    <Text style={{ fontSize: 10, fontWeight: '900', color: theme.textLight, paddingHorizontal: 20, marginBottom: 8, letterSpacing: 1 }}>JOURNEY INTEL</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
                        {[
                            { id: 'incoming', label: 'Incoming', subStages: ['New', 'Incoming', 'Incoming Lead'], icon: "information-circle-outline", color: '#6366f1' },
                            { id: 'prospect', label: 'Prospect', subStages: ['Prospect', 'Qualified'], icon: "people-outline", color: '#8b5cf6' },
                            { id: 'opportunity', label: 'Opportunity', subStages: ['Opportunity'], icon: "trending-up-outline", color: '#f59e0b' },
                            { id: 'negotiations', label: 'Negotiations', subStages: ['Negotiation', 'Booking', 'Booked'], icon: "home-outline", color: '#f97316' },
                            { id: 'closed', label: 'Closed', subStages: ['Closed Won', 'Won', 'Closed Lost', 'Lost', 'Unqualified', 'Stalled'], icon: "checkmark-circle-outline", color: '#10b981' }
                        ].map((ms, idx) => {
                            const resolvedStage = String(getLookupValue('Stage', lead?.stage) || lv(lead?.stage) || 'Incoming').trim();
                            const currentStageLabel = resolvedStage.toLowerCase();
                            const isCurrent = ms.subStages.some(ss => ss.toLowerCase() === currentStageLabel || currentStageLabel.includes(ss.toLowerCase()));
                            
                            let dynamicColor = ms.color;
                            let displayLabel = ms.label.toUpperCase();

                            if (ms.id === 'closed' && isCurrent) {
                                if (currentStageLabel.includes('won')) {
                                    dynamicColor = '#10B981'; // Green for Won
                                } else if (currentStageLabel.includes('lost') || currentStageLabel.includes('stalled')) {
                                    dynamicColor = '#EF4444'; // Red for Lost
                                } else if (currentStageLabel.includes('unqualified')) {
                                    dynamicColor = '#64748B'; // Gray for Unqualified
                                }
                                displayLabel = `CLOSED (${resolvedStage.toUpperCase()})`;
                            }

                            const stageActivities = Array.isArray(activities) ? activities.filter(a => {
                                const t = new Date(a.timestamp || a.createdAt);
                                const hist = Array.isArray(stageHistory) ? stageHistory.find(h => ms.subStages.some(ss => ss.toLowerCase() === (h.stage || "").toLowerCase())) : null;
                                if (!hist) return false;
                                return new Date(hist.enteredAt) <= t && (!hist.exitedAt || t <= new Date(hist.exitedAt));
                            }) : [];

                            const histItem = Array.isArray(stageHistory) ? stageHistory.find(h => ms.subStages.some(ss => ss.toLowerCase() === (h.stage || "").toLowerCase())) : null;
                            const days = histItem ? Math.ceil(Math.abs((histItem.exitedAt ? new Date(histItem.exitedAt).getTime() : Date.now()) - new Date(histItem.enteredAt).getTime()) / (1000 * 60 * 60 * 24)) : 0;

                            return (
                                <TouchableOpacity 
                                    key={ms.id} 
                                    activeOpacity={0.7}
                                    onPress={() => setSelectedStageIntel({ id: ms.id, label: displayLabel, color: dynamicColor, activities: stageActivities, days })}
                                    style={[
                                        styles.enterpriseArrow, 
                                        { backgroundColor: isCurrent ? dynamicColor + '15' : 'transparent', borderColor: isCurrent ? dynamicColor : theme.border },
                                        isCurrent && { borderLeftWidth: 4, borderLeftColor: dynamicColor }
                                    ]}
                                >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                        <Text style={{ fontSize: 12, fontWeight: '900', color: isCurrent ? dynamicColor : theme.text }}>{displayLabel}</Text>
                                        <Ionicons name={ms.icon as any} size={14} color={isCurrent ? dynamicColor : theme.textLight} />
                                    </View>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <Ionicons name="time-outline" size={10} color={theme.textLight} />
                                            <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textLight }}>{days}d</Text>
                                        </View>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <Ionicons name="flash-outline" size={10} color={theme.textLight} />
                                            <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textLight }}>{stageActivities.length} acts</Text>
                                        </View>
                                    </View>
                                    {isCurrent && <View style={[styles.pulseDot, { backgroundColor: ms.color }]} />}
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>

                <View style={[styles.actionRibbonContainer, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#f8fafc', borderColor: theme.border }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actionRibbonScroll}>
                        <RibbonButton 
                            icon="call" 
                            color={theme.primary} 
                            onPress={() => {
                                const phone = resolvePhoneFromObject(lead);
                                phone ? trackCall(phone, id!, "Lead", name) : Alert.alert("No Phone", "Contact number not available");
                            }}
                        />
                        <RibbonButton 
                            icon="logo-whatsapp" 
                            color="#128C7E" 
                            onPress={() => {
                                const phone = resolvePhoneFromObject(lead);
                                phone ? Linking.openURL(`https://wa.me/${phone.replace(/\D/g, "")}`) : Alert.alert("No Phone", "Contact number not available");
                            }} 
                        />
                        <RibbonButton 
                            icon="chatbubble-ellipses" 
                            color="#3B82F6" 
                            onPress={() => {
                                const phone = resolvePhoneFromObject(lead);
                                phone ? Linking.openURL(`sms:${phone}`) : Alert.alert("No Phone", "Contact number not available");
                            }} 
                        />
                        <RibbonButton 
                            icon="mail" 
                            color="#8B5CF6" 
                            onPress={() => {
                                const email = resolveEmailFromObject(lead);
                                email ? Linking.openURL(`mailto:${email}`) : Alert.alert("No Email", "Email address not available");
                            }} 
                        />
                        <RibbonButton 
                            icon="share-social" 
                            color="#64748B" 
                            onPress={() => {
                                const details = [];
                                details.push(`Lead ID: ${lead.leadId || id}`);
                                
                                const req = getLookupValue("Requirement", lead.requirement);
                                if (req && req !== '—') details.push(`Requirement: ${req}`);
                                
                                const propType = getLookupValue("PropertyType", lead.propertyType);
                                if (propType && propType !== '—') details.push(`Category: ${propType}`);
                                
                                const subType = getLookupValue("SubType", lead.subType);
                                if (subType && subType !== '—') details.push(`Sub Category: ${subType}`);
                                
                                const proj = lv(lead.project);
                                if (proj) details.push(`Project: ${proj}`);
                                
                                const budget = getLookupValue("Budget", lead.budget);
                                if (budget && budget !== '—') details.push(`Budget: ${budget}`);
                                
                                if (lead.budgetMin || lead.budgetMax) details.push(`Budget Range: ₹${lead.budgetMin || 0} - ₹${lead.budgetMax || 0}`);
                                
                                const loc = [getLookupValue("City", lead.locCity), lead.locArea, getLookupValue("Location", lead.location)].filter(v => v && v !== "—").join(", ");
                                if (loc) details.push(`Location Preference: ${loc}`);

                                const unit = getLookupValue("UnitType", lead.unitType);
                                if (unit && unit !== '—') details.push(`Unit Type: ${unit}`);
                                
                                if (lead.areaMin || lead.areaMax) details.push(`Area Range: ${lead.areaMin || 0} - ${lead.areaMax || 0} ${lead.areaMetric || ''}`);
                                
                                if (lead.purpose && lead.purpose !== '—') details.push(`Purpose: ${lead.purpose}`);
                                if (lead.timeline && lead.timeline !== '—') details.push(`Timeline: ${lead.timeline}`);
                                if (lead.furnishing && lead.furnishing !== '—') details.push(`Furnishing: ${lead.furnishing}`);
                                if (lead.funding && lead.funding !== '—') details.push(`Funding: ${lead.funding}`);
                                
                                Share.share({ message: details.join('\n') }).catch(() => Alert.alert("Error", "Could not share lead"));
                            }} 
                        />
                    </ScrollView>
                </View>

                <View>
                    <ScrollView
                        ref={tabScrollViewRef}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.tabsScroll}
                    >
                        {TABS.map((tab, i) => (
                            <TouchableOpacity
                                key={tab}
                                onPress={() => onTabPress(i)}
                                style={[styles.tabItem, activeTab === i && { borderBottomColor: theme.primary }]}
                            >
                                <Text style={[styles.tabLabel, { color: activeTab === i ? theme.primary : theme.textLight }]}>{tab}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </View>
            </SafeAreaView>

            {/* Horizontal Swipeable Content */}
            <ScrollView
                ref={contentScrollViewRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={onScroll}
                style={{ flex: 1 }}
            >
                {/* 1. Requirement */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Core Requirements</Text>
                            <InfoRow label="Main Need" value={getLookupValue("Requirement", lead.requirement)} icon="cart-outline" accent />
                            <InfoRow label="Category" value={getLookupValue("PropertyType", lead.propertyType)} icon="grid-outline" />
                            <InfoRow label="Sub Category" value={getLookupValue("SubType", lead.subType)} icon="list-outline" />
                            <InfoRow label="Project" value={lv(lead.project)} icon="business-outline" />
                            <InfoRow label="Budget" value={getLookupValue("Budget", lead.budget)} icon="wallet-outline" accent />
                            <InfoRow label="Min - Max" value={(lead.budgetMin || lead.budgetMax) ? `₹${lead.budgetMin || 0} - ₹${lead.budgetMax || 0}` : ""} icon="cash-outline" />
                            <InfoRow label="Location Preference" value={[getLookupValue("City", lead.locCity), lead.locArea, getLookupValue("Location", lead.location)].filter(v => v && v !== "—").join(", ")} icon="map-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Specifications</Text>
                            <InfoRow label="Unit Type" value={getLookupValue("UnitType", lead.unitType)} icon="cube-outline" />
                            <InfoRow label="Facing" value={Array.isArray(lead.facing) ? lead.facing.map((t: any) => getLookupValue("Facing", t) !== "—" ? getLookupValue("Facing", t) : lv(t)).join(", ") : getLookupValue("Facing", lead.facing)} icon="compass-outline" />
                            <InfoRow label="Direction" value={Array.isArray(lead.direction) ? lead.direction.map((t: any) => getLookupValue("Direction", t) !== "—" ? getLookupValue("Direction", t) : lv(t)).join(", ") : getLookupValue("Direction", lead.direction)} icon="navigate-outline" />
                            <InfoRow label="Road Width" value={Array.isArray(lead.roadWidth) ? lead.roadWidth.map((t: any) => getLookupValue("RoadWidth", t) !== "—" ? getLookupValue("RoadWidth", t) : lv(t)).join(", ") : getLookupValue("RoadWidth", lead.roadWidth)} icon="swap-horizontal-outline" />

                            <InfoRow label="Area Range" value={(lead.areaMin || lead.areaMax) ? `${lead.areaMin || 0} - ${lead.areaMax || 0} ${lead.areaMetric || ''}` : ""} icon="resize-outline" />
                            <InfoRow label="Purpose" value={lead.purpose} icon="bulb-outline" />
                            <InfoRow label="Timeline" value={lead.timeline} icon="time-outline" />
                            <InfoRow label="Furnishing" value={lead.furnishing} icon="bed-outline" />
                            <InfoRow label="Funding" value={lead.funding} icon="analytics-outline" />
                        </View>
                    </ScrollView>
                </View>

                {/* 2. Details */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Lead Information</Text>
                            <InfoRow label="First Name" value={lead.firstName} icon="person-outline" />
                            <InfoRow label="Last Name" value={lead.lastName} icon="person-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Personal & Address</Text>
                            <InfoRow label="Title" value={getLookupValue("Title", lead.contactDetails?.title)} icon="person-circle-outline" />
                            <InfoRow label="Father's Name" value={lead.contactDetails?.fatherName} icon="people-outline" />
                            <InfoRow label="Gender" value={lead.contactDetails?.gender} icon="transgender-outline" />
                            <InfoRow label="Date of Birth" value={lead.contactDetails?.birthDate ? new Date(lead.contactDetails.birthDate).toLocaleDateString() : ""} icon="calendar-outline" />

                            <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                                    <Ionicons name="location-outline" size={14} color={theme.textLight} />
                                    <Text style={{ fontSize: 13, fontWeight: '600', color: theme.textLight }}>Complete Address</Text>
                                </View>
                                <Text style={{ fontSize: 13, color: theme.text, lineHeight: 20 }}>
                                    {[
                                        lead.contactDetails?.personalAddress?.hNo || "",
                                        lead.contactDetails?.personalAddress?.street || "",
                                        lead.contactDetails?.personalAddress?.area || "",
                                        lv(lead.contactDetails?.personalAddress?.location) || "",
                                        lv(lead.contactDetails?.personalAddress?.city) || "",
                                        lv(lead.contactDetails?.personalAddress?.state) || "",
                                        lead.contactDetails?.personalAddress?.pinCode || ""
                                    ].filter(Boolean).join(", ") || "No address provided"}
                                </Text>
                            </View>
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 12 }]}>Professional Profile</Text>
                            {(lv(lead.contactDetails?.designation) !== "—" || lv(lead.contactDetails?.company) !== "—" || lv(lead.designation) !== "—" || lv(lead.company) !== "—") ? (
                                <View style={{ marginBottom: 16 }}>
                                    <Text style={{ fontSize: 18, fontWeight: '800', color: theme.primary }}>
                                        {getLookupValue("ProfessionalDesignation", lead.contactDetails?.designation || lead.designation) !== "—" 
                                            ? getLookupValue("ProfessionalDesignation", lead.contactDetails?.designation || lead.designation) 
                                            : "Professional"}
                                    </Text>

                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                        <Ionicons name="business-outline" size={14} color={theme.textLight} />
                                        <Text style={{ fontSize: 15, fontWeight: '700', color: theme.text }}>
                                            {lead.contactDetails?.company || lead.company || "Organization"}
                                        </Text>
                                    </View>
                                </View>
                            ) : null}

                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                                {getLookupValue("ProfessionalCategory", lead.contactDetails?.professionCategory || lead.professionCategory) !== "—" && (
                                    <View style={{ backgroundColor: theme.border + '30', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 }}>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: theme.textLight }}>
                                            {String(getLookupValue("ProfessionalCategory", lead.contactDetails?.professionCategory || lead.professionCategory) || "").toUpperCase()}
                                        </Text>
                                    </View>
                                )}
                                {getLookupValue("ProfessionalSubCategory", lead.contactDetails?.professionSubCategory || lead.professionSubCategory) !== "—" && (
                                    <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.15)' : theme.primary + '10' }]}>
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#60A5FA' : theme.primary }}>
                                            {getLookupValue("ProfessionalSubCategory", lead.contactDetails?.professionSubCategory || lead.professionSubCategory)}
                                        </Text>
                                    </View>
                                )}
                            </View>


                            <View style={{ marginTop: 12 }}>
                                <InfoRow label="Work Office" value={lead.contactDetails?.workOffice || lead.workOffice} icon="location-outline" />
                            </View>
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Bio & Personal Status</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
                                <InfoRow label="Gender" value={lead.contactDetails?.gender} icon="transgender-outline" />
                                <InfoRow label="Marital Status" value={lead.contactDetails?.maritalStatus} icon="heart-outline" />
                            </View>
                            <View style={{ borderTopWidth: 1, borderTopColor: theme.border + '50', paddingTop: 8 }}>
                                <InfoRow label="Date of Birth" value={lead.contactDetails?.birthDate ? new Date(lead.contactDetails.birthDate).toLocaleDateString() : ""} icon="calendar-outline" />
                                <InfoRow label="Anniversary" value={lead.contactDetails?.anniversaryDate ? new Date(lead.contactDetails.anniversaryDate).toLocaleDateString() : ""} icon="heart-circle-outline" />
                            </View>
                            {lead.contactDetails?.description ? (
                                <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: theme.border + '20', borderLeftWidth: 3, borderLeftColor: theme.primary }}>
                                    <Text style={{ fontSize: 13, color: theme.text, lineHeight: 20, fontStyle: 'italic' }}>{lead.contactDetails.description}</Text>
                                </View>
                            ) : null}
                        </View>

                        {lead.contactDetails?.educations?.length > 0 && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Education</Text>
                                {lead.contactDetails.educations.map((ed: any, i: number) => (
                                    <View key={i} style={{ marginBottom: i < lead.contactDetails.educations.length - 1 ? 12 : 0 }}>
                                        <InfoRow label="Education" value={lv(ed.education)} icon="school-outline" />
                                        <InfoRow label="Degree" value={lv(ed.degree)} icon="ribbon-outline" />
                                        <InfoRow label="School" value={ed.school} icon="location-outline" />
                                    </View>
                                ))}
                            </View>
                        )}

                        {(lead.contactDetails?.loans?.length > 0 || lead.contactDetails?.incomes?.length > 0) && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Financial Details</Text>
                                {lead.contactDetails.loans?.map((ln: any, i: number) => (
                                    <InfoRow key={`loan-${i}`} label={`${lv(ln.loanType)} Loan`} value={`₹${ln.loanAmount} (${lv(ln.bank)})`} icon="cash-outline" />
                                ))}
                                {lead.contactDetails.incomes?.map((inc: any, i: number) => (
                                    <InfoRow key={`inc-${i}`} label={lv(inc.incomeType)} value={`₹${inc.amount}`} icon="wallet-outline" />
                                ))}
                            </View>
                        )}
                    </ScrollView>
                </View>

                {/* 3. Intelligence */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border, borderLeftWidth: 4, borderLeftColor: intel?.purchaseIntent.color }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>AI Intelligence Summary</Text>
                            <View style={styles.intelGrid}>
                                <View style={styles.intelBox}>
                                    <Text style={[styles.intelLabel, { color: theme.textLight }]}>PURCHASE INTENT</Text>
                                    <Text style={[styles.intelValue, { color: intel?.purchaseIntent.color }]}>{intel?.purchaseIntent.level} {intel?.purchaseIntent.emoji}</Text>
                                </View>
                                <View style={styles.intelBox}>
                                    <Text style={[styles.intelLabel, { color: theme.textLight }]}>RISK LEVEL</Text>
                                    <Text style={[styles.intelValue, { color: intel?.riskLevel.color }]}>{intel?.riskLevel.status}</Text>
                                </View>
                            </View>
                            <View style={[styles.playbook, { backgroundColor: theme.primary + '10', borderColor: theme.primary + '30' }]}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                    <Ionicons name="flash" size={14} color={theme.primary} />
                                    <Text style={[styles.playbookTitle, { color: theme.primary }]}>AGENT PLAYBOOK</Text>
                                </View>
                                <Text style={[styles.playbookText, { color: theme.text }]}>{intel?.playbookAction}</Text>
                            </View>
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Closing Probability Timeline</Text>
                            <View style={{ marginTop: 10 }}>
                                <View style={{ height: 8, backgroundColor: theme.border + '50', borderRadius: 4, overflow: 'hidden', marginBottom: 15 }}>
                                    <View style={{ width: `${intel?.closingProbability.score || 0}%` as any, height: '100%', backgroundColor: theme.primary }} />
                                </View>
                                {intel?.closingProbability.stages.map((st, i) => (
                                    <View key={i} style={styles.probRow}>
                                        <View style={[styles.probDot, { backgroundColor: st.status === 'completed' ? theme.primary : (st.status === 'active' ? '#EF4444' : theme.border) }]} />
                                        <Text style={[styles.probLabel, { color: st.status === 'pending' ? theme.textLight : theme.text }]}>{st.label}</Text>
                                        <Text style={[styles.probVal, { color: theme.textLight }]}>{st.prob}%</Text>
                                    </View>
                                ))}
                            </View>
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Strategic Risk Analysis</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 }}>
                                <View style={[styles.riskIcon, { backgroundColor: intel?.riskLevel.color + '20' }]}>
                                    <Ionicons name="warning" size={20} color={intel?.riskLevel.color} />
                                </View>
                                <View>
                                    <Text style={[styles.riskStatus, { color: intel?.riskLevel.color }]}>{intel?.riskLevel.status}</Text>
                                    <Text style={[styles.riskReason, { color: theme.textSecondary }]}>{intel?.riskLevel.reason}</Text>
                                </View>
                            </View>
                        </View>
                    </ScrollView>
                </View>

                {/* 4. Activities */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Activity History</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-activity?id=${id}&type=Lead`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {Array.isArray(activities) && activities.length === 0 ? (
                                <Text style={styles.emptyText}>No activities recorded yet.</Text>
                            ) : (
                                Array.isArray(activities) && activities.map((act, i) => {
                                    const isAudit = act.source === "audit";
                                    let icon: any = "time-outline";
                                    let color = theme.primary;

                                    if (isAudit) {
                                        icon = "time-outline";
                                        color = isDark ? "#A78BFA" : "#8B5CF6";
                                    } else if (act.type.toLowerCase().includes("call")) {
                                        icon = "call-outline";
                                        color = isDark ? "#60A5FA" : "#3B82F6";
                                    } else if (act.type.toLowerCase().includes("task")) {
                                        icon = "checkbox-outline";
                                        color = isDark ? "#FBBF24" : "#F59E0B";
                                    } else if (act.type.toLowerCase().includes("email")) {
                                        icon = "mail-outline";
                                        color = isDark ? "#F87171" : "#EF4444";
                                    }

                                    return (
                                        <View key={i} style={[styles.timelineItem, { borderLeftColor: theme.border }]}>
                                            <View style={[styles.timelineDot, { backgroundColor: color }]}>
                                                <Ionicons name={icon} size={8} color="#fff" />
                                            </View>
                                            <View style={[styles.timelineBody, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' }, isAudit && { borderLeftWidth: 3, borderLeftColor: color }]}>
                                                <View style={styles.timelineHeader}>
                                                    <Text style={[styles.timelineType, { color: color }]}>
                                                        {isAudit ? "AUDIT LOG" : String(act.type || "ACTIVITY").toUpperCase()}
                                                    </Text>
                                                    <Text style={styles.timelineDate}>{new Date(act.timestamp || act.createdAt).toLocaleDateString()}</Text>
                                                </View>
                                                <Text style={[styles.timelineSubject, { color: theme.text }]}>{act.title || act.subject}</Text>
                                                {!!(act.description || act.details?.note) && (
                                                    <Text style={[styles.timelineNote, { color: theme.textLight }]}>
                                                        {act.description || act.details?.note}
                                                    </Text>
                                                )}
                                                {!!act.actor && <Text style={{ fontSize: 10, color: theme.primary, fontWeight: '700', marginTop: 4 }}>By {act.actor}</Text>}
                                                {!isAudit && act.status !== 'Completed' && (
                                                    <TouchableOpacity
                                                        onPress={() => router.push({
                                                            pathname: '/outcome',
                                                            params: {
                                                                id: act._id,
                                                                entityId: id,
                                                                entityType: 'Lead',
                                                                entityName: name,
                                                                actType: act.type,
                                                                mobile: lead.mobile
                                                            }
                                                        })}
                                                        style={{
                                                            marginTop: 10,
                                                            paddingVertical: 6,
                                                            paddingHorizontal: 12,
                                                            backgroundColor: color + '15',
                                                            borderRadius: 8,
                                                            alignSelf: 'flex-start',
                                                            flexDirection: 'row',
                                                            alignItems: 'center',
                                                            gap: 6,
                                                            borderWidth: 1,
                                                            borderColor: color + '30'
                                                        }}
                                                    >
                                                        <Ionicons name="checkmark-circle" size={14} color={color} />
                                                        <Text style={{ color: color, fontSize: 11, fontWeight: '700' }}>Complete</Text>
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        </View>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 5. Match */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Intelligent Deal Matches</Text>
                                {selectedDealIds.length > 0 && (
                                    <TouchableOpacity 
                                        style={[styles.bulkSendBtn, { backgroundColor: theme.primary }]}
                                        onPress={() => setIsSendModalVisible(true)}
                                    >
                                        <Text style={styles.bulkSendBtnText}>Share {selectedDealIds.length} Items</Text>
                                        <Ionicons name="flash" size={12} color="#fff" />
                                    </TouchableOpacity>
                                )}
                            </View>

                            {Array.isArray(matchingDeals) && matchingDeals.length === 0 ? (
                                <View style={{ padding: 40, alignItems: 'center' }}>
                                    <Ionicons name="sad-outline" size={48} color={theme.border} />
                                    <Text style={{ marginTop: 12, color: theme.textLight, fontSize: 16, fontWeight: '600' }}>No perfect property matches found.</Text>
                                </View>
                            ) : (
                                Array.isArray(matchingDeals) && matchingDeals.map((deal: any, i: number) => {
                                    const isSelected = selectedDealIds.includes(deal._id);
                                    const score = deal.score || deal.matchPercentage || 0;
                                    const isHighMatch = score > 80;
                                    
                                    let scoreColor = '#EF4444'; 
                                    if (isHighMatch) scoreColor = '#F59E0B'; // Premium Golden
                                    else if (score >= 70) scoreColor = '#10B981';
                                    else if (score >= 40) scoreColor = '#F59E0B';

                                    return (
                                        <View key={i} style={[
                                            styles.matchItem, 
                                            { borderBottomColor: theme.border },
                                            isHighMatch && { backgroundColor: isDark ? 'rgba(253, 224, 71, 0.05)' : '#FEF08A20', borderLeftWidth: 4, borderLeftColor: '#FBBF24', paddingLeft: 16 },
                                            isSelected && !isHighMatch && { backgroundColor: theme.primary + '05' }
                                        ]}>
                                             <TouchableOpacity 
                                                 style={{ marginRight: 15, justifyContent: 'center' }}
                                                 onPress={() => {
                                                     if (isSelected) {
                                                         setSelectedDealIds(selectedDealIds.filter(id => id !== deal._id));
                                                     } else {
                                                         setSelectedDealIds([...selectedDealIds, deal._id]);
                                                     }
                                                 }}
                                             >
                                                 <Ionicons 
                                                     name={isSelected ? "checkbox" : "square-outline"} 
                                                     size={22} 
                                                     color={isSelected ? theme.primary : theme.textLight} 
                                                 />
                                             </TouchableOpacity>

                                             <TouchableOpacity 
                                                 style={styles.matchLeft}
                                                 onPress={() => router.push(`/deal-detail?id=${deal._id}`)}
                                             >
                                                 <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                                     <View style={[styles.scorePill, { backgroundColor: isHighMatch ? scoreColor : (isDark ? scoreColor + '25' : scoreColor + '15'), borderColor: isHighMatch ? scoreColor : (isDark ? scoreColor + '40' : scoreColor + '30') }]}>
                                                         <Text style={[styles.scorePillText, { color: isHighMatch ? '#fff' : (isDark ? (score >= 70 ? '#34D399' : (score >= 40 ? '#FBBF24' : '#F87171')) : scoreColor) }]}>{score}% Match</Text>
                                                     </View>
                                                     <Text style={[styles.matchUnit, { color: theme.text }]} numberOfLines={1}>
                                                         {isHighMatch && <Ionicons name="star" size={14} color="#F59E0B" />} {deal.unitNo || deal.unitNumber || "Matched Item"}
                                                     </Text>
                                                 </View>
                                                 
                                                 <Text style={[styles.matchProject, { color: theme.textLight }]} numberOfLines={1}>{lv(deal.projectName)} • {lv(deal.block)}</Text>
                                                 
                                                 <View style={styles.matchDetailTags}>
                                                     {(deal.matchDetails || []).slice(0, 3).map((tag: string, idx: number) => {
                                                         let tagBg = theme.primary + '08';
                                                         let tagColor = theme.primary;
                                                         if (tag.includes("Budget")) { tagBg = '#DCFCE7'; tagColor = '#15803D'; }
                                                         if (tag.includes("Orientation")) { tagBg = '#FEF3C7'; tagColor = '#92400E'; }
                                                         if (tag.includes("Unit") || tag.includes("Category")) { tagBg = '#E0F2FE'; tagColor = '#0369A1'; }
                                                         if (tag.includes("Location") || tag.includes("Project") || tag.includes("Sector") || tag.includes("City")) { tagBg = "#F3E8FF"; tagColor = "#7E22CE"; }
                                                         return (
                                                             <View key={idx} style={[styles.matchDetailTag, { backgroundColor: tagBg }]}>
                                                                  <Text style={[styles.matchDetailTagText, { color: tagColor }]}>{tag}</Text>
                                                                 </View>
                                                         );
                                                     })}
                                                 </View>

                                                 <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                                                     <TouchableOpacity 
                                                        style={[styles.miniActionBtn, { backgroundColor: '#25D36615' }]} 
                                                        onPress={() => {
                                                            setSelectedDealIds([deal._id]);
                                                            setSelectedChannels(['whatsapp']);
                                                            setIsSendModalVisible(true);
                                                        }}
                                                     >
                                                         <Ionicons name="logo-whatsapp" size={14} color="#25D366" />
                                                         <Text style={{ fontSize: 10, fontWeight: '700', color: '#25D366' }}>WA</Text>
                                                     </TouchableOpacity>
                                                     <TouchableOpacity 
                                                        style={[styles.miniActionBtn, { backgroundColor: '#3B82F615' }]}
                                                        onPress={() => {
                                                            setSelectedDealIds([deal._id]);
                                                            setSelectedChannels(['sms']);
                                                            setIsSendModalVisible(true);
                                                        }}
                                                     >
                                                         <Ionicons name="chatbubble-ellipses" size={14} color="#3B82F6" />
                                                         <Text style={{ fontSize: 10, fontWeight: '700', color: '#3B82F6' }}>SMS</Text>
                                                     </TouchableOpacity>
                                                     <TouchableOpacity 
                                                        style={[styles.miniActionBtn, { backgroundColor: '#8B5CF615' }]}
                                                        onPress={() => {
                                                            setSelectedDealIds([deal._id]);
                                                            setSelectedChannels(['email']);
                                                            setIsSendModalVisible(true);
                                                        }}
                                                     >
                                                         <Ionicons name="mail" size={14} color="#8B5CF6" />
                                                         <Text style={{ fontSize: 10, fontWeight: '700', color: '#8B5CF6' }}>Email</Text>
                                                     </TouchableOpacity>

                                                     {deal.lastDispatch && (
                                                         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: '#10B98115', borderColor: '#10B98130', borderWidth: 1 }}>
                                                             <Ionicons name="checkmark-done-circle" size={12} color="#10B981" />
                                                             <Text style={{ fontSize: 8, fontWeight: '800', color: '#10B981' }}>
                                                                 {new Date(deal.lastDispatch.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toUpperCase()}
                                                             </Text>
                                                         </View>
                                                     )}
                                                 </View>
                                             </TouchableOpacity>

                                             <View style={styles.matchRight}>
                                                 <Text style={[styles.matchPrice, { color: theme.primary }]}>₹{deal.price || deal.quotePrice || 0}</Text>
                                                 <View style={[styles.statusBadge, { backgroundColor: '#10B981' + '10' }]}>
                                                     <Text style={[styles.statusBadgeText, { color: '#10B981' }]}>{lv(deal.stage) || 'Active'}</Text>
                                                 </View>
                                             </View>
                                        </View>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 6. Inventory */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Owned / Associated Units</Text>
                            {Array.isArray(ownedInventory) && ownedInventory.length === 0 ? (
                                <View style={{ padding: 20, alignItems: 'center', justifyContent: 'center' }}>
                                    <Ionicons name="business-outline" size={40} color={theme.border} style={{ marginBottom: 10 }} />
                                    <Text style={[styles.emptyText, { fontSize: 13 }]}>No inventory linked to this contact.</Text>
                                </View>
                            ) : (
                                Array.isArray(ownedInventory) && ownedInventory.map((inv, i) => {
                                    const contactId = lead?.contactDetails?._id;
                                    const isOwner = Array.isArray(inv.owners) && inv.owners.some((o: any) => String(o._id || o) === String(contactId));
                                    
                                    return (
                                        <TouchableOpacity key={i} style={[styles.matchItem, { borderBottomWidth: 0, paddingVertical: 14, paddingHorizontal: 14, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC', borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.05)' : '#E2E8F0' }]} onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}>
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%' }}>
                                                <View style={{ flex: 1, paddingRight: 10 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                                        <View style={{ backgroundColor: theme.primary + '15', padding: 5, borderRadius: 6 }}>
                                                            <Ionicons name="business" size={14} color={theme.primary} />
                                                        </View>
                                                        <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text, letterSpacing: 0.3 }} numberOfLines={1}>
                                                            {String(inv.unitNumber || inv.unitNo || "Unit")}
                                                        </Text>
                                                    </View>
                                                    
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                                                        <Ionicons name="location-outline" size={12} color={theme.textLight} />
                                                        <Text style={{ fontSize: 13, color: theme.textSecondary, fontWeight: '600' }} numberOfLines={1}>
                                                            {lv(inv.projectName)}{inv.block ? ` • ${lv(inv.block)}` : ''}
                                                        </Text>
                                                    </View>
                                                    
                                                    {(inv.sizeLabel || inv.size) && (
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                                                            <Ionicons name="resize-outline" size={12} color={theme.textLight} />
                                                            <Text style={{ fontSize: 12, color: theme.textSecondary, fontWeight: '600' }} numberOfLines={1}>
                                                                {inv.sizeLabel || inv.size} {inv.sizeUnit ? `(${inv.sizeUnit})` : ''}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>
                                                
                                                <View style={{ alignItems: 'flex-end', justifyContent: 'space-between', height: '100%', minHeight: 65 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: isOwner ? theme.primary + '15' : '#F59E0B15' }}>
                                                        <Ionicons name={isOwner ? "key" : "people"} size={10} color={isOwner ? theme.primary : '#F59E0B'} style={{ marginRight: 4 }} />
                                                        <Text style={{ fontSize: 10, color: isOwner ? theme.primary : '#F59E0B', fontWeight: '800', letterSpacing: 0.5 }}>
                                                            {isOwner ? 'OWNER' : 'ASSOCIATE'}
                                                        </Text>
                                                    </View>
                                                    <Text style={{ fontSize: 16, fontWeight: '800', color: theme.text, marginTop: 'auto' }}>
                                                        ₹{inv.price ? Number(inv.price).toLocaleString('en-IN') : "N/A"}
                                                    </Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 7. Resources */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Documents</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-document?id=${id}&type=Lead`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {(!phase11Docs || phase11Docs.length === 0) ? (
                                <Text style={styles.emptyText}>No documents uploaded.</Text>
                            ) : (
                                phase11Docs.map((doc: NormalizedDocument, i: number) => {
                                    const docType = doc.source === 'phase11' ? (doc.originalData.metadata?.documentType || doc.originalData.metadata?.type || doc.name) : (doc.originalData.documentType || doc.name);
                                    const docNo = doc.source === 'phase11' ? (doc.originalData.metadata?.documentNo || doc.originalData.metadata?.documentNumber) : doc.originalData.documentNo;
                                    const lifecycle = getDocumentLifecycleInfo(doc);

                                    return (
                                        <View key={doc.id || i} style={[styles.docItem, { borderBottomColor: theme.border }]}>
                                            <Ionicons name={lifecycle.iconName} size={20} color={lifecycle.tintColor || theme.primary} />
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>{docType || "Document"}</Text>
                                                {(lifecycle.statusHint || docNo) && (
                                                    <Text style={[styles.docMeta, { color: lifecycle.tintColor || theme.textLight }]}>
                                                        {lifecycle.statusHint || docNo}
                                                    </Text>
                                                )}
                                            </View>
                                            <TouchableOpacity onPress={() => handleDocPreview(doc)}>
                                                {lifecycle.badgeLabel ? (
                                                    <Text style={{ fontSize: 10, fontWeight: '700', color: lifecycle.tintColor }}>{lifecycle.badgeLabel}</Text>
                                                ) : (
                                                    <Ionicons name="eye-outline" size={20} color={theme.primary} />
                                                )}
                                            </TouchableOpacity>
                                        </View>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

            </ScrollView>

            {/* Edit FAB */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: theme.primary, shadowColor: theme.primary }]}
                onPress={() => router.push(`/add-lead?id=${id}`)}
            >
                <Ionicons name="create" size={24} color="#fff" />
            </TouchableOpacity>

            {/* Stage Intel Modal */}
            <Modal
                visible={!!selectedStageIntel}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedStageIntel(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { backgroundColor: theme.card, maxHeight: '80%' }]}>
                        {selectedStageIntel && (
                            <>
                                <View style={styles.modalHeader}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: selectedStageIntel.color }} />
                                        <Text style={[styles.modalTitle, { color: theme.text }]}>{selectedStageIntel.label} Stage Journey</Text>
                                    </View>
                                    <TouchableOpacity onPress={() => setSelectedStageIntel(null)}>
                                        <Ionicons name="close" size={24} color={theme.textLight} />
                                    </TouchableOpacity>
                                </View>
                                
                                <View style={{ flexDirection: 'row', gap: 20, marginBottom: 15 }}>
                                    <View>
                                        <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: '700' }}>DAYS IN STAGE</Text>
                                        <Text style={{ fontSize: 16, color: theme.text, fontWeight: '800' }}>{selectedStageIntel.days}</Text>
                                    </View>
                                    <View>
                                        <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: '700' }}>ACTIVITIES</Text>
                                        <Text style={{ fontSize: 16, color: theme.text, fontWeight: '800' }}>{selectedStageIntel.activities.length}</Text>
                                    </View>
                                </View>

                                <ScrollView style={{ marginTop: 10 }} showsVerticalScrollIndicator={false}>
                                    {selectedStageIntel.activities.length === 0 ? (
                                        <View style={{ padding: 20, alignItems: 'center' }}>
                                            <Ionicons name="flag-outline" size={40} color={theme.textLight} />
                                            <Text style={{ color: theme.textLight, marginTop: 10, fontWeight: '600' }}>No recorded activities for this stage.</Text>
                                        </View>
                                    ) : (
                                        selectedStageIntel.activities.map((act: any, i: number) => {
                                            const isLast = i === selectedStageIntel.activities.length - 1;
                                            return (
                                                <View key={act._id || i} style={{ flexDirection: 'row', marginBottom: isLast ? 0 : 20 }}>
                                                    <View style={{ width: 2, backgroundColor: isLast ? 'transparent' : theme.border, alignItems: 'center', marginRight: 15 }}>
                                                        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.primary, position: 'absolute', top: 4 }} />
                                                    </View>
                                                    <View style={{ flex: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.border }}>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                                                            <Text style={{ color: theme.text, fontWeight: '800', fontSize: 14 }}>{act.type || 'Interaction'}</Text>
                                                            <Text style={{ color: theme.textLight, fontSize: 11 }}>{new Date(act.timestamp || act.createdAt).toLocaleDateString()}</Text>
                                                        </View>
                                                        {act.notes ? <Text style={{ color: theme.textLight, fontSize: 13, marginTop: 4 }}>{act.notes}</Text> : null}
                                                    </View>
                                                </View>
                                            )
                                        })
                                    )}
                                </ScrollView>
                            </>
                        )}
                    </View>
                </View>
            </Modal>

            {/* Manual Match Dispatch Modal */}
            <Modal
                visible={isSendModalVisible}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setIsSendModalVisible(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>Dispatch Property Details</Text>
                            <TouchableOpacity onPress={() => setIsSendModalVisible(false)}>
                                <Ionicons name="close" size={24} color={theme.textLight} />
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.modalSubTitle, { color: theme.textLight }]}>
                            Select channels to share this property information through the CRM Marketing Engine.
                        </Text>

                        {[
                            { id: 'whatsapp', label: 'WhatsApp API', icon: 'logo-whatsapp', color: '#128C7E' },
                            { id: 'email', label: 'Corporate Email', icon: 'mail', color: '#8B5CF6' },
                            { id: 'sms', label: 'SMS Gateway', icon: 'chatbubble-ellipses', color: '#3B82F6' },
                            { id: 'rcs', label: 'RCS Rich Messaging', icon: 'flash', color: '#F59E0B' }
                        ].map(ch => (
                            <TouchableOpacity 
                                key={ch.id} 
                                style={[
                                    styles.channelOption, 
                                    { borderColor: theme.border },
                                    selectedChannels.includes(ch.id) && { borderColor: theme.primary, backgroundColor: theme.primary + '05' }
                                ]}
                                onPress={() => {
                                    if (selectedChannels.includes(ch.id)) {
                                        setSelectedChannels(selectedChannels.filter(c => c !== ch.id));
                                    } else {
                                        setSelectedChannels([...selectedChannels, ch.id]);
                                    }
                                }}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                    <Ionicons name={ch.icon as any} size={20} color={ch.color} />
                                    <Text style={[styles.channelLabel, { color: theme.text }]}>{ch.label}</Text>
                                </View>
                                <Ionicons 
                                    name={selectedChannels.includes(ch.id) ? "checkbox" : "square-outline"} 
                                    size={20} 
                                    color={selectedChannels.includes(ch.id) ? theme.primary : theme.textLight} 
                                />
                            </TouchableOpacity>
                        ))}

                        <TouchableOpacity 
                            style={[styles.confirmBtn, { backgroundColor: theme.primary, opacity: isSending || selectedChannels.length === 0 ? 0.6 : 1 }]}
                            disabled={isSending || selectedChannels.length === 0}
                            onPress={async () => {
                                setIsSending(true);
                                try {
                                    await api.post('/marketing/send-manual', {
                                        leadId: id,
                                        dealIds: selectedDealIds,
                                        toggles: {
                                            whatsapp: selectedChannels.includes('whatsapp'),
                                            email: selectedChannels.includes('email'),
                                            sms: selectedChannels.includes('sms'),
                                            rcs: selectedChannels.includes('rcs')
                                        }
                                    });
                                    setIsSendModalVisible(false);
                                    Alert.alert("Success", `Dispatched ${selectedDealIds.length} properties to client successfully.`);
                                    setSelectedDealIds([]); // Clear after success
                                } catch (err) {
                                    console.error("Match Send Error:", err);
                                    Alert.alert("Error", "Failed to dispatch matching details.");
                                } finally {
                                    setIsSending(false);
                                }
                            }}
                        >
                            {isSending ? (
                                <ActivityIndicator color="#fff" />
                            ) : (
                                <Text style={styles.confirmBtnText}>Launch Dispatch to Lead</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    bulkSendBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, shadowOpacity: 0.2, shadowRadius: 4, elevation: 3 },
    bulkSendBtnText: { color: '#fff', fontSize: 11, fontWeight: '900' },
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    noData: { fontSize: 16, fontWeight: '700' },

    headerCard: { borderBottomLeftRadius: 30, borderBottomRightRadius: 30, elevation: 12, shadowOpacity: 0.1, shadowRadius: 15, paddingBottom: 8 },
    headerTop: { flexDirection: 'row', alignItems: 'center', padding: 20, gap: 15 },
    backBtnCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.05)', justifyContent: 'center', alignItems: 'center' },
    headerTitleContainer: { flex: 1 },
    headerNamePremium: { fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
    headerBadgeRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
    miniBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    miniBadgeText: { fontSize: 10, fontWeight: '700' },

    scoreContainer: { alignItems: 'center', justifyContent: 'center' },
    scoreRing: { width: 48, height: 48, borderRadius: 24, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
    scoreValue: { fontSize: 20, fontWeight: '900' },
    scoreLabel: { fontSize: 7, fontWeight: '900', marginTop: -2 },

    strategyBar: { flexDirection: 'row', paddingVertical: 15, paddingHorizontal: 20, borderTopWidth: 1, borderBottomWidth: 1, marginTop: 5 },
    strategyBlock: { flex: 1 },
    strategyLabel: { fontSize: 9, fontWeight: '900', letterSpacing: 1, marginBottom: 4 },
    strategyValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    strategyValue: { fontSize: 13, fontWeight: '800' },
    strategyDivider: { width: 1, height: '100%', marginHorizontal: 15 },

    marketingRow: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 12, gap: 10, flexWrap: 'wrap' },
    marketingPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
    marketingText: { fontSize: 11, fontWeight: '800' },
    marketingSubText: { fontSize: 9, fontWeight: '600', marginLeft: 4 },

    enterpriseArrow: { 
        width: 130, 
        padding: 12, 
        borderRadius: 16, 
        borderWidth: 1, 
        position: 'relative',
        overflow: 'hidden'
    },
    pulseDot: { 
        position: 'absolute', 
        top: 8, 
        right: 8, 
        width: 6, 
        height: 6, 
        borderRadius: 3, 
        opacity: 0.6 
    },
    actionRibbonContainer: { 
        marginHorizontal: 20, 
        marginTop: 15, 
        borderRadius: 22, 
        borderWidth: 1, 
        overflow: 'hidden',
        paddingVertical: 14,
        paddingHorizontal: 10
    },
    actionRibbonScroll: { 
        flexGrow: 1,
        justifyContent: 'center', 
        gap: 24, 
        paddingHorizontal: 15 
    },
    ribbonBtn: { 
        width: 44,
        height: 44,
        borderRadius: 14,
        justifyContent: 'center',
        alignItems: 'center',
        elevation: 2,
        shadowOpacity: 0.1,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 }
    },

    tabsScroll: { paddingHorizontal: 16 },
    tabItem: { paddingVertical: 12, marginRight: 24, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabLabel: { fontSize: 13, fontWeight: '700' },

    tabContent: { width: SCREEN_WIDTH, flex: 1 },
    innerScroll: { padding: 20 },
    card: { borderRadius: 20, padding: 16, marginBottom: 16, borderWidth: 1 },
    cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 16 },
    sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },

    infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1 },
    infoLabel: { fontSize: 13, fontWeight: "600" },
    infoValue: { fontSize: 13, fontWeight: "700" },

    fullAddressText: { fontSize: 12, fontStyle: 'italic', marginTop: 12, lineHeight: 18 },
    emptyText: { textAlign: 'center', padding: 20, fontSize: 13 },

    timelineItem: { paddingLeft: 20, borderLeftWidth: 2, paddingBottom: 20 },
    timelineDot: { width: 10, height: 10, borderRadius: 5, position: 'absolute', left: -6, top: 4, justifyContent: 'center', alignItems: 'center' },
    timelineBody: { padding: 12, borderRadius: 12 },
    timelineHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    timelineType: { fontSize: 10, fontWeight: '900' },
    timelineDate: { fontSize: 10 },
    timelineSubject: { fontSize: 13, fontWeight: '700' },
    timelineNote: { fontSize: 11, marginTop: 4 },

    matchItem: { flexDirection: 'row', paddingVertical: 18, borderBottomWidth: 1 },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 14, fontWeight: '800' },
    matchProject: { fontSize: 12, fontWeight: '600', marginTop: 2 },
    matchDetailTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
    matchDetailTag: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    matchDetailTagText: { fontSize: 9, fontWeight: '800' },
    
    scorePill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
    scorePillText: { fontSize: 10, fontWeight: '900' },

    miniActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
    
    matchRight: { alignItems: 'flex-end', justifyContent: 'center', marginLeft: 10, gap: 8 },
    matchPrice: { fontSize: 15, fontWeight: '900' },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    statusBadgeText: { fontSize: 10, fontWeight: '800' },
    fab: {
        position: 'absolute',
        bottom: 30,
        right: 20,
        width: 56,
        height: 56,
        borderRadius: 28,
        justifyContent: 'center',
        alignItems: 'center',
        elevation: 8,
        shadowOpacity: 0.4,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
    },
    // Mini Send Button for Matches
    miniSendBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        marginTop: 12,
        alignSelf: 'flex-start',
    },
    miniSendBtnText: {
        color: '#fff',
        fontSize: 12,
        fontWeight: '800'
    },
    // Modal Styles
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end'
    },
    modalContent: {
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        padding: 24,
        paddingBottom: 40
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '900'
    },
    modalSubTitle: {
        fontSize: 13,
        lineHeight: 18,
        marginBottom: 20
    },
    channelOption: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderRadius: 16,
        borderWidth: 1.5,
        marginBottom: 10
    },
    channelLabel: {
        fontSize: 14,
        fontWeight: '700'
    },
    launchBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingVertical: 16,
        borderRadius: 18,
        marginTop: 15,
        elevation: 4,
        shadowOpacity: 0.3,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 }
    },
    launchBtnText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '900'
    },
    // Intelligence Styles
    intelGrid: { flexDirection: 'row', gap: 12, marginVertical: 15 },
    intelBox: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.02)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.05)' },
    intelLabel: { fontSize: 8, fontWeight: '800', letterSpacing: 0.5, marginBottom: 4 },
    intelValue: { fontSize: 13, fontWeight: '900' },
    playbook: { padding: 12, borderRadius: 12, borderWidth: 1, marginTop: 5 },
    playbookTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
    playbookText: { fontSize: 13, fontWeight: '700', lineHeight: 18 },
    probRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    probDot: { width: 8, height: 8, borderRadius: 4 },
    probLabel: { flex: 1, fontSize: 12, fontWeight: '700' },
    probVal: { fontSize: 11, fontWeight: '800' },
    riskIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    riskStatus: { fontSize: 15, fontWeight: '900' },
    riskReason: { fontSize: 12, fontWeight: '600' },
    docItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
    docInfo: { flex: 1 },
    docName: { fontSize: 13, fontWeight: '600' },
    docMeta: { fontSize: 11, marginTop: 2 },
    confirmBtn: { padding: 14, borderRadius: 12, alignItems: 'center', marginTop: 15 },
    confirmBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' }
});
