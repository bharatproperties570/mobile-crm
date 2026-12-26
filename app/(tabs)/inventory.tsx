import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, ScrollView,
    TextInput, RefreshControl, ActivityIndicator, Dimensions, Alert, Linking, Animated, Modal, Pressable, Vibration, StatusBar
} from "react-native";
import { FlashList } from "@shopify/flash-list";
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
import { seedDetailEntity } from "@/utils/detailCache";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import InventoryFilterModal from "./inventory/InventoryFilterModal";
import {
    DEFAULT_INVENTORY_FILTERS,
    DEFAULT_INVENTORY_SORT,
    INVENTORY_FILTER_CHIP_LABELS,
    INVENTORY_SORT_OPTIONS,
    InventoryFilters,
    InventorySortOption,
    TECHNICAL_INVENTORY_FILTER_KEYS,
    buildInventoryFilterParams,
    countActiveInventoryFilters,
    formatInventoryFilterChipValue,
    inferInventoryStatsCategoryFromStatus,
    sanitizeInventoryFilters,
} from "@/utils/inventoryFilterUtils";
import { formatSize, getSizeLabel } from "@/utils/format.utils";
import { shareContent } from "@/utils/share";
import { useAppWidth } from "@/utils/responsive";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import ListSkeleton from "@/components/common/ListSkeleton";
import InventoryMapView from "@/components/InventoryMapView";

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

const InventoryCard = memo(({ item, onPress, onCall, onWhatsApp, onSMS, onEmail, onMenuPress, viewMode, onSwipeWillOpen, themeKey }: {
    item: Inventory;
    onPress: (item: Inventory) => void;
    onCall: (item: Inventory) => void;
    onWhatsApp: (item: Inventory) => void;
    onSMS: (item: Inventory) => void;
    onEmail: (item: Inventory) => void;
    onMenuPress: (item: Inventory) => void;
    viewMode: 'list' | 'grid';
    onSwipeWillOpen?: (ref: any) => void;
    themeKey?: string;
}) => {
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const gridColumnWidth = (appWidth - 30) / 2;
    const { getLookupValue } = useLookup();
    const { findUser } = useUsers();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const swipeableRef = useRef<any>(null);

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
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E3A8A' : '#3B82F6' }]} onPress={() => { swipeableRef.current?.close(); onCall(item); }}>
                <Ionicons name="call" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E293B' : '#64748B' }]} onPress={() => { swipeableRef.current?.close(); onSMS(item); }}>
                <Ionicons name="chatbubble" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>SMS</Text>
            </TouchableOpacity>
        </View>
    );

    const renderLeftActions = () => (
        <View style={styles.leftActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#166534' : '#25D366' }]} onPress={() => { swipeableRef.current?.close(); onWhatsApp(item); }}>
                <Ionicons name="logo-whatsapp" size={22} color="#fff" />
                <Text style={styles.swipeLabel}>WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? theme.success + '20' : '#BBF7D0' }]} onPress={() => { swipeableRef.current?.close(); onEmail(item); }}>
                <Ionicons name="mail" size={22} color={isDark ? theme.success : '#166534'} />
                <Text style={[styles.swipeLabel, { color: isDark ? theme.success : '#166534' }]}>Email</Text>
            </TouchableOpacity>
        </View>
    );

    if (viewMode === 'grid') {
        return (
            <Pressable
                onPress={() => onPress(item)}
                style={({ pressed }) => [
                    styles.gridCard,
                    {
                        width: gridColumnWidth,
                        marginHorizontal: 5,
                        backgroundColor: dealCardTheme.intent ? dealCardTheme.backgroundColor : theme.card,
                        borderColor: theme.border,
                        ...(dealCardTheme.borderLeftColor
                            ? { borderLeftColor: dealCardTheme.borderLeftColor, borderLeftWidth: 4 }
                            : {}),
                    },
                    pressed && { opacity: 0.9, transform: [{ scale: 0.975 }] },
                ]}
            >
                <View style={[styles.gridMediaSlot, { backgroundColor: statusColor + (isDark ? '20' : '10') }]}>
                    <Ionicons name={iconName as any} size={32} color={statusColor} />
                    <View style={[styles.gridStatusDot, { backgroundColor: statusColor }]} />
                    <TouchableOpacity style={styles.gridMenuTrigger} onPress={() => onMenuPress(item)}>
                        <Ionicons name="ellipsis-horizontal" size={18} color={statusColor} />
                    </TouchableOpacity>
                </View>
                <View style={styles.gridInfo}>
                    <Text style={[styles.gridProject, { color: theme.text }]} numberOfLines={1}>{item.projectName}</Text>
                    <Text style={[styles.gridUnit, { color: theme.textSecondary }]}>{item.block} • {item.unitNumber || item.unitNo}</Text>
                </View>
            </Pressable>
        );
    }

    return (
        <Swipeable
            key={item._id}
            ref={swipeableRef}
            renderRightActions={renderRightActions}
            renderLeftActions={renderLeftActions}
            friction={2}
            onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                testID={`inventory-card-${item._id}`}
                onPress={() => onPress(item)}
                style={({ pressed }) => [
                    styles.listCard,
                    {
                        backgroundColor: dealCardTheme.backgroundColor,
                        borderColor: theme.border,
                        ...(dealCardTheme.borderLeftColor
                            ? { borderLeftColor: dealCardTheme.borderLeftColor, borderLeftWidth: 4 }
                            : {}),
                    },
                    pressed && { opacity: 0.9, transform: [{ scale: 0.988 }] },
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
                                        onMenuPress(item);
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
            </Pressable>
        </Swipeable>
    );
});

