import { useEffect, useState, useRef, useCallback } from "react";
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, SafeAreaView, Animated, Linking, Dimensions, Share
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import {
    getDocumentLifecycleInfo,
    partitionInventoryDocuments,
    isInventoryMediaVideo,
    tagLegacyInventoryMedia,
} from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import api from "@/services/api";
import { getActivities } from "@/services/activities.service";
import { useLookup } from "@/context/LookupContext";
import { getSizeLabel, formatSize, formatPrice } from "@/utils/format.utils";
import { useCallTracking } from "@/context/CallTrackingContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from 'expo-clipboard';
import Toast from 'react-native-toast-message';

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_inventory_detail_";

const TABS = ["Details", "Location", "Activities", "Owner", "Resources", "History"];

function lv(field: unknown, getLookupValue?: (type: string, val: any) => string): string {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") return "—";
    if (Array.isArray(field)) {
        return field.map(f => lv(f, getLookupValue)).filter(v => v !== "—").join(", ") || "—";
    }
    if (typeof field === "object" && field !== null) {
        const val = (field as any).lookup_value || (field as any).fullName || (field as any).name || (field as any).label || (field as any).value;
        if (val && typeof val !== 'object') return String(val).trim();
    }
    const str = String(field).trim();
    if (/^[a-f0-9]{24}$/i.test(str) && getLookupValue) {
        const resolved = getLookupValue("Any", str);
        if (resolved && resolved !== str) return resolved;
    }
    return (str && str !== "[object Object]") ? str : "—";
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
const ACTIVE_STATUSES = ['Available', 'Interested / Medium', 'Interested / High', 'Request Call Back', 'Busy / Driving', 'Market Feedback', 'General Inquiry'];
const INACTIVE_STATUSES = ['Sold Out', 'Rented Out', 'Not Interested', 'Inactive', 'Wrong Number / Invalid', 'Switch Off / Unreachable'];

export default function InventoryDetailScreen() {
    const { id, _unitNo, _projectName, _status } = useLocalSearchParams<{ 
        id: string; 
        _unitNo?: string; 
        _projectName?: string; 
        _status?: string; 
    }>();
    const router = useRouter();
    const { theme } = useTheme();
    const { trackCall } = useCallTracking();
    const { getLookupValue, lookups } = useLookup();
    const [inv, setInv] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState(0);

    const { documents: allDocs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Inventory",
        entityId: id as string,
        legacyDocuments: [
            ...tagLegacyInventoryMedia(inv?.inventoryDocuments, 'doc'),
            ...tagLegacyInventoryMedia(inv?.inventoryImages, 'image'),
            ...tagLegacyInventoryMedia(inv?.inventoryVideos, 'video'),
        ]
    });

    // Partition Phase 11 records using authoritative Document-Category / Document-Type
    // lookup metadata (never MIME alone) so ordinary scanned documents stay in Documents
    // while Media images/videos appear alongside legacy media in Media Gallery.
    const { displayDocs, displayMedia } = partitionInventoryDocuments(allDocs, getLookupValue);

    const lastFetchRef = useRef<number>(0);
    const hasFocusedOnceRef = useRef<boolean>(false);

    const resolveStatus = (val: any): string => {
        if (!val) return '';
        if (typeof val === 'object') return val.lookup_value || val.name || '';
        return getLookupValue('Status', val) || getLookupValue('InventoryStatus', val) || String(val);
    };

    const generateShareText = () => {
        if (!inv) return "";
        const uNo = lv(inv?.unitNumber || inv?.unitNo || _unitNo, getLookupValue);
        const pName = lv(inv?.projectName || inv?.area || _projectName || "Unknown Project", getLookupValue);
        const uType = lv(inv?.unitType, getLookupValue);
        const sType = lv(inv?.subType, getLookupValue);
        const dir = lv(inv?.direction, getLookupValue);
        const fac = lv(inv?.facing, getLookupValue);
        const price = inv?.expectedPrice ? formatPrice(inv.expectedPrice) : "Price on Request";
        
        let text = `*Property Available*\n\n`;
        text += `*Project:* ${pName}\n`;
        text += `*Unit:* ${uNo} ${uType !== "—" ? `(${uType})` : ""}\n`;
        if (sType && sType !== "—") text += `*Type:* ${sType}\n`;
        if (dir && dir !== "—") text += `*Direction:* ${dir}\n`;
        if (fac && fac !== "—") text += `*Facing:* ${fac}\n`;
        text += `*Price:* ${price}\n\n`;
        
        const sizeArea = lv(inv?.sizeArea || inv?.size, getLookupValue);
        if (sizeArea !== "—") text += `*Size/Area:* ${formatSize(inv?.sizeArea || inv?.size, 'Sq.Ft.', getLookupValue)}\n`;
        
        text += `\nPlease contact me for more details!`;
        return text;
    };

    const handleCopyDetails = async () => {
        const text = generateShareText();
        await Clipboard.setStringAsync(text);
        Toast.show({ type: 'success', text1: 'Details Copied', text2: 'Property details copied to clipboard' });
    };

    const handleWhatsAppShare = async () => {
        const text = generateShareText();
        const encodedText = encodeURIComponent(text);
        try {
            await Linking.openURL(`whatsapp://send?text=${encodedText}`);
        } catch (e) {
            Alert.alert("Error", "WhatsApp is not installed on your device.");
        }
    };

    const handleSystemShare = async () => {
        try {
            await Share.share({ message: generateShareText() });
        } catch (e) {
            console.error(e);
        }
    };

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
                    setInv(parsed.inv);
                    setActivities(parsed.activities);
                    setLoading(false);
                    Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
                }
            }

            const [invRes, actRes] = await Promise.all([
                api.get(`/inventory/${id}`),
                getActivities({ entityId: id, limit: 20 })
            ]);

            const currentInv = invRes.data?.data ?? invRes.data;
            const currentActivities = Array.isArray(actRes?.data) ? actRes.data : (Array.isArray(actRes) ? actRes : []);
            
            setInv(currentInv);
            setActivities(currentActivities);
            lastFetchRef.current = Date.now();

            AsyncStorage.setItem(cacheKey, JSON.stringify({
                inv: currentInv,
                activities: currentActivities,
                timestamp: Date.now()
            })).catch(e => console.warn("Cache save error:", e));

            if (loading) {
                Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
            }
        } catch (error) {
            console.error("Inventory Detail Fetch error:", error);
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
            if (hasFocusedOnceRef.current) {
                refreshDocuments();
            } else {
                hasFocusedOnceRef.current = true;
            }
        }, [refreshDocuments])
    );

    // Senior Optimization: If we have ghost data, don't show the full-screen loader
    if (loading && !_unitNo) return <View style={[styles.center, { backgroundColor: theme.background }]}><ActivityIndicator size="large" color={theme.primary} /></View>;
    if (!inv && !_unitNo) return <View style={[styles.center, { backgroundColor: theme.background }]}><Text style={[styles.noData, { color: theme.textLight }]}>Unit not found</Text></View>;

    const resolvedStatus = resolveStatus(inv?.status || _status);
    const stageLabel = INACTIVE_STATUSES.includes(resolvedStatus) ? 'InActive' : 'Active';
    const isDark = theme.background === '#0F172A';
    const stageColor = stageLabel === 'Active' ? (isDark ? '#34D399' : '#10B981') : (isDark ? '#FBBF24' : '#F59E0B');
    const unitNo = lv(inv?.unitNumber || inv?.unitNo || _unitNo, getLookupValue);
    const unitType = lv(inv?.unitType, getLookupValue);
    const projectName = lv(inv?.projectName || inv?.area || _projectName || "Unknown Project", getLookupValue);
    const block = lv(inv?.block, getLookupValue);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            {/* Premium SaaS Header */}
            <SafeAreaView style={[styles.headerCard, { backgroundColor: theme.card }]}>
                <View style={styles.headerTop}>
                    <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inventory")} style={[styles.backBtnCircle, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }]}>
                        <Ionicons name="chevron-back" size={22} color={theme.text} />
                    </TouchableOpacity>
                    <View style={styles.headerTitleContainer}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
                            <Text style={[styles.headerNamePremium, { color: theme.text }]} numberOfLines={1}>{unitNo}</Text>
                            {unitType !== "—" && (
                                <Text style={{ fontSize: 13, fontWeight: '700', color: isDark ? '#818CF8' : '#6366F1', marginBottom: 3 }}>
                                    {unitType}
                                </Text>
                            )}
                        </View>
                        <View style={styles.headerBadgeRow}>
                            <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : theme.primary + '20' }]}>
                                <Text style={[styles.miniBadgeText, { color: isDark ? theme.textSecondary : theme.primary }]}>{projectName}</Text>
                            </View>
                            {block !== "—" && (
                                <View style={[styles.miniBadge, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : theme.border + '40' }]}>
                                    <Text style={[styles.miniBadgeText, { color: theme.textLight }]}>Block {block}</Text>
                                </View>
                            )}
                        </View>
                    </View>
                    <View style={styles.statusContainer}>
                        <View style={[styles.statusRing, { borderColor: stageColor + '40', flexDirection: 'column', gap: 2 }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stageColor }} />
                                <Text style={[styles.statusLabel, { color: stageColor }]}>{String(stageLabel || "").toUpperCase()}</Text>
                            </View>
                            {resolvedStatus && resolvedStatus !== stageLabel && (
                                <Text style={{ fontSize: 8, fontWeight: '700', color: stageColor, opacity: 0.8, textAlign: 'center' }}>
                                    {String(resolvedStatus || "").toUpperCase()}
                                </Text>
                            )}
                        </View>
                    </View>
                </View>

                {/* Information Strategy Bar */}
                <View style={[styles.strategyBar, { borderTopColor: theme.border, borderBottomColor: theme.border }]}>
                    <View style={styles.strategyBlock}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight }]}>ASSIGNED TO</Text>
                        <View style={styles.strategyValueRow}>
                            <Ionicons name="person-circle" size={14} color={theme.primary} />
                            <Text style={[styles.strategyValue, { color: theme.text }]} numberOfLines={1}>
                                {lv(inv?.assignedTo)}
                            </Text>
                        </View>
                    </View>

                    <View style={[styles.strategyDivider, { backgroundColor: theme.border }]} />

                    <View style={styles.strategyBlock}>
                        <Text style={[styles.strategyLabel, { color: theme.textLight }]}>TEAM(S)</Text>
                        <View style={[styles.strategyValueRow, { flexWrap: 'wrap', gap: 4 }]}>
                            {Array.isArray(inv?.teams) && inv?.teams.length > 0 ? (
                                inv?.teams.map((t: any, i: number) => (
                                    <View key={i} style={{ backgroundColor: isDark ? 'rgba(129, 140, 248, 0.15)' : '#6366F110', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                        <Text style={{ fontSize: 9, fontWeight: '800', color: isDark ? '#C7D2FE' : '#6366F1' }}>{String(lv(t) || "").toUpperCase()}</Text>
                                    </View>
                                ))
                            ) : (
                                <>
                                    <Ionicons name="people-outline" size={12} color={isDark ? '#818CF8' : "#6366F1"} />
                                    <Text style={[styles.strategyValue, { color: theme.text }]} numberOfLines={1}>
                                        {lv(inv?.team)}
                                    </Text>
                                </>
                            )}
                        </View>
                    </View>
                </View>

                {/* Marketing & Acquisition Row */}
                <View style={styles.marketingRow}>
                    <View style={[styles.marketingPill, { backgroundColor: stageColor + '10' }]}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stageColor }} />
                        <Text style={[styles.marketingText, { color: stageColor }]}>
                            {String(stageLabel || "").toUpperCase()}{resolvedStatus && resolvedStatus !== stageLabel ? ` · ${resolvedStatus}` : ''}
                        </Text>
                    </View>

                    {inv?.intent && (
                        <View style={[styles.marketingPill, { backgroundColor: isDark ? 'rgba(124, 58, 237, 0.15)' : '#7C3AED' + '10' }]}>
                            <Ionicons name="flag" size={12} color={isDark ? '#A78BFA' : "#7C3AED"} />
                            <Text style={[styles.marketingText, { color: isDark ? '#A78BFA' : '#7C3AED' }]}>
                                {String(lv(inv?.intent) || "").toUpperCase()}
                            </Text>
                        </View>
                    )}
                </View>

                {/* Action Ribbon - Icons Only */}
                <View style={[styles.actionRibbonContainer, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#f8fafc', borderColor: theme.border }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actionRibbonScroll}>
                        {(() => {
                            const primaryOwner = inv?.owners?.[0];
                            const ownerPhone = primaryOwner?.phones?.[0]?.number || "";
                            const ownerEmail = primaryOwner?.emails?.[0]?.address || "";
                            const cleanPhone = ownerPhone.replace(/\D/g, "");

                            return (
                                <>
                                    <RibbonButton 
                                        icon="call" 
                                        color={theme.primary} 
                                        onPress={() => ownerPhone ? trackCall(cleanPhone, id as string, "Inventory", primaryOwner?.name || "Inventory Owner") : Alert.alert("No Phone", "Owner contact number not available")} 
                                    />
                                    <RibbonButton 
                                        icon="logo-whatsapp" 
                                        color="#128C7E" 
                                        onPress={() => ownerPhone ? Linking.openURL(`https://wa.me/${cleanPhone}`) : Alert.alert("No Phone", "Owner contact number not available")} 
                                    />
                                    <RibbonButton 
                                        icon="chatbubble-ellipses" 
                                        color="#3B82F6" 
                                        onPress={() => ownerPhone ? Linking.openURL(`sms:${cleanPhone}`) : Alert.alert("No Phone", "Owner contact number not available")} 
                                    />
                                    <RibbonButton 
                                        icon="mail" 
                                        color="#F87171" 
                                        onPress={() => ownerEmail ? Linking.openURL(`mailto:${ownerEmail}`) : Alert.alert("No Email", "Owner email address not available")} 
                                    />
                                    <View style={{ width: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : theme.border, height: 24, marginHorizontal: 8 }} />
                                    <RibbonButton 
                                        icon="copy-outline" 
                                        color={isDark ? '#E2E8F0' : '#475569'} 
                                        onPress={handleCopyDetails} 
                                    />
                                    <RibbonButton 
                                        icon="logo-whatsapp" 
                                        color="#25D366" 
                                        onPress={handleWhatsAppShare} 
                                    />
                                    <RibbonButton 
                                        icon="share-social-outline" 
                                        color="#64748B" 
                                        onPress={handleSystemShare} 
                                    />
                                </>
                            );
                        })()}
                    </ScrollView>
                </View>

                {/* Tabs Navigation */}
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
                {/* 0. Details */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Pricing & Commercials</Text>
                            {(() => {
                                const priceVal = typeof inv?.price === 'object' ? inv?.price?.value : inv?.price;
                                const currency = typeof inv?.price === 'object' ? inv?.price?.currency : 'INR';
                                return (
                                    <InfoRow 
                                        label="Demand" 
                                        value={priceVal ? `${currency === 'INR' ? '₹' : currency}${Number(priceVal).toLocaleString("en-IN")}` : "—"} 
                                        icon="cash-outline" 
                                        accent 
                                    />
                                );
                            })()}
                            <InfoRow label="Maintenance" value={lv(inv?.maintenance)} icon="construct-outline" />
                            <InfoRow label="Ownership" value={lv(inv?.ownership)} icon="document-text-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Unit Configuration</Text>
                            <InfoRow label="Category" value={lv(inv?.category)} icon="list-outline" />
                            <InfoRow label="Sub-Category" value={lv(inv?.subCategory)} icon="layers-outline" />
                            <InfoRow label="Size Label" value={getSizeLabel(inv, getLookupValue) || "—"} icon="cube-outline" accent />
                            <InfoRow label="Facing" value={lv(inv?.facing)} icon="compass-outline" />
                            <InfoRow label="Floor" value={lv(inv?.floor)} icon="layers-outline" />
                            <InfoRow label="Road Width" value={lv(inv?.roadWidth)} icon="trail-sign-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Area Breakdown</Text>
                            <InfoRow label="Built-up Area" value={formatSize(inv?.builtUpArea, 'Sq.Ft.', getLookupValue)} icon="business-outline" />
                            <InfoRow label="Carpet Area" value={formatSize(inv?.carpetArea, 'Sq.Ft.', getLookupValue)} icon="grid-outline" />
                        </View>
                    </ScrollView>
                </View>

                {/* 1. Location */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Property Location</Text>
                                <TouchableOpacity 
                                    onPress={() => router.push(`/add-inventory?id=${id}&step=2`)}
                                    style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: theme.primary + '15', justifyContent: 'center', alignItems: 'center' }}
                                >
                                    <Ionicons name="create-outline" size={18} color={theme.primary} />
                                </TouchableOpacity>
                            </View>
                            <InfoRow label="City" value={lv(inv?.address?.city || inv?.city, getLookupValue)} icon="business-outline" />
                            <InfoRow label="Sector/Locality" value={lv(inv?.address?.locality || inv?.sector || inv?.locArea, getLookupValue)} icon="map-outline" />
                            <InfoRow label="Pin Code" value={lv(inv?.address?.pincode || inv?.pincode, getLookupValue)} icon="pin-outline" />
                            <InfoRow label="Address" value={lv(inv?.address?.street || inv?.address?.hNo)} icon="location-outline" />
                        </View>

                        {(inv?.latitude || inv?.address?.lat) && (
                            <TouchableOpacity
                                style={[styles.googleMapsBtn, { backgroundColor: theme.primary, marginHorizontal: 20 }]}
                                onPress={() => {
                                    const lat = inv?.latitude || inv?.address?.lat;
                                    const lng = inv?.longitude || inv?.address?.lng;
                                    Linking.openURL(`geo:${lat},${lng}?q=${lat},${lng}(${unitNo})`);
                                }}
                            >
                                <Ionicons name="map" size={18} color="#fff" />
                                <Text style={styles.googleMapsBtnText}>Open in Google Maps</Text>
                            </TouchableOpacity>
                        )}
                    </ScrollView>
                </View>

                {/* 2. Activities */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Activity History</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-activity?id=${id}&type=Inventory`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {activities.length === 0 ? (
                                <Text style={styles.emptyText}>No activities recorded.</Text>
                            ) : (
                                activities.map((act, i) => (
                                    <View key={i} style={[styles.timelineItem, { borderLeftColor: theme.border }]}>
                                        <View style={[styles.timelineDot, { backgroundColor: theme.primary }]} />
                                        <View style={styles.timelineBody}>
                                            <View style={styles.timelineHeader}>
                                                <Text style={[styles.timelineType, { color: theme.primary }]}>{String(act.type || "ACTIVITY").toUpperCase()}</Text>
                                                <Text style={styles.timelineDate}>{new Date(act.createdAt).toLocaleDateString()}</Text>
                                            </View>
                                            <Text style={[styles.timelineSubject, { color: theme.text }]}>{act.subject}</Text>
                                            <Text style={[styles.timelineNote, { color: theme.textLight }]}>{act.description || act.note}</Text>
                                        </View>
                                    </View>
                                ))
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 3. Owner */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Current Owners</Text>
                                <TouchableOpacity onPress={() => router.push(`/manage-owners?id=${id}`)}>
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: theme.primary }}>+ MANAGE</Text>
                                </TouchableOpacity>
                            </View>
                            {(() => {
                                const ownersArr = inv?.owners || (inv?.ownerName ? [{ name: inv?.ownerName, phone: inv?.ownerPhone }] : []);
                                if (ownersArr.length === 0) return <Text style={styles.emptyText}>No owners assigned.</Text>;
                                return ownersArr.map((owner: any, idx: number) => (
                                    <TouchableOpacity key={idx} style={[styles.partyCard, { backgroundColor: theme.background, marginBottom: 12 }]} onPress={() => owner._id && router.push(`/contact-detail?id=${owner._id}`)}>
                                        <View style={styles.matchLeft}>
                                            <Text style={[styles.matchUnit, { color: theme.text }]}>{owner.name || owner.fullName || '—'}</Text>
                                            <Text style={[styles.matchProject, { color: theme.textLight }]}>{owner.phones?.[0]?.number || owner.phone || 'No Phone'}</Text>
                                        </View>
                                        <View style={[styles.relationBadge, { backgroundColor: theme.primary + '15' }]}>
                                            <Text style={{ fontSize: 10, color: theme.primary, fontWeight: '700' }}>OWNER</Text>
                                        </View>
                                    </TouchableOpacity>
                                ));
                            })()}
                        </View>
                    </ScrollView>
                </View>

                {/* 4. Resources (Doc + Media) */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Documents</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-document?id=${id}&type=Inventory&mode=document`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {(!displayDocs || displayDocs.length === 0) ? (
                                <Text style={styles.emptyText}>No documents recorded.</Text>
                            ) : (
                                displayDocs.map((doc: NormalizedDocument, i: number) => {
                                    const meta = doc.originalData?.metadata;
                                    const rawDocType = doc.source === 'phase11'
                                        ? (meta?.type || meta?.documentType || meta?.documentName || doc.name)
                                        : (doc.originalData?.documentType || doc.name);
                                    const resolvedDocType = lv(rawDocType, getLookupValue);
                                    const docType = resolvedDocType !== "—" ? resolvedDocType : (doc.name || "Document");
                                    const docNo = doc.source === 'phase11' ? (meta?.documentNo || meta?.documentNumber) : doc.originalData?.documentNo;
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

                        {/* Media Section */}
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>Media Gallery</Text>
                                <TouchableOpacity onPress={() => router.push(`/add-document?id=${id}&type=Inventory&mode=upload`)}>
                                    <Text style={{ color: theme.primary, fontWeight: '700' }}>+ Upload</Text>
                                </TouchableOpacity>
                            </View>
                            <View style={styles.mediaGrid}>
                                {displayMedia.length === 0 ? (
                                    <Text style={styles.emptyText}>No media uploaded.</Text>
                                ) : (
                                    displayMedia.map((doc: NormalizedDocument, i: number) => {
                                        const isVideo = isInventoryMediaVideo(doc, getLookupValue);
                                        const lifecycle = getDocumentLifecycleInfo(doc);
                                        const mediaRestricted = doc.source === 'phase11' && !lifecycle.previewable;
                                        const mediaIcon = mediaRestricted
                                            ? lifecycle.iconName
                                            : (isVideo ? "play-circle" : "image");
                                        const title = doc.source === 'phase11'
                                            ? (doc.originalData?.metadata?.name || doc.name || "Media")
                                            : (doc.originalData?.title || doc.name || "Media");

                                        return (
                                            <TouchableOpacity
                                                key={doc.id || i}
                                                style={styles.mediaItem}
                                                onPress={() => handleDocPreview(doc)}
                                            >
                                                <View style={[styles.mediaPlaceholder, { backgroundColor: theme.background, borderColor: mediaRestricted ? lifecycle.tintColor : theme.border }]}>
                                                    <Ionicons name={mediaIcon} size={32} color={mediaRestricted ? lifecycle.tintColor : theme.primary} />
                                                </View>
                                                <Text style={[styles.mediaTitle, { color: theme.text }]} numberOfLines={1}>{title}</Text>
                                                {mediaRestricted && lifecycle.badgeLabel && (
                                                    <Text style={{ fontSize: 10, fontWeight: '700', color: lifecycle.tintColor, marginTop: 2 }}>{lifecycle.badgeLabel}</Text>
                                                )}
                                            </TouchableOpacity>
                                        );
                                    })
                                )}
                            </View>
                        </View>
                    </ScrollView>
                </View>

                {/* 5. History */}
                <View style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Ownership History</Text>
                            {(!inv?.ownerHistory || inv?.ownerHistory.length === 0) ? (
                                <Text style={styles.emptyText}>No records found.</Text>
                            ) : (
                                inv?.ownerHistory.map((h: any, idx: number) => {
                                    const contactNo = h.contactPhone || h.contactMobile || h.phone || h.mobile;
                                    return (
                                        <View key={idx} style={[styles.timelineItem, { borderLeftColor: theme.border }]}>
                                            <View style={[styles.timelineDot, { backgroundColor: '#10B981' }]} />
                                            <View style={styles.timelineBody}>
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <View>
                                                        <Text style={[styles.timelineSubject, { color: theme.text }]}>{h.contactName || h.name}</Text>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                                                            <View style={{ paddingHorizontal: 6, paddingVertical: 1, backgroundColor: '#10B98115', borderRadius: 4 }}>
                                                                <Text style={{ fontSize: 9, fontWeight: '900', color: '#10B981' }}>PREVIOUS OWNER</Text>
                                                            </View>
                                                            <Text style={styles.timelineDate}>{new Date(h.date).toLocaleDateString()}</Text>
                                                        </View>
                                                    </View>
                                                    {contactNo && (
                                                        <TouchableOpacity 
                                                            onPress={() => Linking.openURL(`tel:${contactNo.replace(/\D/g, "")}`)}
                                                            style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.primary + '15', justifyContent: 'center', alignItems: 'center' }}
                                                        >
                                                            <Ionicons name="call" size={18} color={theme.primary} />
                                                        </TouchableOpacity>
                                                    )}
                                                </View>
                                                {contactNo && (
                                                    <Text style={{ fontSize: 13, color: theme.textLight, fontWeight: '600', marginTop: 4 }}>{contactNo}</Text>
                                                )}
                                            </View>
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
                style={[styles.fab, { backgroundColor: theme.primary }]}
                onPress={() => router.push(`/add-inventory?id=${id}`)}
            >
                <Ionicons name="create" size={24} color="#fff" />
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    noData: { fontSize: 16, fontWeight: "600" },
    headerCard: { paddingBottom: 10, shadowOpacity: 0.05, shadowRadius: 10, elevation: 5, zIndex: 10 },
    headerTop: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 15 },
    backBtnCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerTitleContainer: { flex: 1 },
    headerNamePremium: { fontSize: 24, fontWeight: '900', letterSpacing: -0.5 },
    headerBadgeRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
    miniBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    miniBadgeText: { fontSize: 13, fontWeight: '800' },
    statusContainer: { width: 70, alignItems: 'center', justifyContent: 'flex-end' },
    statusRing: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, padding: 4, borderRadius: 8 },
    statusLabel: { fontSize: 8, fontWeight: '900' },
    strategyBar: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 12, marginHorizontal: 20 },
    strategyBlock: { flex: 1, paddingHorizontal: 5 },
    strategyLabel: { fontSize: 8, fontWeight: '800', marginBottom: 4 },
    strategyValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    strategyValue: { fontSize: 12, fontWeight: '700' },
    strategyDivider: { width: 1, height: '70%', alignSelf: 'center', opacity: 0.5 },
    marketingRow: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 12, gap: 10 },
    marketingPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
    marketingText: { fontSize: 11, fontWeight: '800' },
    actionRibbonContainer: { marginHorizontal: 20, marginTop: 15, borderRadius: 22, borderWidth: 1, paddingVertical: 14, paddingHorizontal: 10 },
    actionRibbonScroll: { flexGrow: 1, justifyContent: 'center', gap: 24, paddingHorizontal: 15 },
    ribbonBtn: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
    tabsScroll: { paddingHorizontal: 20, gap: 25 },
    tabItem: { paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: 'transparent' },
    tabLabel: { fontSize: 14, fontWeight: '800' },
    tabContent: { width: SCREEN_WIDTH },
    innerScroll: { padding: 20, paddingBottom: 100 },
    card: { padding: 20, borderRadius: 24, borderWidth: 1, marginBottom: 16 },
    cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 16 },
    infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1 },
    infoLabel: { fontSize: 13, fontWeight: '600' },
    infoValue: { fontSize: 14, fontWeight: '700' },
    emptyText: { textAlign: 'center', padding: 20, fontSize: 13, opacity: 0.5 },
    sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    timelineItem: { borderLeftWidth: 2, marginLeft: 10, paddingLeft: 20, paddingBottom: 25 },
    timelineDot: { width: 12, height: 12, borderRadius: 6, position: 'absolute', left: -7, top: 0 },
    timelineBody: { marginTop: -4 },
    timelineHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    timelineType: { fontSize: 10, fontWeight: '800' },
    timelineDate: { fontSize: 10, fontWeight: '600' },
    timelineSubject: { fontSize: 14, fontWeight: '700', marginBottom: 4 },
    timelineNote: { fontSize: 12 },
    partyCard: { padding: 16, borderRadius: 18, flexDirection: 'row', alignItems: 'center' },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
    matchProject: { fontSize: 12, fontWeight: '600' },
    relationBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
    docItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
    docInfo: { flex: 1 },
    docName: { fontSize: 14, fontWeight: '700' },
    docMeta: { fontSize: 11, marginTop: 2 },
    googleMapsBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 14 },
    googleMapsBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
    mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    mediaItem: { width: (SCREEN_WIDTH - 80) / 2, marginBottom: 15 },
    mediaPlaceholder: { width: '100%', height: 100, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
    mediaTitle: { fontSize: 12, fontWeight: '700', marginTop: 5, textAlign: 'center' },
    fab: { position: 'absolute', bottom: 30, right: 20, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', elevation: 8, shadowOpacity: 0.4, shadowRadius: 12 },
});
