import { useCallback, useEffect, useState, useRef } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    ActivityIndicator, Linking, Alert, SafeAreaView, Animated, Dimensions
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { getContactById } from "@/services/contacts.service";
import { getActivities, getOrCreateCallActivity, getUnifiedTimeline } from "@/services/activities.service";
import { getInventoryByContact, getInventoryHistoryByContact } from "@/services/inventory.service";
import { getDeals } from "@/services/deals.service";
import { useLookup } from "@/context/LookupContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { formatSize, getSizeLabel } from "@/utils/format.utils";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_contact_detail_";

const TABS = ["Details", "Activities", "Deals", "Inventory", "History", "Resources"];

function lv(field: unknown): any {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") return "—";
    
    // Handle array of objects/strings (Multi-team support)
    if (Array.isArray(field)) {
        if (field.length === 0) return "—";
        return field.map(item => lv(item)).filter(v => v !== "—");
    }

    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field && (field as any).lookup_value) return (field as any).lookup_value;
        if ("fullName" in field && (field as any).fullName) return (field as any).fullName;
        if ("name" in field && (field as any).name) return (field as any).name;
    }
    const str = String(field).trim();
    return str || "—";
}

function formatTimeAgo(dateString?: string) {
    if (!dateString) return "Never";
    const date = new Date(dateString);
    const now = new Date();
    const diffInSecs = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diffInSecs < 60) return "Just now";
    if (diffInSecs < 3600) return `${Math.floor(diffInSecs / 60)}m ago`;
    if (diffInSecs < 86400) return `${Math.floor(diffInSecs / 3600)}h ago`;
    return `${Math.floor(diffInSecs / 86400)}d ago`;
}

function getContactScore(contact: any, activities: any[], isDark = false) {
    let score = 50;
    if (activities.length > 5) score += 20;
    if (contact.phones?.length > 1) score += 10;
    if (contact.emails?.length > 0) score += 10;

    score = Math.min(score, 100);
    const color = score > 80 ? "#10B981" : score > 50 ? "#F59E0B" : "#EF4444";
    const bgOpacity = isDark ? '20' : '15';
    return { val: score, color, bg: color + bgOpacity };
}

function getContactInsight(contact: any, activities: any[]) {
    if (activities.length === 0) return "First contact pending. Initiate a warm intro via WhatsApp.";
    const lastActivity = activities[0];
    const daysSince = Math.floor((Date.now() - new Date(lastActivity.dueDate).getTime()) / 86400000);
    if (daysSince > 30) return "Stale contact. Reach out to stay relevant.";
    if (contact.tags?.includes("Hot")) return "High value contact. Prioritize all interactions.";
    return "Consistently active contact. Maintain professional rapport.";
}

