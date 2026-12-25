import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import {
    View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView,
    TextInput, RefreshControl, ActivityIndicator, Dimensions, Alert, Linking, Animated, Modal, Pressable, Vibration, StatusBar
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable } from 'react-native-gesture-handler';
import { getInventory, type Inventory, updateInventory } from "@/services/inventory.service";
import { lookupVal, safeApiCall, extractList } from "@/services/api.helpers";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useProjects } from "@/context/ProjectContext";
import api from "@/services/api";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "@/context/ThemeContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import FilterModal, { FilterField } from "@/components/FilterModal";
import { formatSize, getSizeLabel } from "@/utils/format.utils";
import { shareContent } from "@/utils/share";
import { useAppWidth } from "@/utils/responsive";

// The list of filter fields is now generated inside the component to allow for dynamic project options.

function lv(field: unknown, getLookupValue?: (type: string, val: any) => string, findUser?: (id: string) => any): string {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") return "—";

    // Handle Array
    if (Array.isArray(field)) {
        return field.map(f => lv(f, getLookupValue, findUser)).filter(v => v && v !== "—").join(", ") || "—";
    }

    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field && (field as any).lookup_value) return (field as any).lookup_value;
        if ("fullName" in field && (field as any).fullName) return (field as any).fullName;
        if ("name" in field && (field as any).name) return (field as any).name;
    }

    // Handle ID string
    const str = String(field).trim();
    if (/^[a-f0-9]{24}$/i.test(str)) {
        // 1. Try Lookups (O(1) in new LookupContext)
        if (getLookupValue) {
            const resolved = getLookupValue("Any", str);
            if (resolved && resolved !== str && resolved !== "—") return resolved;
        }
        // 2. Try Users (O(1) in new UserContext)
        if (findUser) {
            const user = findUser(str);
            if (user) return user.fullName || user.name || str;
        }
        return "—";
    }

    return str || "—";
}

function resolveNameFromObject(obj: any, fallback?: any, getLookupValue?: (type: string, val: any) => string, findUser?: (id: string) => any): string {
    if (obj && typeof obj === 'object') {
        const contact = obj.contact && typeof obj.contact === 'object' ? obj.contact : obj;
        if (contact.fullName) return contact.fullName;
        if (contact.name && contact.surname) return `${contact.name} ${contact.surname}`.trim();
        if (contact.name) return contact.name;
        if (contact.firstName) return [contact.firstName, contact.lastName].filter(Boolean).join(" ");
    }
    return lv(fallback, getLookupValue, findUser);
}

function getInventoryDealCardTheme(item: Inventory, isDark: boolean, defaultBg: string) {
    const intent = String(item.primaryDealIntent || item.dealIntents?.[0] || "").trim().toLowerCase();
    if (intent === "sell") {
        return {
            intent,
            backgroundColor: isDark ? "rgba(244, 63, 94, 0.12)" : "#ffe4e6",
            borderLeftColor: "#ec4899",
        };
    }
    if (intent === "rent") {
        return {
            intent,
            backgroundColor: isDark ? "rgba(234, 179, 8, 0.12)" : "#fef9c3",
            borderLeftColor: "#f59e0b",
        };
    }
    if (intent === "lease") {
        return {
            intent,
            backgroundColor: isDark ? "rgba(59, 130, 246, 0.12)" : "#dbeafe",
            borderLeftColor: "#3b82f6",
        };
    }
    return {
        intent: "",
        backgroundColor: defaultBg,
        borderLeftColor: undefined as string | undefined,
    };
}

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const COLUMN_WIDTH = (SCREEN_WIDTH - 48) / 2;

const STATUS_COLORS_LIGHT: Record<string, string> = {
    'Available': '#1DB954', // Spotify Green
    'Sold': '#EF4444',
    'Reserved': '#F59E0B',
    'Blocked': '#64748B',
    'Hold': '#8B5CF6'
};

const STATUS_COLORS_DARK: Record<string, string> = {
    'Available': '#1DB954', // Spotify Green
    'Sold': '#E91429',      // Spotify Red
    'Reserved': '#FFD700',
    'Blocked': '#7A7A7A',
    'Hold': '#B3B3B3'
};

const ACTIVE_STATUSES = ['Available', 'Active', 'Interested / Warm', 'Interested / Hot', 'Request Call Back', 'Busy / Driving', 'Market Feedback', 'General Inquiry', 'Blocked', 'Booked', 'Interested'];
const INACTIVE_STATUSES = ['Sold Out', 'Rented Out', 'Not Interested', 'Inactive', 'Wrong Number / Invalid', 'Switch Off / Unreachable'];

const TYPE_ICONS: Record<string, string> = {
    'Apartment': 'business',
    'Villa': 'home',
    'Plot': 'map',
    'Office': 'desktop',
    'Shop': 'cart'
};