// Senior Optimization: Memoize the card while tracking viewMode and active theme state
const MemoizedInventoryCard = memo(InventoryCard, (prev, next) => {
    return prev.item === next.item &&
           prev.viewMode === next.viewMode &&
           prev.themeKey === next.themeKey &&
           prev.onPress === next.onPress &&
           prev.onMenuPress === next.onMenuPress;
});

export default function InventoryScreen() {
    const themeCtx = useTheme();
    const { theme, isDarkMode } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const appWidth = useAppWidth();
    const gridColumnWidth = (appWidth - 30) / 2;
    const insets = useSafeAreaInsets();
    const isDark = accents.isDark;
    const { trackCall } = useCallTracking();
    const router = useRouter();
    const [viewMode, setViewMode] = useState<'list' | 'grid' | 'map'>('list');
    const [filters, setFilters] = useState<InventoryFilters>(DEFAULT_INVENTORY_FILTERS);
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [activeCount, setActiveCount] = useState(0);
    const [inactiveCount, setInactiveCount] = useState(0);
    const [serverTotalCount, setServerTotalCount] = useState<number | null>(null);
    const activeRowRef = useRef<any>(null);

    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    const lastFetchTime = useRef<number>(0);
    const [activeQuickFilter, setActiveQuickFilter] = useState<'Active' | 'InActive' | ''>('');
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState<InventorySortOption>(DEFAULT_INVENTORY_SORT);
    const { getLookupsByType, getLookupValue } = useLookup();
    const { projects } = useProjects();

    // Action Hub State
    const [selectedInv, setSelectedInv] = useState<Inventory | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
    const userContext = useUsers() as { users?: any[]; teams?: any[] } | undefined;
    const users = userContext?.users || [];
    const teams = userContext?.teams || [];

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

    const {
        items: inventory,
        setItems: setInventory,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        filtering,
        revalidating,
        refreshing,
        loadingMore,
        loadMore,
        refresh: onRefresh,
        reload: reloadInventory,
    } = usePaginatedSearch<Inventory, { filters: InventoryFilters; sortBy: string; sortOrder: number; activeQuickFilter: 'Active' | 'InActive' | '' }>({
        initialFilters: { filters: DEFAULT_INVENTORY_FILTERS, sortBy: sortConfig.by, sortOrder: sortConfig.order, activeQuickFilter: '' },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@cache_inventory_list_default_v1",
        isDefaultFilterFn: (f) =>
            !f.activeQuickFilter &&
            f.sortBy === DEFAULT_INVENTORY_SORT.by &&
            f.sortOrder === DEFAULT_INVENTORY_SORT.order &&
            countActiveInventoryFilters(f.filters) === 0,
        fetcher: (params, opts) => getInventory(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const apiFilters = buildInventoryFilterParams(f.filters);
            const params: Record<string, any> = {
                ...apiFilters,
                page: String(pg),
                limit: String(lim),
                view: 'compact',
                sortBy: f.sortBy,
                sortOrder: String(f.sortOrder),
            };
            if (q) params.search = q;
            if (f.activeQuickFilter) params.statusCategory = f.activeQuickFilter;
            return params;
        },
        onResponse: (res, meta) => {
            if (meta.page === 1) {
                if (!meta.isSearch) lastFetchTime.current = Date.now();
                if (typeof res?.activeCount === 'number') setActiveCount(res.activeCount);
                if (typeof res?.inactiveCount === 'number') setInactiveCount(res.inactiveCount);
                if (typeof res?.totalCount === 'number') setServerTotalCount(res.totalCount);
            }
        },
    });

    const didMountInvFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountInvFiltersRef.current) {
            didMountInvFiltersRef.current = true;
            return;
        }
        setHookFilters({
            filters,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
            activeQuickFilter,
        });
    }, [filters, sortConfig, activeQuickFilter, setHookFilters]);

    const fetchInventory = useCallback(() => {
        reloadInventory(1);
    }, [reloadInventory]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (lastFetchTime.current > 0 && (now - lastFetchTime.current > 120000)) {
                reloadInventory(1);
            }
        }, [reloadInventory])
    );

    const filtered = useMemo(() => {
        const seen = new Set<string>();
        return inventory.filter((i: any) => {
            const id = i?._id || i?.id;
            if (!id || seen.has(id)) return false;
            seen.add(id);
            return true;
        });
    }, [inventory]);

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

    const handleInvPress = useCallback((item: Inventory) => {
        if (activeRowRef.current) {
            activeRowRef.current.close();
            activeRowRef.current = null;
            return;
        }
        seedDetailEntity("inventory", item._id, item);
        router.push({
            pathname: "/inventory-detail",
            params: {
                id: item._id,
                _unitNo: item.unitNumber || item.unitNo || "N/A",
                _projectName: item.projectName || "N/A",
                _status: typeof item.status === 'object' ? (item.status as any)._id : item.status
            }
        });
    }, [router]);

    const handleInvCall = useCallback((item: Inventory) => handleCommunicationAction(item, 'CALL'), [handleCommunicationAction]);
    const handleInvWhatsApp = useCallback((item: Inventory) => handleCommunicationAction(item, 'WHATSAPP'), [handleCommunicationAction]);
    const handleInvSMS = useCallback((item: Inventory) => handleCommunicationAction(item, 'SMS'), [handleCommunicationAction]);
    const handleInvEmail = useCallback((item: Inventory) => handleCommunicationAction(item, 'EMAIL'), [handleCommunicationAction]);
    const handleInvMenu = useCallback((item: Inventory) => openHub(item), []);

    const listThemeKey = `${viewMode}:${isDark ? 'd' : 'l'}:${theme.background}`;
    const listExtraData = `${listThemeKey}:${revalidating ? 'r' : 'i'}`;

    const renderInventoryItem = useCallback(({ item }: { item: Inventory }) => (
        <MemoizedInventoryCard
            item={item}
            viewMode={viewMode === 'grid' ? 'grid' : 'list'}
            themeKey={listThemeKey}
            onPress={handleInvPress}
            onCall={handleInvCall}
            onWhatsApp={handleInvWhatsApp}
            onSMS={handleInvSMS}
            onEmail={handleInvEmail}
            onMenuPress={handleInvMenu}
            onSwipeWillOpen={onSwipeableWillOpen}
        />
    ), [viewMode, listThemeKey, handleInvPress, handleInvCall, handleInvWhatsApp, handleInvSMS, handleInvEmail, handleInvMenu, onSwipeableWillOpen]);

    const handleQuickFilter = (type: 'active' | 'inactive') => {
        const nextCat: 'Active' | 'InActive' = type === 'active' ? 'Active' : 'InActive';
        const isClearing = activeQuickFilter === nextCat;
        setActiveQuickFilter(isClearing ? '' : nextCat);
        setFilters((prev) => {
            if (!prev.status?.length) return prev;
            const next = { ...prev };
            delete next.status;
            return sanitizeInventoryFilters(next);
        });
    };

    const handleRemoveFilterChip = (key: string) => {
        setFilters((prev) => {
            const next: Record<string, any> = { ...prev };
            delete next[key];
            if (key === 'minSize' || key === 'maxSize') {
                if (!next.minSize && !next.maxSize) delete next.sizeUnit;
            }
            if (key === 'minPrice' || key === 'maxPrice') {
                if (!next.minPrice && !next.maxPrice) delete next.priceUnit;
            }
            if (key === 'feedbackOutcome') delete next.feedbackReason;
            if (key === 'location') {
                delete next.locationLat;
                delete next.locationLng;
                delete next.range;
            }
            const cleaned = sanitizeInventoryFilters(next);
            if (key === 'status') setActiveQuickFilter('');
            return cleaned;
        });
    };

    const handleClearAllFilters = () => {
        setFilters(DEFAULT_INVENTORY_FILTERS);
        setActiveQuickFilter('');
    };

    const handleCall = (item: Inventory) => handleCommunicationAction(item, 'CALL');
    const handleWhatsApp = (item: Inventory) => handleCommunicationAction(item, 'WHATSAPP');
    const handleSMS = (item: Inventory) => handleCommunicationAction(item, 'SMS');
    const handleEmail = (item: Inventory) => handleCommunicationAction(item, 'EMAIL');

    const totalMetrics = activeCount + inactiveCount;
    const activePct = totalMetrics > 0 ? Math.round((activeCount / totalMetrics) * 100) : 0;
    const inactivePct = totalMetrics > 0 ? Math.round((inactiveCount / totalMetrics) * 100) : 0;
    const filtersCount = countActiveInventoryFilters(filters);
    const activeFilterEntries = useMemo(
        () =>
            Object.entries(filters).filter(([key, val]) => {
                if (TECHNICAL_INVENTORY_FILTER_KEYS.has(key)) return false;
                if (val === undefined || val === null || val === '') return false;
                if (Array.isArray(val)) return val.filter(Boolean).length > 0;
                if (key === 'range' && val === 'Exact') return false;
                return true;
            }),
        [filters]
    );

    return (
        <View style={[styles.safeArea, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead/Contact Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.header}>
                        <View style={styles.headerTitleCol}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.headerTitle}>Inventory</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{serverTotalCount ?? filtered.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.headerSubtitle}>{totalMetrics || serverTotalCount || inventory.length} Property Units</Text>
                        </View>

                        <View style={styles.headerActions}>
                            <View style={styles.viewModeToggle}>
                                <TouchableOpacity
                                    onPress={() => setViewMode('list')}
                                    style={[styles.viewToggleBtn, viewMode !== 'map' && styles.viewToggleBtnActive]}
                                    accessibilityRole="button"
                                    accessibilityLabel="List view"
                                >
                                    <Ionicons name="list" size={16} color={viewMode !== 'map' ? accents.heroBg : '#CBD5E1'} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => setViewMode('map')}
                                    style={[styles.viewToggleBtn, viewMode === 'map' && styles.viewToggleBtnActive]}
                                    accessibilityRole="button"
                                    accessibilityLabel="Map view"
                                >
                                    <Ionicons name="map" size={16} color={viewMode === 'map' ? accents.heroBg : '#CBD5E1'} />
                                </TouchableOpacity>
                            </View>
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
                                    filtersCount > 0 && { backgroundColor: accents.primary },
                                ]}
                                onPress={() => setShowFilterModal(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Filter inventory"
                            >
                                <Ionicons name="funnel-outline" size={17} color="#FFFFFF" />
                                {filtersCount > 0 && (
                                    <View style={styles.filterBadge}>
                                        <Text style={[styles.filterBadgeText, { color: accents.heroBg }]}>{filtersCount}</Text>
                                    </View>
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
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
                        {(searching || filtering || revalidating || (loading && inventory.length > 0)) && (
                            <ActivityIndicator size="small" color={accents.primaryTint} style={{ marginRight: 6 }} />
                        )}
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
                                activeQuickFilter === 'InActive' && styles.inactiveSegmentActive,
                            ]}
                            onPress={() => handleQuickFilter('inactive')}
                            activeOpacity={0.75}
                        >
                            <View style={styles.segmentContent}>
                                <Text style={[styles.segmentLabel, activeQuickFilter === 'InActive' && { color: '#FBBF24' }]}>INACTIVE</Text>
                                <View style={styles.segmentStats}>
                                    <Text style={[styles.segmentCount, activeQuickFilter === 'InActive' && { color: '#FDE68A' }]}>{inactiveCount}</Text>
                                    <Text style={[styles.segmentPercent, activeQuickFilter === 'InActive' && { color: '#FCD34D' }]}>{inactivePct}%</Text>
                                </View>
                            </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[
                                styles.flowSegment,
                                styles.activeSegment,
                                activeQuickFilter === 'Active' && styles.activeSegmentActive,
                            ]}
                            onPress={() => handleQuickFilter('active')}
                            activeOpacity={0.75}
                        >
                            <View style={styles.activeContent}>
                                <Text style={[styles.segmentLabel, activeQuickFilter === 'Active' && { color: '#34D399' }]}>ACTIVE</Text>
                                <View style={styles.segmentStats}>
                                    <Text style={[styles.segmentCount, activeQuickFilter === 'Active' && { color: '#A7F3D0' }]}>{activeCount}</Text>
                                    <Text style={[styles.segmentPercent, activeQuickFilter === 'Active' && { color: '#6EE7B7' }]}>{activePct}%</Text>
                                </View>
                            </View>
                            <View style={[styles.flowArrow, { borderLeftColor: activeQuickFilter === 'InActive' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255, 255, 255, 0.12)' }]} />
                        </TouchableOpacity>
                    </View>
                </SafeAreaView>
            </View>

            {/* Active Web-Aligned Filter Chips Bar */}
            {activeFilterEntries.length > 0 && (
                <View style={[styles.activeChipsBar, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderBottomColor: theme.border }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.activeChipsScroll}>
                        {activeFilterEntries.map(([key, val]) => {
                            const label = INVENTORY_FILTER_CHIP_LABELS[key] || key;
                            const valueText = formatInventoryFilterChipValue(key, val, {
                                filters,
                                users,
                                teams,
                                getLookupValue,
                            });
                            return (
                                <View
                                    key={key}
                                    style={[
                                        styles.activeChip,
                                        {
                                            backgroundColor: accents.primarySoft,
                                            borderColor: accents.borderFocus,
                                        },
                                    ]}
                                >
                                    <Text style={[styles.activeChipText, { color: accents.primaryTint }]} numberOfLines={1}>
                                        {label}: {valueText}
                                    </Text>
                                    <TouchableOpacity
                                        onPress={() => handleRemoveFilterChip(key)}
                                        accessibilityLabel={`Remove ${label} filter`}
                                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                    >
                                        <Ionicons name="close-circle" size={14} color={accents.primaryTint} />
                                    </TouchableOpacity>
                                </View>
                            );
                        })}
                        <TouchableOpacity onPress={handleClearAllFilters} style={styles.clearAllChip}>
                            <Text style={styles.clearAllChipText}>Clear All</Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            )}

            {(loading || filtering) && inventory.length === 0 ? (
                <ListSkeleton count={6} variant={viewMode === 'grid' ? 'grid' : 'card'} />
            ) : viewMode === 'map' ? (
                <InventoryMapView
                    items={filtered}
                    projects={projects}
                    theme={theme}
                    isDark={isDark}
                    accentColor={accents.primary}
                    getLookupValue={getLookupValue}
                    onOpenInventory={(item) => handleInvPress(item)}
                    onSwitchToList={() => setViewMode('list')}
                />
            ) : (
                <FlashList
                    data={filtered}
                    key={viewMode}
                    extraData={listExtraData}
                    keyExtractor={(item: Inventory) => item._id}
                    numColumns={viewMode === 'grid' ? 2 : 1}
                    onScrollBeginDrag={() => {
                        if (activeRowRef.current) {
                            activeRowRef.current.close();
                            activeRowRef.current = null;
                        }
                    }}
                    renderItem={renderInventoryItem}
                    contentContainerStyle={viewMode === 'grid' ? { ...styles.list, paddingHorizontal: 5 } : styles.list}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.5}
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
                            subtitle="Order units by sequence, project, size, price, or activity"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {INVENTORY_SORT_OPTIONS.map((opt) => {
                                const selected = sortConfig.label === opt.label;
                                const activeColor = accents.primaryTint;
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
                                                backgroundColor: selected ? accents.primarySoft : (isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC'),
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

            {/* Enterprise Inventory Filter Drawer (1:1 aligned with Web CRM) */}
            <InventoryFilterModal
                visible={showFilterModal}
                onClose={() => setShowFilterModal(false)}
                filters={filters}
                statusCategory={activeQuickFilter}
                onStatusCategoryChange={(cat) => setActiveQuickFilter(cat)}
                onApply={(newFilters) => {
                    const cleaned = sanitizeInventoryFilters(newFilters);
                    setFilters(cleaned);
                    if (cleaned.status?.length) {
                        setActiveQuickFilter(inferInventoryStatsCategoryFromStatus(cleaned.status));
                    }
                }}
                onReset={handleClearAllFilters}
                projects={projects}
                users={users}
                teams={teams}
                totalRecords={totalMetrics || serverTotalCount || inventory.length}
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
    viewModeToggle: {
        flexDirection: 'row',
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        borderRadius: 10,
        padding: 2,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    viewToggleBtn: { paddingVertical: 5, paddingHorizontal: 8, borderRadius: 8 },
    viewToggleBtnActive: { backgroundColor: '#FFFFFF' },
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
    activeChipsBar: {
        borderBottomWidth: 1,
        paddingVertical: 8,
    },
    activeChipsScroll: {
        paddingHorizontal: 12,
        gap: 8,
        alignItems: 'center',
    },
    activeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        maxWidth: 240,
    },
    activeChipText: {
        fontSize: 11.5,
        fontWeight: '700',
    },
    clearAllChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
    },
    clearAllChipText: {
        fontSize: 11.5,
        fontWeight: '800',
        color: '#EF4444',
    },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110 },
    listCard: {
        marginBottom: 6, borderRadius: 14,
        overflow: "hidden", borderWidth: 1,
    },
    listMain: { width: '100%', paddingHorizontal: 11, paddingVertical: 9 },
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