function InfoRow({ label, value, accent, icon }: { label: string; value: string; accent?: boolean; icon?: any }) {
    const { theme } = useTheme();
    if (!value || value === "—") return null;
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

export default function ContactDetailScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme } = useTheme();
    const { trackCall } = useCallTracking();
    const { getLookupValue } = useLookup();
    const [contact, setContact] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [ownedInventory, setOwnedInventory] = useState<any[]>([]);
    const [historyInventory, setHistoryInventory] = useState<any[]>([]);
    const [deals, setDeals] = useState<any[]>([]);

    // Derive legacy docs first
    const contactLegacyDocs = Array.isArray(contact?.documents) ? contact.documents : [];
    const invLegacyDocs = (ownedInventory || []).reduce((acc: any[], inv: any) => {
        const docs = (Array.isArray(inv.inventoryDocuments) ? inv.inventoryDocuments : []).map((d: any) => ({
            ...d,
            projectName: inv.projectName,
            block: inv.block,
            unitNumber: inv.unitNumber || inv.unitNo,
            isInventoryDoc: true
        }));
        return [...acc, ...docs];
    }, []);
    const aggregatedLegacyDocs = [...contactLegacyDocs, ...invLegacyDocs];

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Contact",
        entityId: id as string,
        legacyDocuments: aggregatedLegacyDocs
    });
    const hasFocusedDocsRef = useRef<boolean>(false);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState(0);
    const lastFetchRef = useRef<number>(0);

    const scrollX = useRef(new Animated.Value(0)).current;
    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;

    const fetchData = useCallback(async (isRefresh = false) => {
        if (!id) return;
        const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
        const now = Date.now();
        if (!isRefresh && lastFetchRef.current && (now - lastFetchRef.current < 120000)) return;

        try {
            if (loading) {
                const cachedData = await AsyncStorage.getItem(cacheKey);
                if (cachedData) {
                    const parsed = JSON.parse(cachedData);
                    setContact(parsed.contact);
                    setActivities(parsed.activities);
                    setOwnedInventory(parsed.ownedInventory);
                    setHistoryInventory(parsed.historyInventory || []);
                    setDeals(parsed.deals || []);
                    setLoading(false);
                    Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
                }
            }

            // Define safe fetch wrappers
            const safeFetch = async (promise: Promise<any>, fallback: any, name: string) => {
                try {
                    const res = await promise;
                    // Handle both { records } and { data } patterns
                    if (res?.records) return res.records;
                    if (res?.data) return res.data;
                    return res || fallback;
                } catch (err: any) {
                    console.warn(`[ContactDetail] Fetch failed for ${name}:`, err.message, err.response?.status);
                    return fallback;
                }
            };

            const contactTask = getContactById(id as string).then(res => res?.data ?? res);
            const timelineTask = getUnifiedTimeline("contact", id as string).then(res => (Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : [])));
            
            const [currentContact, currentActivities] = await Promise.all([
                contactTask.catch(e => { console.error("Contact fetch failed:", e.message); return null; }),
                timelineTask.catch(e => { console.error("Timeline fetch failed:", e.message); return []; })
            ]);

            if (currentContact) {
                setContact(currentContact);
            }

            setActivities(currentActivities);

            // Fetch secondary data in parallel but safely
            const [currentInventory, currentHistory, currentDeals] = await Promise.all([
                safeFetch(getInventoryByContact(id as string), [], "Inventory"),
                safeFetch(getInventoryHistoryByContact(id as string), [], "History"),
                safeFetch(getDeals({ contactId: id as string }), [], "Deals")
            ]);

            setOwnedInventory(currentInventory);
            setHistoryInventory(currentHistory);
            setDeals(currentDeals);
            lastFetchRef.current = Date.now();

            AsyncStorage.setItem(cacheKey, JSON.stringify({
                contact: currentContact || contact,
                activities: currentActivities,
                ownedInventory: currentInventory,
                historyInventory: currentHistory,
                deals: currentDeals,
                timestamp: Date.now()
            })).catch(e => console.warn("Cache save error:", e));

            if (loading) {
                Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
            }
        } catch (error: any) {
            console.error("Contact Detail Fetch error:", error.message, error.response?.status);
        } finally {
            setLoading(false);
        }
    }, [id, loading, fadeAnim]);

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

    if (loading) return <View style={[styles.center, { backgroundColor: theme.background }]}><ActivityIndicator size="large" color={theme.primary} /></View>;
    if (!contact) return <View style={[styles.center, { backgroundColor: theme.background }]}><Text style={[styles.noData, { color: theme.textLight }]}>Contact not found</Text></View>;

    const firstName = contact.name ?? "";
    const lastName = contact.surname ?? "";
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || "Unknown";
    const initials = (firstName[0] ?? "") + (lastName[0] ?? firstName[1] ?? "");
    const phone = contact.phones?.[0]?.number ?? "";
    const email = contact.emails?.[0]?.address ?? "";
    const isDark = theme.background === '#0F172A';
    const score = getContactScore(contact, activities, isDark);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            {/* Premium SaaS Header */}
            <SafeAreaView style={[styles.headerCard, { backgroundColor: theme.card }]}>
                <View style={[styles.headerTop, { backgroundColor: isDark ? theme.glassBg : theme.card }]}>
                    <TouchableOpacity 
                        onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts")} 
                        style={[styles.backBtnCircle, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }]}
                    >
                        <Ionicons name="chevron-back" size={22} color={theme.text} />
                    </TouchableOpacity>
                    <View style={styles.headerTitleContainer}>
                        <Text style={[styles.headerNamePremium, { color: theme.text }]} numberOfLines={1}>{fullName}</Text>
                        <View style={styles.headerBadgeRow}>
                            <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : theme.primary + '20' }]}>
                                <Text style={[styles.miniBadgeText, { color: isDark ? theme.textSecondary : theme.primary }]}>{phone}</Text>
                            </View>
                            {!!email && (
                                <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : theme.border + '40' }]}>
                                    <Text style={[styles.miniBadgeText, { color: theme.textLight }]}>{email}</Text>
                                </View>
                            )}
                        </View>
                    </View>
                    <View style={styles.scoreContainer}>
                        <View style={[styles.scoreRing, { borderColor: score.color + '40' }]}>
                            <Text style={[styles.scoreValue, { color: score.color }]}>{score.val}</Text>
                            <Text style={[styles.scoreLabel, { color: theme.textLight }]}>INSIGHT</Text>
                        </View>
                    </View>
                </View>

                {/* Information Strategy Bar */}
                <View style={[styles.strategyBar, { borderTopColor: theme.border, borderBottomColor: theme.border }]}>
                    <View style={styles.strategyBlock}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight }]}>RELATION</Text>
                        <View style={styles.strategyValueRow}>
                            <Ionicons name="people-circle" size={14} color={theme.primary} />
                            <Text style={[styles.strategyValue, { color: theme.text }]} numberOfLines={1}>
                                {lv(contact.status) || "Lead"}
                            </Text>
                        </View>
                    </View>

                    <View style={[styles.strategyDivider, { backgroundColor: theme.border }]} />

                    <View style={styles.strategyBlock}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight }]}>ASSIGNMENT</Text>
                        <View style={[styles.strategyValueRow, { alignItems: 'center' }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.strategyValue, { color: theme.text, fontSize: 13 }]} numberOfLines={1}>
                                    {contact.assignment?.assignedTo?.fullName || contact.assignment?.assignedTo?.name || contact.assignedTo?.fullName || contact.assignedTo?.name || contact.owner?.fullName || contact.owner?.name || "Unassigned"}
                                </Text>
                                <Text style={{ fontSize: 9, color: theme.textLight, fontWeight: '700' }} numberOfLines={1}>
                                    {lv(contact.teams?.[0] || contact.team) || "Standard Team"}
                                </Text>
                            </View>
                            <View style={{ width: 1, height: 20, backgroundColor: theme.border, marginHorizontal: 10 }} />
                            {(() => {
                                const v = (contact.visibleTo || contact.assignment?.visibleTo || 'Everyone').toLowerCase();
                                let icon: any = "earth";
                                let color = "#10B981";
                                if (v === 'private') { icon = "lock-closed"; color = "#EF4444"; }
                                else if (v === 'team') { icon = "people"; color = "#3B82F6"; }
                                return <Ionicons name={icon} size={16} color={color} />;
                            })()}
                        </View>
                    </View>
                </View>

                {/* Marketing & Acquisition Row */}
                <View style={styles.marketingRow}>
                    <View style={[styles.marketingPill, { backgroundColor: theme.primary + '10' }]}>
                        <Ionicons name="megaphone" size={12} color={theme.primary} />
                        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                            <Text style={[styles.marketingText, { color: theme.primary }]}>
                                {getLookupValue("Source", contact.source) || "Direct"}
                            </Text>
                            {!!(lv(contact.subSource) || lv(contact.contactDetails?.subSource)) && (
                                <Text style={[styles.marketingSubText, { color: theme.primary + '80' }]}>
                                    {` • ${lv(contact.subSource) || lv(contact.contactDetails?.subSource)}`}
                                </Text>
                            )}
                        </View>
                    </View>

                    {contact.tags && contact.tags.length > 0 && (
                        <View style={[styles.marketingPill, { backgroundColor: isDark ? 'rgba(124, 58, 237, 0.15)' : '#7C3AED' + '10' }]}>
                            <Ionicons name="pricetag" size={12} color={isDark ? '#A78BFA' : "#7C3AED"} />
                            <Text style={[styles.marketingText, { color: isDark ? '#A78BFA' : '#7C3AED' }]}>
                                {contact.tags[0]}
                            </Text>
                        </View>
                    )}
                </View>

                {/* Professional Action Hub */}
                <View style={styles.modernActionHub}>
                    {[
                        { icon: 'call', color: theme.primary, onPress: () => trackCall(phone, id!, "Contact", fullName) },
                        { icon: 'chatbubble-ellipses', color: isDark ? '#3B82F6' : '#3B82F6', onPress: () => Linking.openURL(`sms:${phone.replace(/\D/g, "")}`) },
                        { icon: 'logo-whatsapp', color: '#128C7E', onPress: () => Linking.openURL(`https://wa.me/${phone.replace(/\D/g, "")}`) },
                        { icon: 'mail', color: isDark ? '#F87171' : '#EA4335', onPress: () => Linking.openURL(`mailto:${email}`) },
                        { icon: 'calendar', color: isDark ? '#818CF8' : '#6366F1', onPress: () => router.push(`/add-activity?id=${id}&type=Contact`) },
                    ].map((action, i) => (
                        <TouchableOpacity key={i} style={[styles.modernHubBtn, { backgroundColor: action.color }]} onPress={action.onPress}>
                            <Ionicons name={action.icon as any} size={20} color="#fff" />
                        </TouchableOpacity>
                    ))}
                </View>

                {/* Swipeable Tabs Navigation */}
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
                {/* 1. Details */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        {/* AI Insight Card */}
                        <View style={[styles.insightCard, { backgroundColor: theme.primary + (isDark ? '15' : '08'), borderColor: theme.primary + '25' }]}>
                            <View style={[styles.insightIconBox, { backgroundColor: theme.primary + '20' }]}>
                                <Ionicons name="sparkles-outline" size={16} color={theme.primary} />
                            </View>
                            <Text style={[styles.insightText, { color: theme.text }]}>{getContactInsight(contact, activities)}</Text>
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Communication Details</Text>
                            {contact.phones?.map((p: any, i: number) => (
                                <InfoRow key={`p-${i}`} label={i === 0 ? "Primary Mobile" : `Phone ${i + 1}`} value={p.number} icon="call-outline" accent />
                            ))}
                            {contact.emails?.map((e: any, i: number) => (
                                <InfoRow key={`e-${i}`} label={i === 0 ? "Primary Email" : `Email ${i + 1}`} value={e.address} icon="mail-outline" />
                            ))}
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Professional Details</Text>
                            <InfoRow label="Company" value={contact.company} icon="business-outline" />
                            <InfoRow label="Work Office" value={contact.workOffice} icon="location-outline" />
                            <InfoRow label="Profession" value={getLookupValue("ProfessionalCategory", contact.professionCategory)} icon="briefcase-outline" />
                            <InfoRow label="Specialization" value={getLookupValue("ProfessionalSubCategory", contact.professionSubCategory)} icon="ribbon-outline" />
                            <InfoRow label="Designation" value={getLookupValue("ProfessionalDesignation", contact.designation)} icon="medal-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Personal & Management</Text>
                            <InfoRow label="Gender" value={contact.gender} icon="person-outline" />
                            <InfoRow label="Owner" value={getLookupValue("Owner", contact.owner)} icon="shield-checkmark-outline" />
                            <InfoRow label="Assigned To" value={lv(contact.assignment?.assignedTo) || lv(contact.assignedTo)} icon="person-circle-outline" />
                            <InfoRow label="Created On" value={new Date(contact.createdAt).toLocaleDateString()} icon="calendar-outline" />
                            {contact.tags && contact.tags.length > 0 && (
                                <View style={styles.tagRow}>
                                    {contact.tags.map((tag: any, i: number) => (
                                        <View key={i} style={[styles.tag, { backgroundColor: theme.primary + '15' }]}>
                                            <Text style={[styles.tagText, { color: theme.primary }]}>{tag}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 2. Activities */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Activity History</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-activity?id=${id}&type=Contact`)}>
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
                                                        {isAudit ? "AUDIT LOG" : act.type.toUpperCase()}
                                                    </Text>
                                                    <Text style={styles.timelineDate}>{new Date(act.timestamp || act.createdAt).toLocaleDateString()}</Text>
                                                </View>
                                                <Text style={[styles.timelineSubject, { color: theme.text }]}>{act.title || act.subject}</Text>
                                                {!!(act.description || act.details?.note) && (
                                                    <Text style={[styles.timelineNote, { color: theme.textLight }]}>
                                                        {act.description || act.details?.note}
                                                    </Text>
                                                )}
                                                {!!act.actor && <Text style={{ fontSize: 9, color: theme.textLight, marginTop: 4 }}>By {act.actor}</Text>}
                                                {!isAudit && act.status !== 'Completed' && (
                                                    <TouchableOpacity
                                                        onPress={() => router.push({
                                                            pathname: '/outcome',
                                                            params: {
                                                                id: act._id,
                                                                entityId: id,
                                                                entityType: 'Contact',
                                                                entityName: fullName,
                                                                actType: act.type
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

                {/* 3. Deals */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Associated Pipeline Deals</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-deal?contactId=${id}`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ New Deal</Text>
                                </TouchableOpacity>
                            </View>
                            {Array.isArray(deals) && deals.length === 0 ? (
                                <Text style={styles.emptyText}>No active or past deals found for this contact.</Text>
                            ) : (
                                Array.isArray(deals) && deals.map((deal, i) => (
                                    <TouchableOpacity key={i} style={[styles.matchItem, { borderBottomColor: theme.border }]} onPress={() => router.push(`/deal-detail?id=${deal._id}`)}>
                                        <View style={styles.matchLeft}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>{deal.dealId || "Deal"}</Text>
                                                <View style={[styles.relationBadge, { backgroundColor: theme.primary + '10' }]}>
                                                    <Text style={{ fontSize: 9, color: theme.primary, fontWeight: '800' }}>{lv(deal.stage).toUpperCase()}</Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.matchProject, { color: theme.textLight }]}>
                                                {deal.projectName}{deal.unitNo ? ` • ${deal.unitNo}` : ""}{deal.block ? ` • ${deal.block}` : ""}
                                            </Text>
                                        </View>
                                        <View style={styles.matchRight}>
                                            <Text style={{ fontSize: 17, fontWeight: '900', color: theme.text }}>₹{(deal.price || deal.amount || 0).toLocaleString()}</Text>
                                            <Text style={{ fontSize: 9, color: theme.textLight }}>{new Date(deal.createdAt).toLocaleDateString()}</Text>
                                        </View>
                                    </TouchableOpacity>
                                ))
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 4. Inventory */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Owned / Associated Units</Text>
                            {Array.isArray(ownedInventory) && ownedInventory.length === 0 ? (
                                <Text style={styles.emptyText}>No inventory linked to this contact.</Text>
                            ) : (
                                Array.isArray(ownedInventory) && ownedInventory.map((inv, i) => (
                                    <TouchableOpacity key={i} style={[styles.matchItem, { borderBottomColor: theme.border }]} onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}>
                                        <View style={styles.matchLeft}>
                                            <Text style={[styles.matchUnit, { color: theme.text }]}>{inv.unitNumber || inv.unitNo}</Text>
                                            <Text style={[styles.matchProject, { color: theme.textLight }]}>{inv.projectName} • {inv.block}</Text>
                                        </View>
                                        <View style={styles.matchRight}>
                                            <View style={[styles.relationBadge, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.15)' : theme.primary + '10' }]}>
                                                <Text style={{ fontSize: 10, color: isDark ? '#60A5FA' : theme.primary, fontWeight: '700' }}>OWNER</Text>
                                            </View>
                                        </View>
                                    </TouchableOpacity>
                                ))
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 5. History */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Previous Ownership History</Text>
                            {Array.isArray(historyInventory) && historyInventory.length === 0 ? (
                                <Text style={styles.emptyText}>No previous ownership records found.</Text>
                            ) : (
                                Array.isArray(historyInventory) && historyInventory.map((inv, i) => {
                                    // Find relevant history entry
                                    const histEntry = inv.ownerHistory?.find((h: any) => h.contactId === id || h.contactMobile === phone);
                                    return (
                                        <TouchableOpacity key={i} style={[styles.matchItem, { borderBottomColor: theme.border }]} onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}>
                                            <View style={styles.matchLeft}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>{inv.unitNumber || inv.unitNo}</Text>
                                                <Text style={[styles.matchProject, { color: theme.textLight }]}>{inv.projectName} • {inv.block}</Text>
                                                {!!histEntry && (
                                                    <Text style={{ fontSize: 9, color: theme.textLight, marginTop: 2 }}>
                                                        Record: {histEntry.type} on {new Date(histEntry.date).toLocaleDateString()}
                                                    </Text>
                                                )}
                                            </View>
                                            <View style={styles.matchRight}>
                                                <View style={[styles.relationBadge, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#EF4444' + '10' }]}>
                                                    <Text style={{ fontSize: 10, color: isDark ? '#F87171' : '#EF4444', fontWeight: '700' }}>HISTORICAL</Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 6. Documents */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Contact Documents</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-document?id=${id}&type=Contact`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {(() => {
                                if (!phase11Docs || phase11Docs.length === 0) {
                                    return <Text style={styles.emptyText}>No documents uploaded for this contact or their properties.</Text>;
                                }

                                return phase11Docs.map((doc: NormalizedDocument, i: number) => {
                                    const meta = doc.source === 'phase11' ? doc.originalData.metadata : doc.originalData;
                                    const isInventoryDoc = !!meta?.isInventoryDoc || !!meta?.projectName || doc.originalData.isInventoryDoc;
                                    const docType = lv(meta?.documentType) || lv(meta?.documentName) || doc.name;
                                    const docNo = meta?.documentNo || meta?.documentNumber;
                                    const category = lv(meta?.documentCategory);
                                    const lifecycle = getDocumentLifecycleInfo(doc);

                                    return (
                                        <View key={doc.id || i} style={[styles.docItem, { borderBottomColor: theme.border }]}>
                                            <View style={[styles.docIcon, { backgroundColor: (lifecycle.tintColor || theme.primary) + (isDark ? '25' : '15') }]}>
                                                <Ionicons name={lifecycle.category !== 'active' ? lifecycle.iconName : (isInventoryDoc ? "business" : "document-text")} size={20} color={lifecycle.tintColor || theme.primary} />
                                            </View>
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Unnamed Document"}
                                                </Text>
                                                <Text style={[styles.docMeta, { color: lifecycle.tintColor || theme.textLight }]}>
                                                    {lifecycle.statusHint ? lifecycle.statusHint : (
                                                        <>
                                                            {docNo ? `No: ${docNo}` : ""}
                                                            {category ? ` • ${category}` : ""}
                                                            {isInventoryDoc && <Text style={{ color: theme.primary, fontWeight: '700' }}> • Property Doc</Text>}
                                                        </>
                                                    )}
                                                </Text>
                                                {meta?.projectName && <Text style={[styles.docMeta, { color: theme.textLight }]}>{meta.projectName} {meta.block ? `| ${meta.block}` : ''} {meta.unitNumber ? `| Unit ${meta.unitNumber}` : ''}</Text>}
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
                                });
                            })()}
                        </View>
                    </ScrollView>
                </View>
            </ScrollView>

            {/* Edit FAB */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: theme.primary, shadowColor: theme.primary }]}
                onPress={() => router.push(`/add-contact?id=${id}`)}
            >
                <Ionicons name="create" size={24} color="#fff" />
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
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
    scoreRing: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
    scoreValue: { fontSize: 18, fontWeight: '900' },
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

    modernActionHub: { flexDirection: 'row', justifyContent: 'center', gap: 20, paddingVertical: 15 },
    modernHubBtn: { width: 50, height: 50, borderRadius: 25, justifyContent: 'center', alignItems: 'center', elevation: 8, shadowOpacity: 0.3, shadowRadius: 10 },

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

    insightCard: { padding: 16, borderRadius: 18, borderLeftWidth: 4, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
    insightIconBox: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    insightText: { flex: 1, fontSize: 13, fontWeight: "600", lineHeight: 18 },

    emptyText: { textAlign: 'center', color: '#94A3B8', padding: 20, fontSize: 13 },

    timelineItem: { paddingLeft: 20, borderLeftWidth: 2, paddingBottom: 20 },
    timelineDot: { width: 10, height: 10, borderRadius: 5, position: 'absolute', left: -6, top: 4, justifyContent: 'center', alignItems: 'center' },
    timelineBody: { padding: 12, borderRadius: 12 },
    timelineHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    timelineType: { fontSize: 10, fontWeight: '900' },
    timelineDate: { fontSize: 10, color: '#94A3B8' },
    timelineSubject: { fontSize: 13, fontWeight: '700' },
    timelineNote: { fontSize: 11, marginTop: 4 },

    matchItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1 },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 14, fontWeight: '800' },
    matchProject: { fontSize: 11 },
    matchRight: { alignItems: 'flex-end' },
    relationBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
    tagText: { fontSize: 12, fontWeight: "700" },

    docItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
    docIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    docInfo: { flex: 1 },
    docName: { fontSize: 14, fontWeight: '700' },
    docMeta: { fontSize: 11, marginTop: 2 },
    docProject: { fontSize: 10, marginTop: 2, opacity: 0.8 },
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
    teamMiniBadge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 0.5,
        borderColor: 'rgba(99, 102, 241, 0.3)',
    },
    teamMiniBadgeText: {
        fontSize: 9,
        fontWeight: '800',
        textTransform: 'uppercase',
    },
});