const InventoryCard = memo(({ item, onPress, onCall, onWhatsApp, onSMS, onEmail, onMenuPress, viewMode, onSwipeWillOpen }: {
    item: Inventory;
    onPress: () => void;
    onCall: () => void;
    onWhatsApp: () => void;
    onSMS: () => void;
    onEmail: () => void;
    onMenuPress: () => void;
    viewMode: 'list' | 'grid';
    onSwipeWillOpen?: (ref: any) => void;
}) => {
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const gridColumnWidth = (appWidth - 30) / 2;
    const { getLookupValue } = useLookup();
    const { findUser } = useUsers();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const swipeableRef = useRef<any>(null);

    const scaleAnim = useRef(new Animated.Value(1)).current;

    const animatePress = (toValue: number) => {
        Animated.spring(scaleAnim, {
            toValue,
            useNativeDriver: true,
            tension: 100,
            friction: 5
        }).start();
    };

    const statusColors = isDark ? STATUS_COLORS_DARK : STATUS_COLORS_LIGHT;

    const statusInfo = useMemo(() => {
        const status = getLookupValue("Status", item.status);
        const isActive = !INACTIVE_STATUSES.some(s => s.toLowerCase() === status.toLowerCase());
        return {
            status,
            label: isActive ? "Active" : "InActive",
            color: statusColors[status] || (isActive ? theme.success : theme.warning)
        };
    }, [item.status, getLookupValue, statusColors]);

    const displayInfo = useMemo(() => {
        const type = getLookupValue("Category", item.category);
        const subCat = getLookupValue("SubCategory", item.subCategory);
        const unitType = getLookupValue("UnitType", item.unitType);
        return {
            type,
            icon: TYPE_ICONS[type] || 'cube',
            typeLabel: [subCat, unitType].filter(v => v && v !== "—").join(' · '),
            sizeLabel: getSizeLabel(item, getLookupValue)
        };
    }, [item.category, item.subCategory, item.unitType, item.size, item.sizeUnit, item.sizeConfig, item.sizeLabel, getLookupValue]);

    const assignedName = useMemo(() => {
        if (!item.assignedTo) return "—";
        if (typeof item.assignedTo === 'object') return item.assignedTo.fullName || item.assignedTo.name || "—";
        return findUser(item.assignedTo)?.fullName || "—";
    }, [item.assignedTo, findUser]);

    const statusColor = statusInfo.color;
    const statusLabel = statusInfo.label;
    const iconName = displayInfo.icon;
    const displayType = displayInfo.typeLabel;
    const dealCardTheme = getInventoryDealCardTheme(
        item,
        isDark,
        isDark ? (theme.card || "#181818") : "#FFFFFF"
    );

    const renderRightActions = () => (
        <View style={styles.rightActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E3A8A' : '#3B82F6' }]} onPress={() => { swipeableRef.current?.close(); onCall(); }}>
                <Ionicons name="call" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E293B' : '#64748B' }]} onPress={() => { swipeableRef.current?.close(); onSMS(); }}>
                <Ionicons name="chatbubble" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>SMS</Text>
            </TouchableOpacity>
        </View>
    );

    const renderLeftActions = () => (
        <View style={styles.leftActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#166534' : '#25D366' }]} onPress={() => { swipeableRef.current?.close(); onWhatsApp(); }}>
                <Ionicons name="logo-whatsapp" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? theme.success + '20' : '#BBF7D0' }]} onPress={() => { swipeableRef.current?.close(); onEmail(); }}>
                <Ionicons name="mail" size={22} color={isDark ? theme.success : '#166534'} />
                <Text style={[styles.swipeLabel, { color: isDark ? theme.success : '#166534' }]}>Email</Text>
            </TouchableOpacity>
        </View>
    );

    if (viewMode === 'grid') {
        return (
            <Pressable 
                onPressIn={() => animatePress(0.97)}
                onPressOut={() => animatePress(1)}
                onPress={onPress}
            >
                <Animated.View style={[
                    styles.gridCard, 
                    {
                        width: gridColumnWidth,
                        backgroundColor: dealCardTheme.intent ? dealCardTheme.backgroundColor : theme.card,
                        borderColor: theme.border,
                        ...(dealCardTheme.borderLeftColor
                            ? { borderLeftColor: dealCardTheme.borderLeftColor, borderLeftWidth: 4 }
                            : {}),
                        transform: [{ scale: scaleAnim }],
                    }
                ]}>
                <View style={[styles.gridMediaSlot, { backgroundColor: statusColor + (isDark ? '20' : '10') }]}>
                    <Ionicons name={iconName as any} size={32} color={statusColor} />
                    <View style={[styles.gridStatusDot, { backgroundColor: statusColor }]} />
                    <TouchableOpacity style={styles.gridMenuTrigger} onPress={onMenuPress}>
                        <Ionicons name="ellipsis-horizontal" size={18} color={statusColor} />
                    </TouchableOpacity>
                </View>
                <View style={styles.gridInfo}>
                    <Text style={[styles.gridProject, { color: theme.text }]} numberOfLines={1}>{item.projectName}</Text>
                    <Text style={[styles.gridUnit, { color: theme.textSecondary }]}>{item.block} • {item.unitNumber || item.unitNo}</Text>
                </View>
            </Animated.View>
        </Pressable>
        );
    }

    return (
        <Swipeable
            ref={swipeableRef}
            renderRightActions={renderRightActions}
            renderLeftActions={renderLeftActions}
            friction={2}
            onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                onPressIn={() => animatePress(0.985)}
                onPressOut={() => animatePress(1)}
                onPress={onPress}
            >
                <Animated.View
                    testID={`inventory-card-${item._id}`}
                    style={[
                        styles.listCard,
                        {
                            backgroundColor: dealCardTheme.backgroundColor,
                            borderColor: theme.border,
                            ...(dealCardTheme.borderLeftColor
                                ? { borderLeftColor: dealCardTheme.borderLeftColor, borderLeftWidth: 4 }
                                : {}),
                            transform: [{ scale: scaleAnim }],
                        },
                    ]}
                >
                    <View style={styles.listMain}>
                        <View style={styles.listHeader}>
                            <View style={styles.headerLeftWrap}>
                                <View
                                    style={[
                                        styles.unitBadgeBox,
                                        {
                                            backgroundColor: statusColor + (isDark ? '24' : '15'),
                                            borderColor: statusColor + (isDark ? '50' : '35'),
                                        },
                                    ]}
                                >
                                    <Text style={[styles.unitBadgeText, { color: theme.text }]} numberOfLines={1}>
                                        {item.unitNumber || item.unitNo || "N/A"}
                                    </Text>
                                    <View style={[styles.unitBadgeDot, { backgroundColor: statusColor, borderColor: isDark ? (theme.card || '#181818') : '#FFFFFF' }]} />
                                </View>
                                {displayType ? (
                                    <View style={[styles.typePill, { backgroundColor: statusColor + '15', flexShrink: 1 }]}>
                                        <Text style={[styles.typePillText, { color: statusColor }]} numberOfLines={1}>{displayType}</Text>
                                    </View>
                                ) : null}
                            </View>

                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <View style={[styles.statusPill, { backgroundColor: statusColor + "16" }]}>
                                    <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                                    <Text style={[styles.statusPillText, { color: statusColor }]}>{statusLabel}</Text>
                                </View>
                                <TouchableOpacity
                                    style={styles.menuTrigger}
                                    onPress={(e) => {
                                        e?.stopPropagation?.();
                                        onMenuPress();
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Actions for ${item.unitNumber || item.unitNo || 'unit'}`}
                                >
                                    <Ionicons name="ellipsis-vertical" size={18} color={theme.textSecondary} />
                                </TouchableOpacity>
                            </View>
                        </View>

                        <View style={styles.listIdentityFull}>
                            <View style={[styles.listProjectContainer, { flexDirection: 'row', alignItems: 'center' }]}>
                                <Text style={[styles.listProjectName, { color: theme.text, flexShrink: 1 }]} numberOfLines={1}>
                                    {item.projectName || "N/A"}
                                </Text>
                                <Text style={[styles.listBlockName, { color: theme.textSecondary, flexShrink: 0 }]} numberOfLines={1}>
                                    {" • "}{item.block || "No Block"}
                                </Text>
                            </View>
                            {/* Size shown below project name */}
                            {(item.size || item.sizeUnit || item.sizeConfig || item.sizeLabel) ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2.5 }}>
                                    <Ionicons name="expand-outline" size={11.5} color="#2563EB" />
                                    <Text style={{ fontSize: 11.5, color: isDark ? '#93C5FD' : '#2563EB', fontWeight: '700' }}>
                                        {displayInfo.sizeLabel}
                                    </Text>
                                </View>
                            ) : null}
                        </View>

                        {/* Footer: Owner + Associate with phone */}
                        <View
                            style={[
                                styles.listFooter,
                                {
                                    backgroundColor: dealCardTheme.intent
                                        ? (isDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.72)')
                                        : (isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC'),
                                    borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                                    flexDirection: 'column',
                                    gap: 2.5,
                                },
                            ]}
                        >
                            {(() => {
                                const primaryOwner = Array.isArray(item.owners) && item.owners.length > 0 ? item.owners[0] : null;
                                const ownerDisplay = resolveNameFromObject(primaryOwner, item.ownerName, getLookupValue, findUser);
                                const hasOwner = Boolean(ownerDisplay && ownerDisplay !== "—");
                                const ownerPhone =
                                    primaryOwner?.phones?.[0]?.number ||
                                    primaryOwner?.phone ||
                                    primaryOwner?.mobile ||
                                    item.ownerPhone ||
                                    "";

                                const primaryAssocEntry = Array.isArray(item.associates) && item.associates.length > 0 ? item.associates[0] : null;
                                const assocContact =
                                    primaryAssocEntry?.contact && typeof primaryAssocEntry.contact === 'object'
                                        ? primaryAssocEntry.contact
                                        : primaryAssocEntry;
                                const assocDisplay = resolveNameFromObject(assocContact, item.associatedContact, getLookupValue, findUser);
                                const hasAssoc = Boolean(assocDisplay && assocDisplay !== "—");
                                const assocPhone =
                                    assocContact?.phones?.[0]?.number ||
                                    assocContact?.phone ||
                                    assocContact?.mobile ||
                                    primaryAssocEntry?.phones?.[0]?.number ||
                                    primaryAssocEntry?.phone ||
                                    item.associatedPhone ||
                                    "";
                                const rawAssocRel = primaryAssocEntry?.relationship;
                                const assocRel =
                                    rawAssocRel && typeof rawAssocRel === 'object'
                                        ? (rawAssocRel.lookup_value || rawAssocRel.name || "")
                                        : (typeof rawAssocRel === 'string' && !/^[a-f0-9]{24}$/i.test(rawAssocRel)
                                            ? rawAssocRel
                                            : (rawAssocRel ? getLookupValue("Relation", rawAssocRel) : ""));

                                return (
                                    <>
                                        <View style={styles.listMeta}>
                                            <Ionicons name="home-outline" size={12.5} color={theme.success || '#10B981'} />
                                            <Text style={[styles.listMetaText, { color: theme.textSecondary }]}>Owner:</Text>
                                            <Text style={[styles.listMetaText, { color: hasOwner ? theme.text : theme.textSecondary, flexShrink: 1 }]} numberOfLines={1}>
                                                {hasOwner ? ownerDisplay : "No Owner"}
                                            </Text>
                                            {Boolean(hasOwner && ownerPhone) && (
                                                <Text style={[styles.listMetaText, { color: theme.textSecondary }]}>
                                                    • {ownerPhone}
                                                </Text>
                                            )}
                                        </View>
                                        <View style={styles.listMeta}>
                                            <Ionicons name="people-outline" size={12.5} color={isDark ? '#818CF8' : '#2563EB'} />
                                            <Text style={[styles.listMetaText, { color: theme.textSecondary }]}>Associate:</Text>
                                            <Text style={[styles.listMetaText, { color: hasAssoc ? theme.text : theme.textSecondary, flexShrink: 1 }]} numberOfLines={1}>
                                                {hasAssoc
                                                    ? `${assocDisplay}${assocRel && assocRel !== "—" ? ` (${assocRel})` : ""}`
                                                    : "No Associate"}
                                            </Text>
                                            {Boolean(hasAssoc && assocPhone) && (
                                                <Text style={[styles.listMetaText, { color: theme.textSecondary }]}>
                                                    • {assocPhone}
                                                </Text>
                                            )}
                                        </View>
                                    </>
                                );
                            })()}
                        </View>
                    </View>
                </Animated.View>
            </Pressable>
        </Swipeable>
    );
});

// Senior Optimization: Memoize the card to prevent expensive re-renders during high-frequency events (like search typing)
const MemoizedInventoryCard = memo(InventoryCard, (prev, next) => {
    return prev.item._id === next.item._id && 
           prev.viewMode === next.viewMode &&
           prev.item.status === next.item.status &&
           prev.item.assignedTo === next.item.assignedTo;
});

export default function InventoryScreen() {
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const gridColumnWidth = (appWidth - 30) / 2;
    const insets = useSafeAreaInsets();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const { trackCall } = useCallTracking();
    const router = useRouter();
    const [inventory, setInventory] = useState<Inventory[]>([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
    const [filters, setFilters] = useState<any>({});
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [activeCount, setActiveCount] = useState(0);
    const [inactiveCount, setInactiveCount] = useState(0);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const activeRowRef = useRef<any>(null);

    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    const lastFetchTime = useRef<number>(0);
    const [activeQuickFilter, setActiveQuickFilter] = useState<'active' | 'inactive' | null>(null);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' });
    const { getLookupsByType, getLookupValue } = useLookup();
    const { projects } = useProjects();

    const inventoryFilterFields = useMemo<FilterField[]>(() => [
        { key: "header_status", label: "Status", type: "header" },
        { key: "status", label: "Specific Status", type: "lookup", lookupType: "Status" },
        
        { key: "header_property", label: "Property Information", type: "header" },
        { key: "category", label: "Category", type: "lookup", lookupType: "Category" },
        { key: "subCategory", label: "Sub Category", type: "lookup", lookupType: "SubCategory" },
        { key: "unitType", label: "Unit Type", type: "lookup", lookupType: "UnitType" },
        { key: "size", label: "Size (Sq.Ft.)", type: "range" },
        
        { key: "header_location", label: "Location & Project", type: "header" },
        { key: "project", label: "Project Name", type: "select", options: projects.map(p => ({ label: p.name, value: p.name })) },
        
        { key: "header_orientation", label: "Orientation", type: "header" },
        { key: "direction", label: "Direction", type: "lookup", lookupType: "Direction" },
        { key: "facing", label: "Facing", type: "lookup", lookupType: "Facing" },
        { key: "roadWidth", label: "Road Width", type: "lookup", lookupType: "RoadWidth" },
    
        { key: "header_activity", label: "Feedback & Activity", type: "header" },
        { key: "feedbackOutcome", label: "Feedback Outcome", type: "lookup", lookupType: "PropertyOwnerFeedback" },
        { key: "followUpFrom", label: "Follow-up From", type: "date" },
        { key: "followUpTo", label: "Follow-up To", type: "date" },
    ], [projects]);

    // Action Hub State
    const [selectedInv, setSelectedInv] = useState<Inventory | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
    const { users } = useUsers();

    // Contact Picker State
    const [contactPickerVisible, setContactPickerVisible] = useState(false);
    const [availableContacts, setAvailableContacts] = useState<any[]>([]);
    const [pendingAction, setPendingAction] = useState<{ type: string; item: Inventory } | null>(null);

    const openHub = (item: Inventory) => {
        setSelectedInv(item);
        setHubVisible(true);
        Animated.spring(slideAnim, {
            toValue: 0,
            useNativeDriver: true,
            tension: 50,
            friction: 8
        }).start();
    };

    const closeHub = () => {
        Animated.timing(slideAnim, {
            toValue: Dimensions.get('window').height,
            duration: 200,
            useNativeDriver: true
        }).start(() => {
            setHubVisible(false);
            setSelectedInv(null);
            setShowReassign(false);
        });
    };

    const fetchInventory = useCallback(async (pageNum = 1, shouldAppend = false) => {
        // 1. Instant Cache Load (only on first page, non-append load)
        if (pageNum === 1 && !shouldAppend && inventory.length === 0) {
            try {
                const cached = await AsyncStorage.getItem("@cache_inventory_list");
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        setInventory(parsed);
                        setLoading(false); // Stop block loading spinner early!
                    }
                }
            } catch (e) { console.warn("[Inventory] Cache read failed", e); }
        }

        if (pageNum > 1) setLoadingMore(true);
        else if (inventory.length === 0) setLoading(true);

        // Normalize filters: Convert arrays to comma-separated strings for the backend
        const apiFilters: any = { ...filters };
        Object.keys(apiFilters).forEach(key => {
            if (Array.isArray(apiFilters[key])) {
                apiFilters[key] = apiFilters[key].join(',');
            }
        });

        console.log("[Frontend] Fetching Inventory with params:", JSON.stringify({ ...apiFilters, page: pageNum }, null, 2));

        const result = await safeApiCall<any>(() => getInventory({ 
            ...apiFilters, 
            page: String(pageNum), 
            limit: "20",           // 🚀 SENIOR: Reduced from 50→20. Inventory is the heaviest record type.
            view: 'compact',       // 🚀 SENIOR: Skips PricingBenchmark + contact address hydration
            sortBy: sortConfig.by,
            sortOrder: String(sortConfig.order)
        }));

        if (!result.error && result.data) {
            const newItems = result.data;
            
            setInventory(prev => {
                const combined = shouldAppend ? [...prev, ...newItems] : newItems;
                // Deduplicate
                const seen = new Set();
                const filtered = combined.filter((i: any) => {
                    const id = i?._id || i?.id;
                    if (!id || seen.has(id)) return false;
                    seen.add(id);
                    return true;
                });

                // 2. Update Cache (only for first page)
                if (pageNum === 1 && !shouldAppend) {
                    AsyncStorage.setItem("@cache_inventory_list", JSON.stringify(filtered.slice(0, 20))).catch(() => {});
                    lastFetchTime.current = Date.now();
                }
                
                return filtered;
            });
            
            setActiveCount(result.activeCount || 0);
            setInactiveCount(result.inactiveCount || 0);
            setHasMore(newItems.length === 20); // ✅ Synced with limit=20
            setPage(pageNum);
        }
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
    }, [filters]); // Removed inventory.length to prevent redundant fetches

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        fetchInventory(1, false);
    }, [fetchInventory]);

    const loadMore = useCallback(() => {
        if (!loading && !loadingMore && hasMore) {
            fetchInventory(page + 1, true);
        }
    }, [loading, loadingMore, hasMore, page, fetchInventory]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            // Only re-fetch if cache is stale (> 2 mins) or empty
            if (inventory.length === 0 || (now - lastFetchTime.current > 120000)) {
                fetchInventory(1, false);
            }
        }, [fetchInventory, inventory.length])
    );

    // FIX: Refetch when filters change!
    useEffect(() => {
        fetchInventory(1, false);
    }, [filters, sortConfig]);

    const filtered = useMemo(() => {
        const q = search.toLowerCase();
        return inventory.filter(i => {
            const matchesSearch = (i.projectName || "").toLowerCase().includes(q) ||
                (i.unitNumber || "").toLowerCase().includes(q) ||
                (i.unitNo || "").toLowerCase().includes(q) ||
                (i.block || "").toLowerCase().includes(q);

            if (!matchesSearch) return false;

            // Apply Status Filters (Real IDs)
            if (filters.status?.length > 0 && !filters.status.includes('active') && !filters.status.includes('inactive')) {
                const itemStatusId = (typeof i.status === 'object' && i.status !== null) ? (i.status as any)._id : i.status;
                if (!filters.status.includes(itemStatusId)) return false;
            }
            
            // Quick status filters (Active/Inactive) - Instant Local Filter
            if (activeQuickFilter) {
                const statusStr = getLookupValue("Status", i.status);
                const isItemInactive = INACTIVE_STATUSES.some(s => s.toLowerCase() === statusStr.toLowerCase());
                if (activeQuickFilter === 'inactive' && !isItemInactive) return false;
                if (activeQuickFilter === 'active' && isItemInactive) return false;
            }

            if (filters.category?.length > 0) {
                const itemCategoryId = (typeof i.category === 'object' && i.category !== null) ? (i.category as any)._id : i.category;
                if (!filters.category.includes(itemCategoryId)) return false;
            }
            if (filters.subCategory?.length > 0) {
                const itemSubCategoryId = (typeof i.subCategory === 'object' && i.subCategory !== null) ? (i.subCategory as any)._id : i.subCategory;
                if (!filters.subCategory.includes(itemSubCategoryId)) return false;
            }
            
            return true;
        });
    }, [inventory, search, filters, activeQuickFilter]);

    // Communication Logic with Multi-Contact Support
    const getContactsForInventory = (item: Inventory) => {
        const contacts: any[] = [];
        const seen = new Set();

        const addUnique = (name: string, phone: string | undefined, email: string | undefined, type: string) => {
            if (!phone && !email) return;
            const key = `${name}-${phone}-${email}`.toLowerCase();
            if (seen.has(key)) return;
            contacts.push({ name, phone, email, type });
            seen.add(key);
        };

        // 1. Array-based Owners
        if (item.owners && item.owners.length > 0) {
            item.owners.forEach(owner => {
                if (typeof owner === 'object' && owner !== null) {
                    const name = owner.name || "Owner";
                    if (owner.phones && owner.phones.length > 0) {
                        owner.phones.forEach((p: any) => addUnique(name, p.number || p.phone, owner.email, 'Owner'));
                    } else {
                        addUnique(name, owner.phone || owner.number || (owner as any).mobile, owner.email, 'Owner');
                    }
                }
            });
        }

        // 2. Singular Owner Object
        if ((item as any).owner && typeof (item as any).owner === 'object') {
            const o = (item as any).owner;
            addUnique(o.name || "Owner", o.phone || o.number || o.mobile, o.email, 'Owner');
        }

        // 3. Top-level Fallbacks (Crucial for unpopulated items)
        addUnique(item.ownerName || "Owner", item.ownerPhone, (item as any).ownerEmail, 'Owner');
        addUnique(item.associatedContact || "Associate", item.associatedPhone, (item as any).associatedEmail, 'Associate');

        // 4. Array-based Associates
        if (item.associates && item.associates.length > 0) {
            item.associates.forEach(assoc => {
                if (typeof assoc === 'object' && assoc !== null) {
                    addUnique(assoc.name || "Associate", assoc.phone || assoc.number || (assoc as any).mobile, assoc.email, 'Associate');
                }
            });
        }

        return contacts;
    };

    const handleCommunicationAction = (item: Inventory, actionType: string) => {
        const contacts = getContactsForInventory(item);

        if (contacts.length === 0) {
            Alert.alert("No Contact", "No phone number or email linked to this property.");
            return;
        }

        if (contacts.length === 1) {
            executeAction(contacts[0], actionType, item);
        } else {
            setAvailableContacts(contacts);
            setPendingAction({ type: actionType, item });
            setContactPickerVisible(true);
        }
    };

    const executeAction = (contact: any, type: string, item: Inventory) => {
        const rawPhone = contact.phone || "";
        const phone = rawPhone.replace(/[^0-9]/g, "");
        const email = contact.email || "";

        console.log(`[Inventory Action] Type: ${type}`);

        switch (type) {
            case 'CALL':
                if (!phone || phone.trim().length < 10) {
                    Alert.alert("Error", "No valid phone number for this contact.");
                    return;
                }
                trackCall(phone, item._id, "Inventory", `${item.projectName} - ${item.unitNumber || item.unitNo}`);
                break;
            case 'WHATSAPP':
                if (!phone || phone.trim().length < 10) {
                    Alert.alert("Error", "Invalid phone number for WhatsApp.");
                    return;
                }
                const waUrl = `whatsapp://send?phone=${phone.length === 10 ? "91" + phone : phone}`;
                Linking.openURL(waUrl).catch(() => {
                    Linking.openURL(`https://wa.me/${phone.length === 10 ? "91" + phone : phone}`).catch(() => Alert.alert("Error", "Could not open WhatsApp."));
                });
                break;
            case 'SMS':
                if (!phone || phone.trim() === "") {
                    Alert.alert("Error", "No mobile number available for SMS.");
                    return;
                }
                Linking.openURL(`sms:${phone}`).catch(() => Alert.alert("Error", "Could not open SMS app."));
                break;
            case 'EMAIL':
                if (!email || email.trim() === "") {
                    Alert.alert("No Email", "No email linked to this contact.");
                    return;
                }
                Linking.openURL(`mailto:${email}`).catch(() => Alert.alert("Error", "Could not open Email app."));
                break;
        }
    };

    const handleQuickFilter = (type: 'active' | 'inactive') => {
        if (activeQuickFilter === type) {
            setActiveQuickFilter(null);
            setFilters((prev: any) => ({ ...prev, status: [] }));
            return;
        }

        console.log(`[Frontend] Applying Quick Filter: ${type}`);

        setActiveQuickFilter(type);
        setFilters((prev: any) => ({ ...prev, status: [type] }));
    };

    const handleCall = (item: Inventory) => handleCommunicationAction(item, 'CALL');
    const handleWhatsApp = (item: Inventory) => handleCommunicationAction(item, 'WHATSAPP');
    const handleSMS = (item: Inventory) => handleCommunicationAction(item, 'SMS');
    const handleEmail = (item: Inventory) => handleCommunicationAction(item, 'EMAIL');

    const totalMetrics = activeCount + inactiveCount;
    const activePct = totalMetrics > 0 ? Math.round((activeCount / totalMetrics) * 100) : 0;
    const inactivePct = totalMetrics > 0 ? Math.round((inactiveCount / totalMetrics) * 100) : 0;
    const filtersCount = Object.keys(filters).filter(k => filters[k]?.length > 0).length;

    return (
        <View style={[styles.safeArea, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />

            {/* Deep Navy Hero Header matching Lead/Contact Details UI */}
            <View style={styles.heroWrapper}>
                <SafeAreaView style={styles.navyHero} edges={['top', 'left', 'right']}>
                    <View style={styles.heroGlow} pointerEvents="none" />

                    <View style={styles.header}>
                        <View style={styles.headerTitleCol}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.headerTitle}>Inventory</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={styles.whiteCountBadgeText}>{filtered.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.headerSubtitle}>{totalMetrics || inventory.length} Property Units</Text>
                        </View>

                        <View style={styles.headerActions}>
                            <TouchableOpacity
                                onPress={() => setSortVisible(true)}
                                style={styles.heroIconBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Sort inventory"
                            >
                                <Ionicons name="swap-vertical" size={18} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.heroIconBtn,
                                    filtersCount > 0 && { backgroundColor: '#2563EB' },
                                ]}
                                onPress={() => setShowFilterModal(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Filter inventory"
                            >
                                <Ionicons name="funnel-outline" size={17} color="#FFFFFF" />
                                {filtersCount > 0 && (
                                    <View style={styles.filterBadge}>
                                        <Text style={styles.filterBadgeText}>{filtersCount}</Text>
                                    </View>
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.heroIconBtn, { backgroundColor: '#2563EB' }]}
                                onPress={() => router.push("/add-inventory")}
                                accessibilityRole="button"
                                accessibilityLabel="Add inventory"
                            >
                                <Ionicons name="add" size={20} color="#fff" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Navy Glass Search Bar */}
                    <View style={styles.commandBar}>
                        <Ionicons name="search" size={17} color="#94A3B8" />
                        <TextInput
                            style={styles.commandInput}
                            placeholder="Search project or unit..."
                            placeholderTextColor="#94A3B8"
                            value={search}
                            onChangeText={setSearch}
                        />
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <Ionicons name="close-circle" size={17} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>

                    {/* Active / Inactive Arrow Flow Metrics inside Navy Hero */}
                    <View style={styles.metricsFlowContainer}>
                        <TouchableOpacity
                            style={[
                                styles.flowSegment,
                                styles.inactiveSegment,
                                activeQuickFilter === 'inactive' && styles.inactiveSegmentActive,
                            ]}
                            onPress={() => handleQuickFilter('inactive')}
                            activeOpacity={0.75}
                        >
                            <View style={styles.segmentContent}>
                                <Text style={[styles.segmentLabel, activeQuickFilter === 'inactive' && { color: '#FBBF24' }]}>INACTIVE</Text>
                                <View style={styles.segmentStats}>
                                    <Text style={[styles.segmentCount, activeQuickFilter === 'inactive' && { color: '#FDE68A' }]}>{inactiveCount}</Text>
                                    <Text style={[styles.segmentPercent, activeQuickFilter === 'inactive' && { color: '#FCD34D' }]}>{inactivePct}%</Text>
                                </View>
                            </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[
                                styles.flowSegment,
                                styles.activeSegment,
                                activeQuickFilter === 'active' && styles.activeSegmentActive,
                            ]}
                            onPress={() => handleQuickFilter('active')}
                            activeOpacity={0.75}
                        >
                            <View style={styles.activeContent}>
                                <Text style={[styles.segmentLabel, activeQuickFilter === 'active' && { color: '#34D399' }]}>ACTIVE</Text>
                                <View style={styles.segmentStats}>
                                    <Text style={[styles.segmentCount, activeQuickFilter === 'active' && { color: '#A7F3D0' }]}>{activeCount}</Text>
                                    <Text style={[styles.segmentPercent, activeQuickFilter === 'active' && { color: '#6EE7B7' }]}>{activePct}%</Text>
                                </View>
                            </View>
                            <View style={[styles.flowArrow, { borderLeftColor: activeQuickFilter === 'inactive' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255, 255, 255, 0.12)' }]} />
                        </TouchableOpacity>
                    </View>
                </SafeAreaView>
            </View>

            {loading ? (
                <View style={styles.center}><ActivityIndicator size="large" color="#2563EB" /></View>
            ) : (
                <FlatList
                    data={filtered}
                    key={viewMode}
                    keyExtractor={(item) => item._id}
                    numColumns={viewMode === 'grid' ? 2 : 1}
                    columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
                    onScrollBeginDrag={() => {
                        if (activeRowRef.current) {
                            activeRowRef.current.close();
                            activeRowRef.current = null;
                        }
                    }}
                    renderItem={({ item }) => (
                            <MemoizedInventoryCard
                            item={item}
                            viewMode={viewMode}
                            onPress={() => {
                                if (activeRowRef.current) { 
                                    activeRowRef.current.close(); 
                                    activeRowRef.current = null; 
                                    return; 
                                }
                                router.push({
                                    pathname: "/inventory-detail",
                                    params: { 
                                        id: item._id,
                                        _unitNo: item.unitNumber || item.unitNo || "N/A",
                                        _projectName: item.projectName || "N/A",
                                        _status: typeof item.status === 'object' ? (item.status as any)._id : item.status
                                    }
                                });
                            }}
                            onCall={() => handleCall(item)}
                            onWhatsApp={() => handleWhatsApp(item)}
                            onSMS={() => handleSMS(item)}
                            onEmail={() => handleEmail(item)}
                            onMenuPress={() => openHub(item)}
                            onSwipeWillOpen={onSwipeableWillOpen}
                        />
                    )}
                    contentContainerStyle={styles.list}
                    initialNumToRender={10}
                    maxToRenderPerBatch={10}
                    windowSize={5}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.5}
                    removeClippedSubviews={true}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
                    ListFooterComponent={loadingMore ? <ActivityIndicator size="small" color={theme.primary} style={{ marginVertical: 10 }} /> : null}
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Ionicons name="cube-outline" size={60} color={theme.border} />
                            <Text style={[styles.emptyText, { color: theme.textLight }]}>{search ? "No matches found" : "Waiting for property records..."}</Text>
                        </View>
                    }
                />
            )}

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Inventory"
                            subtitle="Order units by date, project, or unit number"
                            accentColor="#2563EB"
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Project Name (A-Z)', by: 'projectName', order: 1, icon: 'business-outline' },
                                { label: 'Unit Number (1-99)', by: 'unitNo', order: 1, icon: 'grid-outline' },
                            ].map((opt: any) => {
                                const selected = sortConfig.label === opt.label;
                                const activeColor = isDark ? '#60A5FA' : '#2563EB';
                                return (
                                    <TouchableOpacity
                                        key={opt.label}
                                        onPress={() => {
                                            setSortConfig(opt);
                                            setSortVisible(false);
                                        }}
                                        style={[
                                            styles.sortItem,
                                            {
                                                backgroundColor: selected ? (isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF') : (isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC'),
                                                borderColor: selected ? activeColor : theme.border,
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={20} color={selected ? activeColor : theme.textMuted} />
                                        <Text style={{ flex: 1, color: selected ? activeColor : theme.text, fontWeight: selected ? '800' : '600' }}>{opt.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color={activeColor} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Contact Picker Modal */}
            <Modal transparent visible={contactPickerVisible} animationType="fade" onRequestClose={() => setContactPickerVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setContactPickerVisible(false)}>
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                                width: '100%',
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Select Contact"
                            subtitle={`Choose who to ${pendingAction?.type.toLowerCase() || 'contact'}`}
                            accentColor="#2563EB"
                            icon="people"
                            onClose={() => setContactPickerVisible(false)}
                            accessibilityLabel="Close contact picker"
                        />

                        <View style={{ padding: 18 }}>
                            {availableContacts.map((contact, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={[styles.contactItem, { borderBottomColor: theme.border }]}
                                    onPress={() => {
                                        executeAction(contact, pendingAction!.type, pendingAction!.item);
                                        setContactPickerVisible(false);
                                    }}
                                >
                                    <View style={styles.contactInfo}>
                                        <View style={[styles.contactAvatar, { backgroundColor: contact.type === 'Owner' ? '#EF444420' : '#2563EB20' }]}>
                                            <Ionicons
                                                name={contact.type === 'Owner' ? "person" : "people"}
                                                size={18}
                                                color={contact.type === 'Owner' ? '#EF4444' : '#2563EB'}
                                            />
                                        </View>
                                        <View>
                                            <Text style={[styles.contactName, { color: theme.text }]}>{contact.name}</Text>
                                            <Text style={[styles.contactRole, { color: theme.textLight }]}>{contact.type} • {contact.phone || contact.email}</Text>
                                        </View>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={closeHub}>
                    {(() => {
                        const invStatus = selectedInv ? getLookupValue("Status", selectedInv.status) : "Available";
                        const invIsActive = !INACTIVE_STATUSES.some(s => s.toLowerCase() === invStatus.toLowerCase());
                        const invColorMap = isDark ? STATUS_COLORS_DARK : STATUS_COLORS_LIGHT;
                        const selectedInvColor = invColorMap[invStatus] || (invIsActive ? '#10B981' : '#F59E0B');
                        const invCat = selectedInv ? getLookupValue("Category", selectedInv.category) : "";
                        const invIcon = TYPE_ICONS[invCat] || 'cube';

                        return (
                        <Animated.View
                            style={[
                                actionSheetStyles.sheetContainer,
                                {
                                    backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                    borderColor: theme.border,
                                    borderTopWidth: isDark ? 1 : 0,
                                    transform: [{ translateY: slideAnim }],
                                },
                            ]}
                        >
                        <ActionSheetHeader
                            title={selectedInv?.projectName || "Inventory Actions"}
                            subtitle={selectedInv?.unitNumber || selectedInv?.unitNo || "Unit Details"}
                            accentColor={selectedInvColor}
                            icon={invIcon}
                            onClose={closeHub}
                            accessibilityLabel="Close inventory actions"
                        />
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={[actionSheetStyles.sheetBody, { paddingBottom: 32 }]}
                        >
                            <View style={actionSheetStyles.actionGrid}>
                                {selectedInv?.owners?.[0]?.mobile && (
                                    <ActionGridTile
                                        icon="call"
                                        label="Call Owner"
                                        color="#10B981"
                                        onPress={() => {
                                            const phone = selectedInv?.owners?.[0]?.mobile?.replace(/\D/g, "");
                                            Linking.openURL(`tel:${phone}`);
                                            closeHub();
                                        }}
                                    />
                                )}
                                <ActionGridTile
                                    icon="create"
                                    label="Edit"
                                    color="#2563EB"
                                    onPress={() => { router.push(`/add-inventory?id=${selectedInv?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="business"
                                    label="Builtup"
                                    color="#F59E0B"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/add-builtup-details?id=${selectedInv._id}&type=Inventory`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="briefcase"
                                    label="Create Deal"
                                    color="#22C55E"
                                    onPress={() => {
                                        if (selectedInv) {
                                            const params = new URLSearchParams();
                                            params.append('inventoryId', selectedInv._id);
                                            params.append('projectName', selectedInv.projectName || "");
                                            params.append('block', selectedInv.block || "");
                                            params.append('unitNo', selectedInv.unitNumber || selectedInv.unitNo || "");
                                            params.append('prefill', 'true');
                                            router.push(`/add-deal?${params.toString()}`);
                                        }
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="person-add"
                                    label="Owners"
                                    color="#EAB308"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/manage-owners?id=${selectedInv._id}`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="pricetag"
                                    label="Tags"
                                    color="#9333EA"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/manage-tags?id=${selectedInv._id}`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="document"
                                    label="Add Doc"
                                    color="#0EA5E9"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/add-document?inventoryId=${selectedInv._id}`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="images"
                                    label="Upload"
                                    color="#EC4899"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/upload-media?inventoryId=${selectedInv._id}`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="people"
                                    label="Assign"
                                    color="#7C3AED"
                                    active={showReassign}
                                    onPress={() => setShowReassign(!showReassign)}
                                />
                                <ActionGridTile
                                    icon="share-social"
                                    label="Share"
                                    color="#64748B"
                                    onPress={() => {
                                        const inv = selectedInv;
                                        closeHub();
                                        if (!inv) return;
                                        shareContent({
                                            title: "Inventory Details",
                                            message: [
                                                `Unit: ${inv.unitNo || inv.unitNumber || "N/A"}`,
                                                inv.projectName ? `Project: ${lv(inv.projectName, getLookupValue)}` : null,
                                                inv.block ? `Block: ${lv(inv.block, getLookupValue)}` : null,
                                                inv.sizeLabel ? `Size: ${inv.sizeLabel}` : null,
                                                inv.price ? `Price: ₹${Number(inv.price).toLocaleString("en-IN")}` : null,
                                            ].filter(Boolean).join("\n"),
                                        });
                                    }}
                                />
                                <ActionGridTile
                                    icon="chatbubble-ellipses"
                                    label="Feedback"
                                    color="#4F46E5"
                                    onPress={() => {
                                        if (selectedInv) router.push(`/inventory-feedback?id=${selectedInv._id}`);
                                        closeHub();
                                    }}
                                />
                            </View>

                            {showReassign && (
                                <View style={{ backgroundColor: isDark ? 'rgba(124, 58, 237, 0.05)' : '#F5F3FF', padding: 20, marginTop: 10 }}>
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#7C3AED', marginBottom: 12 }}>ASSIGN TO RM</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                                        {users.map((u) => {
                                            const isAssigned = selectedInv?.assignedTo === u._id || (typeof selectedInv?.assignedTo === 'object' && selectedInv?.assignedTo?._id === u._id);
                                            return (
                                                <TouchableOpacity
                                                    key={u._id}
                                                    style={{ 
                                                        borderColor: isAssigned ? '#7C3AED' : theme.border, 
                                                        backgroundColor: isAssigned ? '#7C3AED10' : theme.card,
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        gap: 8,
                                                        paddingHorizontal: 12,
                                                        paddingVertical: 8,
                                                        borderRadius: 12,
                                                        borderWidth: 1
                                                    }}
                                                    onPress={async () => {
                                                        const res = await safeApiCall(() => updateInventory(selectedInv!._id, { assignedTo: u._id }));
                                                        if (!res.error) {
                                                            const updatedList = inventory.map(item => 
                                                                item._id === selectedInv!._id ? { ...item, assignedTo: u._id } : item
                                                            );
                                                            setInventory(updatedList);
                                                            closeHub();
                                                            Vibration.vibrate(20);
                                                            Alert.alert("Success", "Inventory assigned successfully.");
                                                        } else {
                                                            const isLock = res.httpStatus === 503 && (res.backendError === 'INVENTORY_WRITE_LOCK_ACTIVE' || res.backendCode === 'INVENTORY_WRITE_LOCK_ACTIVE');
                                                            Alert.alert(isLock ? "Maintenance Mode" : "Update Failed", isLock ? (res.backendMessage || "Inventory maintenance in progress. Please try again later.") : "Failed to assign inventory.");
                                                        }
                                                    }}
                                                >
                                                    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: theme.primary + '15', justifyContent: 'center', alignItems: 'center' }}>
                                                        <Text style={{ fontSize: 10, fontWeight: '800', color: theme.primary }}>{(u.fullName || u.name || "?")[0].toUpperCase()}</Text>
                                                    </View>
                                                    <Text style={{ color: isAssigned ? '#7C3AED' : theme.text, fontWeight: '600' }}>{u.fullName || u.name}</Text>
                                                    {isAssigned && <Ionicons name="checkmark-circle" size={16} color="#7C3AED" />}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}
                        </ScrollView>
                    </Animated.View >
                        );
                    })()}
                </Pressable >
            </Modal >

            {/* Upgraded Filter Modal (Professional Grade) */}
            <FilterModal
                visible={showFilterModal}
                onClose={() => setShowFilterModal(false)}
                onApply={(newFilters) => setFilters(newFilters)}
                initialFilters={filters}
                fields={inventoryFilterFields}
            />
        </View>
    );
}

const styles = StyleSheet.create({

    container: { flex: 1 },
    safeArea: { flex: 1 },
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: 'rgba(59, 130, 246, 0.10)',
    },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
    headerTitleCol: { flex: 1 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    headerTitle: { fontSize: 22, fontWeight: "800", color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    headerSubtitle: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
    },

    commandBar: {
        flexDirection: "row", alignItems: "center",
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.15)',
        paddingHorizontal: 12, height: 42, borderRadius: 12, marginBottom: 10
    },
    commandInput: { flex: 1, marginLeft: 9, fontSize: 14, color: '#FFFFFF', fontWeight: "500" },
    filterBadge: { position: 'absolute', top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
    filterBadgeText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },

    metricsFlowContainer: { flexDirection: 'row', height: 50, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
    flowSegment: { flex: 1, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
    inactiveSegment: { paddingRight: 26 },
    inactiveSegmentActive: { backgroundColor: 'rgba(245, 158, 11, 0.20)' },
    activeSegment: { position: 'relative' },
    activeSegmentActive: { backgroundColor: 'rgba(16, 185, 129, 0.20)' },
    segmentContent: { zIndex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    activeContent: { zIndex: 1, paddingLeft: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    segmentLabel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.8, color: '#CBD5E1' },
    segmentStats: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
    segmentCount: { fontSize: 16, fontWeight: "900", color: '#FFFFFF' },
    segmentPercent: { fontSize: 10.5, fontWeight: "700", color: '#94A3B8' },
    flowArrow: {
        position: 'absolute', left: -10, top: 0,
        width: 0, height: 0,
        borderTopWidth: 25, borderBottomWidth: 25,
        borderLeftWidth: 14, borderTopColor: 'transparent',
        borderBottomColor: 'transparent', zIndex: 0
    },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110 },
    listCard: {
        marginBottom: 6, borderRadius: 14,
        overflow: "hidden", borderWidth: 1,
    },
    listMain: { flex: 1, paddingHorizontal: 11, paddingVertical: 9 },
    listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 },
    headerLeftWrap: {
        flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingRight: 6,
    },
    unitBadgeBox: {
        minWidth: 60, maxWidth: 136, minHeight: 26,
        paddingHorizontal: 8, paddingVertical: 3,
        borderRadius: 8, borderWidth: 1,
        justifyContent: 'center', alignItems: 'center', position: 'relative',
    },
    unitBadgeText: { fontSize: 12.5, fontWeight: "800", letterSpacing: -0.2 },
    unitBadgeDot: {
        position: 'absolute', bottom: -3, right: -3, width: 9, height: 9,
        borderRadius: 4.5, borderWidth: 2, borderColor: '#FFFFFF'
    },
    listIdentityFull: { marginTop: 4 },
    listProjectContainer: { marginTop: 0 },
    listProjectName: { fontSize: 13.5, fontWeight: "800" },
    listBlockName: { fontSize: 12, fontWeight: "600" },
    listUnit: { fontSize: 13, fontWeight: "600", marginBottom: 6 },

    statusPill: { paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 7, flexDirection: 'row', alignItems: 'center', gap: 4 },
    statusDot: { width: 5.5, height: 5.5, borderRadius: 3 },
    statusPillText: { fontSize: 10, fontWeight: "800", textTransform: 'uppercase' },
    typePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
    typePillText: { fontSize: 9, fontWeight: "800", textTransform: 'uppercase' },

    listFooter: { marginTop: 6, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10, borderWidth: 1 },
    listMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    listMetaText: { fontSize: 11.5, fontWeight: "600" },
    listMetaContainer: { flex: 1 },

    gridRow: { justifyContent: 'space-between', paddingHorizontal: 10 },
    gridCard: {
        width: COLUMN_WIDTH, marginBottom: 16,
        borderRadius: 20, overflow: "hidden", borderWidth: 1,
        elevation: 1, shadowOpacity: 0.02, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }
    },
    gridMediaSlot: { height: 100, justifyContent: 'center', alignItems: 'center', position: 'relative' },
    gridStatusDot: { position: 'absolute', top: 12, left: 12, width: 8, height: 8, borderRadius: 4 },
    gridMenuTrigger: { position: 'absolute', top: 8, right: 8, padding: 4 },
    gridInfo: { padding: 12 },
    gridProject: { fontSize: 14, fontWeight: "800", marginBottom: 2 },
    gridUnit: { fontSize: 11, fontWeight: "600" },
    gridPrice: { fontSize: 17, fontWeight: "900", color: "#2563EB" },

    rightActions: { flexDirection: 'row', paddingLeft: 10 },
    leftActions: { flexDirection: 'row', paddingRight: 10 },
    swipeAction: { width: 70, justifyContent: 'center', alignItems: 'center', height: '100%' },
    swipeLabel: { color: '#fff', fontSize: 10, fontWeight: '800', marginTop: 4 },

    empty: { alignItems: "center", marginTop: 100 },
    emptyText: { marginTop: 16, fontSize: 15, fontWeight: "600", textAlign: 'center' },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },

    menuTrigger: { padding: 4, marginLeft: 8 },
    cardQuickActions: { flexDirection: 'row', gap: 6, alignItems: 'center' },
    quickActionBtn: { width: 30, height: 30, borderRadius: 8, justifyContent: 'center', alignItems: 'center', borderWidth: 1 },

    modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.4)", justifyContent: "flex-end" },
    sheetContainer: { 
        borderTopLeftRadius: 32, 
        borderTopRightRadius: 32, 
        paddingHorizontal: 20, 
        maxHeight: '85%',
        minHeight: 350 
    },
    sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 20 },
    sheetHeader: { marginBottom: 24, alignItems: 'center' },
    sheetTitle: { fontSize: 20, fontWeight: "900" },
    sheetSub: { fontSize: 12, fontWeight: "700", textTransform: 'uppercase', marginTop: 4 },
    actionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: 'center', gap: 12 },
    actionItem: { width: "22%", alignItems: "center", marginBottom: 16 },
    actionIcon: { width: 56, height: 56, borderRadius: 20, justifyContent: "center", alignItems: "center", marginBottom: 8, shadowOpacity: 0.05, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
    actionLabel: { fontSize: 10, fontWeight: "800", textAlign: "center" },

    contactPickerSheet: { borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingBottom: 60, width: '100%' },
    contactItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1 },
    contactInfo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    contactAvatar: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    contactName: { fontSize: 15, fontWeight: '800' },
    contactRole: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    inactiveSelected: { borderWidth: 2 },
    activeSelected: { borderWidth: 2, borderColor: '#22C55E' },

    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
});
