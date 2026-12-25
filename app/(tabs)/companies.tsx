import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
    View, Text, StyleSheet, FlatList, TouchableOpacity,
    TextInput, RefreshControl, ActivityIndicator, Linking, Animated, Modal, Pressable, Alert, Dimensions, ScrollView, StatusBar
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable } from "react-native-gesture-handler";
import { getCompanies, type Company } from "@/services/companies.service";
import { lookupVal, safeApiCall, safeApiCallSingle, extractList } from "@/services/api.helpers";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useLookup } from "@/context/LookupContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useUsers } from "@/context/UserContext";
import { Vibration, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { updateCompany } from "@/services/companies.service";
import CompanyFilterModal from "@/components/filter/CompanyFilterModal";
import { ActiveFilterChipsBar } from "@/components/filter/EnterpriseFilterPrimitives";
import {
    CompanyFilters,
    EMPTY_COMPANY_FILTERS,
    buildCompanyApiParams,
    countActiveCompanyFilters,
} from "@/utils/companyFilterUtils";
import { buildGenericFilterChips } from "@/utils/filterOptionHelpers";
import { getCompanyGroups, CompanyGroup, bulkAssignCompanies, createCompanyGroup, deleteCompanyGroup } from "@/services/companyGroups.service";
import api from "@/services/api";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";

const RELATIONSHIP_COLORS_LIGHT: Record<string, string> = {
    'Developer': '#3B82F6',
    'Channel Partner': '#10B981',
    'Vendor': '#F59E0B',
    'Land Owner': '#8B5CF6',
    'Institutional Owner': '#6366F1',
    'Other': '#64748B'
};

const RELATIONSHIP_COLORS_DARK: Record<string, string> = {
    'Developer': '#60A5FA',
    'Channel Partner': '#34D399',
    'Vendor': '#FBBF24',
    'Land Owner': '#A78BFA',
    'Institutional Owner': '#818CF8',
    'Other': '#94A3B8'
};

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;

function resolveCompanyField(
    val: unknown,
    lookupType: string,
    getLookupValue?: (t: string, v: any) => string
): string {
    if (!val) return "";
    if (typeof val === "object" && val !== null) {
        const obj = val as Record<string, any>;
        const direct = obj.lookup_value || obj.fullName || obj.name || obj.label || obj.value;
        if (direct && typeof direct !== "object") {
            const s = String(direct).trim();
            if (s && s !== "—" && !OBJECT_ID_HEX_RE.test(s)) return s;
        }
        if (obj._id && getLookupValue) {
            const fromId = getLookupValue(lookupType, obj._id);
            if (fromId && fromId !== "—" && !OBJECT_ID_HEX_RE.test(fromId)) return fromId;
        }
        return "";
    }
    if (typeof getLookupValue === "function") {
        const looked = getLookupValue(lookupType, val);
        if (looked && looked !== "—" && !OBJECT_ID_HEX_RE.test(String(looked).trim())) {
            return String(looked).trim();
        }
    }
    const raw = lookupVal(val).trim();
    if (!raw || raw === "—" || raw === "[object Object]" || OBJECT_ID_HEX_RE.test(raw)) return "";
    return raw;
}

const CompanyCard = ({ company, onPress, onMenuPress, idx, groups = [], onSwipeWillOpen }: { company: Company, onPress: () => void, onMenuPress: () => void, idx: number, groups?: CompanyGroup[], onSwipeWillOpen?: (ref: any) => void }) => {
    if (!company) return null;
    const { theme, isDarkMode } = useTheme();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const { trackCall } = useCallTracking();
    const relLabel = resolveCompanyField(company.relationshipType, 'RelationshipType', getLookupValue);
    const color = (isDark ? RELATIONSHIP_COLORS_DARK : RELATIONSHIP_COLORS_LIGHT)[relLabel] || '#64748B';

    const phone = company.phones?.[0]?.phoneNumber;
    const email = company.emails?.[0]?.address;
    const websiteUrl = company.website || (company as any).websiteUrl || "";

    const swipeableRef = useRef<any>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(1)).current;

    const animatePress = (toValue: number) => {
        Animated.spring(scaleAnim, {
            toValue,
            useNativeDriver: true,
            tension: 100,
            friction: 5
        }).start();
    };

    useEffect(() => {
        Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 400,
            delay: idx * 30,
            useNativeDriver: true,
        }).start();
    }, [idx]);

    const openWhatsApp = () => {
        if (!phone) return;
        const cleanPhone = phone.replace(/[^0-9]/g, "");
        Linking.openURL(`whatsapp://send?phone=${cleanPhone.length === 10 ? "91" + cleanPhone : cleanPhone}`);
    };

    const renderRightActions = () => (
        <View style={styles.rightActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#1E40AF' : "#2563EB" }]} onPress={() => { swipeableRef.current?.close(); trackCall(phone || "", company._id, "Company", company.name); }}>
                <Ionicons name="call" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>Call</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#92400E' : "#F59E0B" }]} onPress={() => { swipeableRef.current?.close(); phone && Linking.openURL(`sms:${phone}`); }}>
                <Ionicons name="chatbubble" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>SMS</Text>
            </TouchableOpacity>
        </View>
    );

    const renderLeftActions = () => (
        <View style={styles.leftActions}>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#065F46' : "#10B981" }]} onPress={() => { swipeableRef.current?.close(); openWhatsApp(); }}>
                <Ionicons name="logo-whatsapp" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.swipeAction, { backgroundColor: isDark ? '#3730A3' : "#6366F1" }]} onPress={() => { swipeableRef.current?.close(); email && Linking.openURL(`mailto:${email}`); }}>
                <Ionicons name="mail" size={20} color="#fff" />
                <Text style={styles.swipeLabel}>Email</Text>
            </TouchableOpacity>
        </View>
    );

    const companyGroups = useMemo(() => {
        const groupIds = (company as any).groups || [];
        return groups.filter(g => groupIds.includes(g._id));
    }, [company, groups]);

    return (
        <Swipeable
            ref={swipeableRef}
            renderRightActions={renderRightActions}
            renderLeftActions={renderLeftActions}
            onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                onPressIn={() => animatePress(0.985)}
                onPressOut={() => animatePress(1)}
                unstable_pressDelay={50}
                onPress={onPress}
            >
                <Animated.View
                    style={[
                        {
                            opacity: fadeAnim,
                            transform: [
                                { scale: scaleAnim },
                                { translateY: fadeAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
                            ],
                        },
                    ]}
                >
                    <View
                        style={[
                            styles.card,
                            {
                                backgroundColor: isDark ? theme.card : "#FFFFFF",
                                borderColor: theme.border,
                            },
                        ]}
                    >
                        <View style={styles.cardHeader}>
                            <View style={[styles.companyBadgeIcon, { backgroundColor: color + (isDark ? "24" : "15") }]}>
                                <Ionicons name="briefcase" size={18} color={color} />
                                <View style={[styles.companyBadgeDot, { backgroundColor: color, borderColor: isDark ? (theme.card || "#181818") : "#FFFFFF" }]} />
                            </View>

                            <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={[styles.companyName, { color: theme.text }]} numberOfLines={1}>{company.name}</Text>
                                    {Boolean((company as any)?.isVerifiedBroker) && (
                                        <Ionicons name="checkmark-circle" size={15} color="#2563EB" />
                                    )}
                                </View>

                                {(() => {
                                    const typeName =
                                        resolveCompanyField((company as any).companyType, 'CompanyType', getLookupValue) ||
                                        resolveCompanyField((company as any).category, 'Category', getLookupValue);
                                    const indName = resolveCompanyField(company.industry, 'Industry', getLookupValue);
                                    const isAgent = (typeName?.toLowerCase() === 'real estate agent' || indName?.toLowerCase() === 'real estate agent' || typeName?.toLowerCase() === 'channel partner');

                                    const textColor = isAgent ? (isDark ? '#FB923C' : '#EA580C') : '#2563EB';
                                    const bgColor = isAgent ? (isDark ? 'rgba(234, 88, 12, 0.15)' : '#FFF7ED') : (isDark ? 'rgba(37, 99, 235, 0.18)' : '#EFF6FF');

                                    if (typeName || indName) {
                                        return (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: bgColor, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, gap: 4, marginTop: 4 }}>
                                                <Ionicons name="pricetag-outline" size={10} color={textColor} />
                                                <Text style={{ fontSize: 10, fontWeight: '800', color: textColor, textTransform: 'uppercase' }} numberOfLines={1} ellipsizeMode="tail">
                                                    {[typeName, indName].filter(Boolean).join(' • ')}
                                                </Text>
                                            </View>
                                        );
                                    }
                                    return null;
                                })()}
                            </View>

                            <TouchableOpacity
                                style={styles.menuTrigger}
                                onPress={(e) => {
                                    e?.stopPropagation?.();
                                    onMenuPress();
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={`Actions for ${company.name}`}
                            >
                                <Ionicons name="ellipsis-vertical" size={18} color={theme.textLight} />
                            </TouchableOpacity>
                        </View>

                        {companyGroups.length > 0 && (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                                {companyGroups.map(g => (
                                    <View key={g._id} style={{ backgroundColor: g.color + '15', paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6, borderWidth: 1, borderColor: g.color + '30' }}>
                                        <Text style={{ fontSize: 9.5, fontWeight: '800', color: g.color }}>{g.name.toUpperCase()}</Text>
                                    </View>
                                ))}
                            </View>
                        )}

                        {(() => {
                            const addrObj =
                                (company as any).addresses?.registeredOffice ||
                                (company as any).addresses?.headOffice ||
                                (company as any).addresses?.corporateOffice ||
                                (Array.isArray((company as any).addresses?.branchOffice)
                                    ? (company as any).addresses?.branchOffice[0]
                                    : (company as any).addresses?.branchOffice) ||
                                (Array.isArray((company as any).addresses?.siteOffice)
                                    ? (company as any).addresses?.siteOffice[0]
                                    : (company as any).addresses?.siteOffice);
                            const cityText = resolveCompanyField(addrObj?.city, 'City', getLookupValue);
                            const stateText = resolveCompanyField(addrObj?.state, 'State', getLookupValue);
                            const locString = [cityText, stateText].filter(Boolean).join(', ');

                            if (!phone && !email && !locString) return null;

                            return (
                                <View
                                    style={[
                                        styles.metaFooterBox,
                                        {
                                            backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                >
                                    {Boolean(phone || email) && (
                                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                                            {Boolean(phone) && (
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                                    <Ionicons name="call-outline" size={12.5} color="#22C55E" />
                                                    <Text style={{ fontSize: 12.5, color: theme.textSecondary, fontWeight: '600' }}>{phone}</Text>
                                                </View>
                                            )}
                                            {Boolean(email) && (
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                                                    <Ionicons name="mail-outline" size={12.5} color="#38BDF8" />
                                                    <Text style={{ fontSize: 12.5, color: theme.textSecondary, fontWeight: '600' }} numberOfLines={1}>{email}</Text>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {Boolean(locString) && (
                                        <View style={[styles.locationRow, Boolean(phone || email) && { marginTop: 6 }]}>
                                            <Ionicons name="location-outline" size={13} color="#EF4444" />
                                            <Text style={[styles.locationText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                {locString}
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            );
                        })()}
                    </View>
                </Animated.View>
            </Pressable>
        </Swipeable>
    );
};

export default function CompaniesScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const router = useRouter();
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [filters, setFilters] = useState<CompanyFilters>(EMPTY_COMPANY_FILTERS);
    const [activeTab, setActiveTab] = useState<'all' | 'verified' | 'partners' | 'developers'>('all');
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' });

    const activeRowRef = useRef<any>(null);
    const lastFetchTime = useRef<number>(0);

    const {
        items: companies,
        setItems: setCompanies,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        refreshing,
        loadingMore,
        loadMore,
        refresh: onRefresh,
        reload: reloadCompanies,
    } = usePaginatedSearch<Company, { activeTab: string; sortBy: string; sortOrder: number; filters: CompanyFilters }>({
        initialFilters: { activeTab: 'all', sortBy: 'createdAt', sortOrder: -1, filters: EMPTY_COMPANY_FILTERS },
        limit: 20,
        debounceMs: 350,
        cacheKey: "@cache_companies_list_default_v1",
        isDefaultFilterFn: (f) =>
            f.activeTab === 'all' &&
            f.sortBy === 'createdAt' &&
            f.sortOrder === -1 &&
            countActiveCompanyFilters(f.filters) === 0,
        fetcher: (params, opts) => getCompanies(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const apiFilters = buildCompanyApiParams(f.filters);
            const params: Record<string, any> = {
                ...apiFilters,
                page: String(pg),
                limit: String(lim),
                view: 'compact',
                sortBy: f.sortBy,
                sortOrder: String(f.sortOrder),
            };
            if (q) params.search = q;
            if (f.activeTab === 'verified') params.isVerifiedBroker = 'true';
            else if (f.activeTab !== 'all') params.tab = f.activeTab;
            return params;
        },
        onResponse: (_res, meta) => {
            if (meta.page === 1 && !meta.isSearch) {
                lastFetchTime.current = Date.now();
            }
        },
    });

    const didMountCompanyFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountCompanyFiltersRef.current) {
            didMountCompanyFiltersRef.current = true;
            return;
        }
        setHookFilters({
            activeTab,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
            filters,
        });
    }, [activeTab, sortConfig, filters, setHookFilters]);
    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    // Action Hub State
    const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const [showGroupPicker, setShowGroupPicker] = useState(false);
    const [groups, setGroups] = useState<CompanyGroup[]>([]);
    const [loadingGroups, setLoadingGroups] = useState(false);
    const [isCreatingGroup, setIsCreatingGroup] = useState(false);
    const [newGroupName, setNewGroupName] = useState("");
    const [newGroupColor, setNewGroupColor] = useState("#6366F1");
    const [creatingGroup, setCreatingGroup] = useState(false);
    const [showGlobalGroups, setShowGlobalGroups] = useState(false);
    
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
    const userCtx = (useUsers() as any) || {};
    const users: any[] = userCtx.users || [];
    const teams: any[] = userCtx.teams || [];

    const fetchGroups = async () => {
        setLoadingGroups(true);
        try {
            const res = await safeApiCall(getCompanyGroups);
            if (!res.error) {
                // safeApiCall already returns the list in .data
                setGroups(res.data as any);
            } else {
                console.warn("[Groups] Fetch failed:", res.error);
            }
        } catch (err) {
            console.error("[Groups] Critical fetch error:", err);
        } finally {
            setLoadingGroups(false);
        }
    };

    useEffect(() => {
        fetchGroups();
    }, []);

    const handleCreateGroup = async () => {
        if (!newGroupName.trim()) return;
        setCreatingGroup(true);
        try {
            const res = await safeApiCallSingle(() => createCompanyGroup({
                name: newGroupName,
                color: newGroupColor,
                category: 'Broker'
            }));

            if (!res.error) {
                // Refetch to ensure state is perfectly in sync with server
                await fetchGroups();
                
                setNewGroupName("");
                setIsCreatingGroup(false); 
                Vibration.vibrate(10);
                
                if (showGlobalGroups) {
                    Alert.alert("Success", "Group created and added to list.");
                } else {
                    setShowGroupPicker(false);
                    closeHub();
                    Alert.alert("Success", "New broker group created!");
                }
            } else {
                const errorMsg = res.error || "Failed to create group. The name might already exist.";
                Alert.alert("Creation Failed", errorMsg);
            }
        } catch (err) {
            console.error("[Groups] Create handler error:", err);
            Alert.alert("Error", "An unexpected error occurred while updating the UI.");
        } finally {
            setCreatingGroup(false);
        }
    };

    const handleDeleteGroup = async (groupId: string) => {
        Alert.alert(
            "Delete Group",
            "Are you sure? This will remove this group from all companies.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive",
                    onPress: async () => {
                        const res = await safeApiCallSingle(() => deleteCompanyGroup(groupId));
                        if (!res.error) {
                            setGroups(prev => prev.filter(g => g._id !== groupId));
                            Vibration.vibrate(20);
                        } else {
                            Alert.alert("Delete Failed", res.error);
                        }
                    }
                }
            ]
        );
    };

    const openHub = (company: Company) => {
        setSelectedCompany(company);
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
            setSelectedCompany(null);
            setShowReassign(false);
        });
    };

    const fetchCompanies = useCallback(() => {
        reloadCompanies(1);
    }, [reloadCompanies]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (lastFetchTime.current > 0 && (now - lastFetchTime.current > 120000)) {
                reloadCompanies(1);
            }
        }, [reloadCompanies])
    );

    const filtered = useMemo(() => {
        const seen = new Set<string>();
        return companies.filter((c: any) => {
            const id = c?._id || c?.id;
            if (!id || seen.has(id)) return false;
            seen.add(id);

            if (activeTab === 'verified' && !c.isVerifiedBroker) return false;
            if (activeTab === 'partners') {
                const t = (lookupVal(c.companyType) || lookupVal(c.relationshipType) || '').toLowerCase();
                if (!t.includes('partner') && !t.includes('agent') && !t.includes('broker')) return false;
            }
            if (activeTab === 'developers') {
                const t = (lookupVal(c.companyType) || lookupVal(c.relationshipType) || '').toLowerCase();
                if (!t.includes('developer') && !t.includes('builder')) return false;
            }
            return true;
        });
    }, [companies, activeTab]);

    const activeFilterCount = useMemo(() => countActiveCompanyFilters(filters), [filters]);

    const companyFilterChips = useMemo(
        () =>
            buildGenericFilterChips<CompanyFilters>(
                filters,
                EMPTY_COMPANY_FILTERS,
                {
                    groups: 'Groups',
                    industry: 'Industry',
                    companyType: 'Type',
                    source: 'Source',
                    subSource: 'Sub-Source',
                    employeesCount: 'Employees',
                    state: 'State',
                    city: 'City',
                    location: 'Location',
                    pincode: 'Pincode',
                    teams: 'Teams',
                    assignedTo: 'Assigned',
                    relationshipType: 'Relationship',
                    commissionAgreementStatus: 'Agreement',
                    isVerifiedBroker: 'Verified Broker',
                    isPreferredPartner: 'Preferred Partner',
                    reachability: 'Reachability',
                    visibleTo: 'Visibility',
                    activityFilter: 'Activity',
                    datePreset: 'Date',
                    createdFrom: 'From',
                    createdTo: 'To',
                },
                (key) => setFilters((prev) => ({ ...prev, [key]: EMPTY_COMPANY_FILTERS[key] }))
            ),
        [filters]
    );

    return (
        <View style={[styles.container, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead/Contact Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.header}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Companies</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{filtered.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>{companies.length} industry partners</Text>
                        </View>

                        <View style={styles.headerRightBtns}>
                            <TouchableOpacity
                                style={styles.heroIconBtn}
                                onPress={() => setShowGlobalGroups(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Manage company groups"
                            >
                                <Ionicons name="pricetags-outline" size={18} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.heroIconBtn}
                                onPress={() => setSortVisible(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Sort companies"
                            >
                                <Ionicons name="swap-vertical" size={18} color="#E2E8F0" />
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[
                                    styles.heroIconBtn,
                                    activeFilterCount > 0 && { backgroundColor: accents.primary },
                                ]}
                                onPress={() => setShowFilterModal(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Filter companies"
                            >
                                <Ionicons name="funnel-outline" size={17} color="#FFFFFF" />
                                {activeFilterCount > 0 && (
                                    <View style={styles.filterBadge}>
                                        <Text style={[styles.filterBadgeText, { color: accents.heroBg }]}>{activeFilterCount}</Text>
                                    </View>
                                )}
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                onPress={() => router.push("/add-company")}
                                accessibilityRole="button"
                                accessibilityLabel="Add company"
                            >
                                <Ionicons name="add" size={20} color="#fff" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    <View style={styles.searchBar}>
                        <Ionicons name="search" size={17} color="#94A3B8" />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search Partners, Industries, Types..."
                            placeholderTextColor="#94A3B8"
                            value={search}
                            onChangeText={setSearch}
                        />
                        {(searching || (loading && companies.length > 0)) && (
                            <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 6 }} />
                        )}
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <Ionicons name="close-circle" size={17} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>
                </SafeAreaView>

                {/* Clean Underline Segment Tabs matching DetailHeroHeader */}
                <View
                    style={[
                        styles.tabsSurface,
                        {
                            backgroundColor: isDark ? theme.card : '#FFFFFF',
                            borderBottomColor: theme.border,
                        },
                    ]}
                >
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
                        {[
                            { key: 'all', label: 'All' },
                            { key: 'verified', label: 'Verified' },
                            { key: 'partners', label: 'Partners' },
                            { key: 'developers', label: 'Developers' },
                        ].map((tab) => {
                            const isActive = activeTab === tab.key;
                            const activeColor = accents.primary;
                            const inactiveColor = isDark ? theme.textSecondary : '#475569';
                            return (
                                <TouchableOpacity
                                    key={tab.key}
                                    style={[
                                        styles.tabItem,
                                        isActive && { borderBottomColor: activeColor },
                                    ]}
                                    onPress={() => {
                                        Vibration.vibrate(10);
                                        setActiveTab(tab.key as any);
                                    }}
                                    activeOpacity={0.75}
                                >
                                    <Text
                                        style={[
                                            styles.tabLabel,
                                            { color: isActive ? activeColor : inactiveColor },
                                            isActive && styles.tabLabelActive,
                                        ]}
                                    >
                                        {tab.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            </View>

            <ActiveFilterChipsBar chips={companyFilterChips} onClearAll={() => setFilters(EMPTY_COMPANY_FILTERS)} />

            {loading && companies.length === 0 ? (
                <View style={styles.center}><ActivityIndicator size="large" color={accents.primary} /></View>
            ) : (
                    <FlatList
                        data={filtered}
                        keyExtractor={(item) => item._id}
                        onScrollBeginDrag={() => {
                            if (activeRowRef.current) {
                                activeRowRef.current.close();
                                activeRowRef.current = null;
                            }
                        }}
                        renderItem={({ item, index: idx }) => (
                            <CompanyCard
                                company={item}
                                idx={idx}
                                groups={groups}
                                onPress={() => {
                                    if (activeRowRef.current) { 
                                        activeRowRef.current.close(); 
                                        activeRowRef.current = null; 
                                        return; 
                                    }
                                    router.push(`/company-detail?id=${item._id}`);
                                }}
                                onMenuPress={() => openHub(item)}
                                onSwipeWillOpen={onSwipeableWillOpen}
                            />
                        )}
                        contentContainerStyle={styles.list}
                        initialNumToRender={8}
                        maxToRenderPerBatch={10}
                        windowSize={5}
                        removeClippedSubviews={Platform.OS === 'android'}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.5}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />}
                        ListFooterComponent={loadingMore ? <ActivityIndicator color={accents.primary} style={{ marginVertical: 20 }} /> : null}
                        ListEmptyComponent={
                            <View style={styles.empty}>
                                <Ionicons name="business-outline" size={64} color={theme.border} />
                                <Text style={[styles.emptyText, { color: theme.textLight }]}>{search ? "No partners found" : "Database is empty"}</Text>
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
                                backgroundColor: isDark ? (theme.card || "#181818") : "#FFFFFF",
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Companies"
                            subtitle="Order partners by date or name"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Name (A-Z)', by: 'name', order: 1, icon: 'text-outline' },
                            ].map((opt: any) => {
                                const selected = sortConfig.label === opt.label;
                                const activeColor = accents.primary;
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
                                                backgroundColor: selected ? accents.primaryTint : (isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC'),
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

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={closeHub}>
                    {selectedCompany && (() => {
                        const selectedCompanyColor = (isDark ? RELATIONSHIP_COLORS_DARK : RELATIONSHIP_COLORS_LIGHT)[lookupVal(selectedCompany.relationshipType)] || '#3B82F6';
                        return (
                        <Animated.View
                            style={[
                                actionSheetStyles.sheetContainer,
                                {
                                    backgroundColor: isDark ? (theme.card || "#181818") : "#FFFFFF",
                                    borderColor: theme.border,
                                    borderTopWidth: isDark ? 1 : 0,
                                    transform: [{ translateY: slideAnim }],
                                },
                            ]}
                        >
                        <ActionSheetHeader
                            title={selectedCompany.name || "Company Actions"}
                            subtitle={lookupVal(selectedCompany.relationshipType) || "Industry Partner"}
                            accentColor={selectedCompanyColor}
                            icon="briefcase"
                            onClose={closeHub}
                            accessibilityLabel="Close company actions"
                        />

                        <View style={actionSheetStyles.sheetBody}>
                            <View style={actionSheetStyles.actionGrid}>
                                <ActionGridTile
                                    icon="create"
                                    label="Edit"
                                    color="#2563EB"
                                    onPress={() => { router.push(`/add-company?id=${selectedCompany._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="person-add"
                                    label="Add Employee"
                                    color="#7C3AED"
                                    onPress={() => { router.push(`/add-employee?companyId=${selectedCompany._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="people"
                                    label="Assign"
                                    color="#8B5CF6"
                                    active={showReassign}
                                    onPress={() => setShowReassign(!showReassign)}
                                />
                                <ActionGridTile
                                    icon="add-circle"
                                    label="Activity"
                                    color="#0EA5E9"
                                    onPress={() => { router.push(`/add-activity?id=${selectedCompany._id}&type=Company`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="checkmark-circle"
                                    label={(selectedCompany as any)?.isVerifiedBroker ? "Verified" : "Verify"}
                                    color={(selectedCompany as any)?.isVerifiedBroker ? "#2563EB" : "#10B981"}
                                    active={Boolean((selectedCompany as any)?.isVerifiedBroker)}
                                    onPress={async () => {
                                        const newStatus = !(selectedCompany as any)?.isVerifiedBroker;
                                        const res = await safeApiCall(() => updateCompany(selectedCompany._id, { isVerifiedBroker: newStatus }));
                                        if (!res.error) {
                                            setCompanies(prev => prev.map(c => c._id === selectedCompany._id ? { ...c, isVerifiedBroker: newStatus } : c));
                                            Vibration.vibrate(50);
                                            closeHub();
                                        }
                                    }}
                                />
                            </View>

                            {showGroupPicker && (
                                <View style={{ backgroundColor: isDark ? 'rgba(219, 39, 119, 0.05)' : '#FDF2F8', padding: 20, marginTop: 10 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                        <Text style={{ fontSize: 14, fontWeight: '700', color: '#DB2777' }}>ASSIGN TO GROUPS</Text>
                                        <TouchableOpacity onPress={() => setShowGroupPicker(false)}>
                                            <Ionicons name="close" size={20} color={theme.textLight} />
                                        </TouchableOpacity>
                                    </View>
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                        {groups.map((g) => {
                                            const isSelected = (selectedCompany as any)?.groups?.includes(g._id);
                                            return (
                                                <TouchableOpacity
                                                    key={g._id}
                                                    style={{ 
                                                        backgroundColor: isSelected ? g.color : g.color + '15',
                                                        paddingHorizontal: 12,
                                                        paddingVertical: 6,
                                                        borderRadius: 8,
                                                        borderWidth: 1,
                                                        borderColor: g.color + '30',
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        gap: 6
                                                    }}
                                                    onPress={async () => {
                                                        const action = isSelected ? 'remove' : 'add';
                                                        const res = await safeApiCall(() => bulkAssignCompanies([selectedCompany!._id], [g._id], action));
                                                        if (!res.error) {
                                                            setCompanies(prev => prev.map(c => {
                                                                if (c._id === selectedCompany!._id) {
                                                                    const currentGroups = (c as any).groups || [];
                                                                    const updatedGroups = isSelected 
                                                                        ? currentGroups.filter((id: string) => id !== g._id)
                                                                        : [...currentGroups, g._id];
                                                                    return { ...c, groups: updatedGroups };
                                                                }
                                                                return c;
                                                            }));
                                                            Vibration.vibrate(10);
                                                        }
                                                    }}
                                                >
                                                    <Text style={{ color: isSelected ? '#fff' : g.color, fontWeight: '800', fontSize: 11 }}>{g.name.toUpperCase()}</Text>
                                                    {isSelected && <Ionicons name="checkmark" size={14} color="#fff" />}
                                                </TouchableOpacity>
                                            );
                                        })}
                                        <TouchableOpacity 
                                            style={{ backgroundColor: theme.border, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderStyle: 'dashed', borderWidth: 1 }}
                                            onPress={() => setIsCreatingGroup(true)}
                                        >
                                            <Text style={{ color: theme.textLight, fontWeight: '700', fontSize: 11 }}>+ NEW GROUP</Text>
                                        </TouchableOpacity>
                                    </View>

                                    {isCreatingGroup && (
                                        <View style={{ marginTop: 15, padding: 12, backgroundColor: theme.card, borderRadius: 12, borderWidth: 1, borderColor: theme.primary + '30' }}>
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: theme.text, marginBottom: 8 }}>NEW GROUP NAME</Text>
                                            <TextInput 
                                                style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9', padding: 10, borderRadius: 8, color: theme.text, fontSize: 14, fontWeight: '600' }}
                                                placeholder="e.g. DLF Specialists"
                                                placeholderTextColor={theme.textLight + '60'}
                                                value={newGroupName}
                                                onChangeText={setNewGroupName}
                                                autoFocus
                                            />
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                                    {['#6366F1', '#10B981', '#F59E0B', '#EF4444', '#EC4899'].map(c => (
                                                        <TouchableOpacity 
                                                            key={c} 
                                                            style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c, borderWidth: newGroupColor === c ? 2 : 0, borderColor: theme.text }}
                                                            onPress={() => setNewGroupColor(c)}
                                                        />
                                                    ))}
                                                </View>
                                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                                    <TouchableOpacity onPress={() => setIsCreatingGroup(false)}>
                                                        <Text style={{ color: theme.textLight, fontWeight: '700' }}>Cancel</Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity 
                                                        onPress={handleCreateGroup} 
                                                        style={{ backgroundColor: theme.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, minWidth: 80, alignItems: 'center' }}
                                                        disabled={creatingGroup}
                                                    >
                                                        {creatingGroup ? (
                                                            <ActivityIndicator size="small" color="#fff" />
                                                        ) : (
                                                            <Text style={{ color: '#fff', fontWeight: '800' }}>Create</Text>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            </View>
                                        </View>
                                    )}
                                </View>
                            )}

                            {showReassign && (
                                <View style={{ backgroundColor: isDark ? 'rgba(124, 58, 237, 0.05)' : '#F5F3FF', padding: 20, marginTop: 10 }}>
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#7C3AED', marginBottom: 12 }}>ASSIGN TO RM</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                                        {users.map((u) => {
                                            const isAssigned = selectedCompany?.owner === u._id || (typeof selectedCompany?.owner === 'object' && selectedCompany?.owner?._id === u._id);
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
                                                        const res = await safeApiCall(() => updateCompany(selectedCompany!._id, { owner: u._id }));
                                                        if (!res.error) {
                                                            setCompanies(prev => prev.map(c => 
                                                                c._id === selectedCompany!._id ? { ...c, owner: u._id } : c
                                                            ));
                                                            closeHub();
                                                            Vibration.vibrate(20);
                                                            Alert.alert("Success", "Company assigned successfully.");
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
                        </View>
                        </Animated.View >
                        );
                    })()}
                </Pressable >
            </Modal >

            {/* Global Group Manager Modal */}
            <Modal visible={showGlobalGroups} transparent animationType="slide">
                <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
                    <View style={[styles.sheetContainer, { backgroundColor: theme.card, height: '70%' }]}>
                        <View style={styles.sheetHandle} />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <Text style={[styles.sheetTitle, { color: theme.text }]}>MANAGE GROUPS</Text>
                                <TouchableOpacity onPress={fetchGroups} style={{ padding: 4 }}>
                                    {loadingGroups ? <ActivityIndicator size="small" color={theme.primary} /> : <Ionicons name="refresh-circle" size={24} color={theme.primary} />}
                                </TouchableOpacity>
                            </View>
                            <TouchableOpacity onPress={() => setShowGlobalGroups(false)}>
                                <Ionicons name="close-circle" size={28} color={theme.textLight} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 40 }}>
                            <TouchableOpacity 
                                style={{ marginTop: 10, padding: 16, borderRadius: 16, backgroundColor: theme.primary + '10', borderStyle: 'dashed', borderWidth: 1, borderColor: theme.primary, alignItems: 'center' }}
                                onPress={() => setIsCreatingGroup(true)}
                            >
                                <Text style={{ color: theme.primary, fontWeight: '800' }}>+ CREATE NEW GROUP</Text>
                            </TouchableOpacity>

                            {isCreatingGroup && (
                                <View style={{ marginTop: 15, padding: 16, backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#f8fafc', borderRadius: 16, borderWidth: 1, borderColor: theme.border }}>
                                    <TextInput 
                                        style={{ backgroundColor: theme.card, padding: 12, borderRadius: 12, color: theme.text, fontSize: 15, fontWeight: '600', borderWidth: 1, borderColor: theme.border }}
                                        placeholder="Group Name..."
                                        placeholderTextColor={theme.textLight}
                                        value={newGroupName}
                                        onChangeText={setNewGroupName}
                                    />
                                    <View style={{ flexDirection: 'row', gap: 8, marginVertical: 15, justifyContent: 'center' }}>
                                        {['#6366F1', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6'].map(c => (
                                            <TouchableOpacity 
                                                key={c} 
                                                style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: newGroupColor === c ? 3 : 0, borderColor: theme.text }}
                                                onPress={() => setNewGroupColor(c)}
                                            />
                                        ))}
                                    </View>
                                    <View style={{ flexDirection: 'row', gap: 10 }}>
                                        <TouchableOpacity style={{ flex: 1, padding: 12, alignItems: 'center' }} onPress={() => setIsCreatingGroup(false)}>
                                            <Text style={{ color: theme.textLight, fontWeight: '700' }}>Cancel</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity 
                                            style={{ flex: 1, backgroundColor: theme.primary, padding: 12, borderRadius: 12, alignItems: 'center' }}
                                            onPress={handleCreateGroup}
                                        >
                                            {creatingGroup ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>Create</Text>}
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            )}

                            <View style={{ marginTop: 20 }}>
                                <Text style={{ fontSize: 11, fontWeight: '900', color: theme.textLight, marginBottom: 15, letterSpacing: 1 }}>EXISTING GROUPS</Text>
                                {groups.map(g => (
                                    <View key={g._id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc', borderRadius: 16, marginBottom: 8, borderWidth: 1, borderColor: theme.border }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: g.color }} />
                                            <View>
                                                <Text style={{ color: theme.text, fontWeight: '800', fontSize: 14 }}>{g.name}</Text>
                                                <Text style={{ color: theme.textLight, fontSize: 9, fontWeight: '700', textTransform: 'uppercase' }}>{g.category}</Text>
                                            </View>
                                        </View>
                                        {!g.isSystem && (
                                            <TouchableOpacity onPress={() => handleDeleteGroup(g._id)} style={{ padding: 8 }}>
                                                <Ionicons name="trash-outline" size={18} color="#EF4444" />
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                ))}
                            </View>
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <CompanyFilterModal
                visible={showFilterModal}
                filters={filters}
                users={users}
                teams={teams}
                onApply={(next) => {
                    setFilters(next);
                    setShowFilterModal(false);
                }}
                onReset={() => {
                    setFilters(EMPTY_COMPANY_FILTERS);
                    setShowFilterModal(false);
                }}
                onClose={() => setShowFilterModal(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },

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
    header: {
        flexDirection: "row", justifyContent: "space-between", alignItems: "center",
        marginBottom: 12
    },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 22, fontWeight: "800", color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    subtitle: { fontSize: 12, color: '#94A3B8', fontWeight: "600", marginTop: 2 },
    headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    heroIconBtn: {
        width: 36, height: 36, borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center', justifyContent: 'center',
    },
    searchBar: {
        flexDirection: "row", alignItems: "center",
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.15)',
        paddingHorizontal: 12, height: 42, borderRadius: 12
    },
    searchInput: { flex: 1, marginLeft: 9, fontSize: 14, color: '#FFFFFF', fontWeight: "500" },

    tabsSurface: { borderBottomWidth: 1 },
    tabsScroll: { paddingHorizontal: 16, gap: 24 },
    tabItem: { paddingVertical: 12, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    tabLabel: { fontSize: 13.5, fontWeight: '600' },
    tabLabelActive: { fontWeight: '700' },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110 },
    card: {
        marginBottom: 6, padding: 14, borderRadius: 16,
        borderWidth: 1
    },
    cardHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: 'space-between' },
    companyBadgeIcon: {
        width: 40, height: 40, borderRadius: 12,
        justifyContent: 'center', alignItems: 'center', marginRight: 11, position: 'relative'
    },
    companyBadgeDot: {
        position: 'absolute', bottom: -2, right: -2, width: 10, height: 10,
        borderRadius: 5, borderWidth: 2, borderColor: '#FFFFFF'
    },
    companyName: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },
    metaFooterBox: {
        marginTop: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
    },
    typeBadge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8 },
    typeText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
    statsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
    stat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    statText: { fontSize: 12, fontWeight: '600' },
    locationRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    locationText: { fontSize: 12.5, fontWeight: '600', flex: 1 },
    empty: { alignItems: "center", marginTop: 90, paddingHorizontal: 40 },
    emptyText: { textAlign: 'center', marginTop: 14, fontSize: 15, fontWeight: '700' },

    rightActions: { flexDirection: 'row', width: 140 },
    leftActions: { flexDirection: 'row', width: 140 },
    swipeAction: { flex: 1, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
    swipeLabel: { color: '#fff', fontSize: 10, fontWeight: '700', marginTop: 4 },

    // Action Hub Styles
    menuTrigger: { padding: 6, marginRight: -4 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.4)", justifyContent: "flex-end" },
    sheetContainer: { backgroundColor: "#fff", borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 20, paddingBottom: 40, minHeight: 400 },
    sheetHandle: { width: 40, height: 4, backgroundColor: "#E2E8F0", borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 20 },
    sheetHeader: { marginBottom: 24, alignItems: 'center' },
    sheetTitle: { fontSize: 20, fontWeight: "900", color: "#0F172A" },
    sheetSub: { fontSize: 12, color: "#64748B", fontWeight: "700", textTransform: 'uppercase', marginTop: 4 },
    actionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: 'center', gap: 12 },
    actionItem: { width: "22%", alignItems: "center", marginBottom: 16 },
    actionIcon: { width: 56, height: 56, borderRadius: 20, justifyContent: "center", alignItems: "center", marginBottom: 8, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
    actionLabel: { fontSize: 10, fontWeight: "800", color: "#475569", textAlign: "center" },
    sortBtn: { padding: 4, marginLeft: 8 },
    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
    filterBadge: { position: 'absolute', top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
    filterBadgeText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },
});
