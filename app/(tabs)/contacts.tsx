import { useEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import {
    View,
    Text,
    StyleSheet,
    SectionList,
    FlatList,
    TextInput,
    RefreshControl,
    ActivityIndicator,
    Linking,
    TouchableOpacity,
    Alert,
    Animated,
    Dimensions,
    Vibration,
    ScrollView,
    Modal,
    Pressable,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { seedDetailEntity } from "@/utils/detailCache";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable } from "react-native-gesture-handler";
import {
    getContacts,
    contactFullName,
    contactPhone,
    contactEmail,
    updateContact,
    type Contact,
} from "@/services/contacts.service";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { safeApiCall, extractList } from "@/services/api.helpers";
import { useCallTracking } from "@/context/CallTrackingContext";
import HeroSearchActionControls from "@/components/common/HeroSearchActionControls";
import { getOrCreateCallActivity } from "@/services/activities.service";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import ContactFilterModal from "@/components/filter/ContactFilterModal";
import { ActiveFilterChipsBar } from "@/components/filter/EnterpriseFilterPrimitives";
import ListSkeleton from "@/components/common/ListSkeleton";
import {
    ContactFilters,
    EMPTY_CONTACT_FILTERS,
    buildContactApiParams,
    countActiveContactFilters,
} from "@/utils/contactFilterUtils";
import { buildGenericFilterChips } from "@/utils/filterOptionHelpers";
import { useAuth } from "@/context/AuthContext";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";

const AVATAR_COLORS = ["#2563EB", "#8B5CF6", "#EC4899", "#F59E0B", "#10B981", "#0891B2"];

const STAGE_COLORS_LIGHT: Record<string, string> = {
    new: "#2563EB",
    warm: "#D97706",
    hot: "#DC2626",
    cold: "#64748B",
    active: "#10B981",
};

const STAGE_COLORS_DARK: Record<string, string> = {
    new: "#60A5FA",
    warm: "#FBBF24",
    hot: "#F87171",
    cold: "#CBD5E1",
    active: "#34D399",
};

function getInitials(c: Contact): string {
    if (c.fullName) {
        const parts = c.fullName.split(" ").filter(Boolean);
        if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    const n = (c.name || "").trim();
    const s = (c.surname || "").trim();
    if (n && s) return (n[0] + s[0]).toUpperCase();
    if (n) return n.slice(0, 2).toUpperCase();
    return "?";
}

function lvStatus(val: unknown): string {
    if (!val) return "";
    if (typeof val === "object" && val !== null) {
        return String((val as any).lookup_value || (val as any).name || "");
    }
    return String(val);
}

const ContactCard = memo(
    ({
        contact,
        idx,
        onPress,
        onMenuPress,
        onSwipeWillOpen,
    }: {
        contact: Contact;
        idx: number;
        onPress: (contact: Contact) => void;
        onMenuPress: (contact: Contact, accentColor: string) => void;
        onSwipeWillOpen?: (ref: any) => void;
    }) => {
        const { theme, isDarkMode } = useTheme();
        const isDark = Boolean(isDarkMode) || theme.background === "#121212" || theme.background === "#0F172A";
        const { trackCall } = useCallTracking();
        const { getLookupValue } = useLookup();
        const color = AVATAR_COLORS[idx % AVATAR_COLORS.length];
        const name = contactFullName(contact);
        const phone = contactPhone(contact);
        const email = contactEmail(contact);
        const rawStage = lvStatus(contact.stage || (contact as any).status) || "Contact";
        const isHot = Array.isArray(contact.tags) && contact.tags.includes("Hot");
        const stageKey = isHot ? "hot" : rawStage.toLowerCase();
        const stageColorMap = isDark ? STAGE_COLORS_DARK : STAGE_COLORS_LIGHT;
        const stageColor = stageColorMap[stageKey] ?? "#2563EB";
        const swipeableRef = useRef<any>(null);

        const handleCall = () => {
            if (!phone) return Alert.alert("No Number", "Cannot initiate call without a phone number.");
            trackCall(phone, contact._id, "Contact", name);
        };

        const handleWhatsApp = () => {
            if (!phone || phone.trim() === "") {
                return Alert.alert("No Number", "No mobile number available for this contact.");
            }
            const cleanPhone = phone.replace(/\D/g, "");
            if (cleanPhone.length < 10) {
                return Alert.alert("Invalid Number", "The mobile number appears to be invalid.");
            }
            const url = `whatsapp://send?phone=91${cleanPhone}`;
            Linking.openURL(url).catch(() => {
                Linking.openURL(`https://wa.me/91${cleanPhone}`).catch(() =>
                    Alert.alert("Error", "Could not open WhatsApp.")
                );
            });
        };

        const handleSMS = () => {
            if (!phone || phone.trim() === "") return Alert.alert("No Number", "No mobile number available.");
            Linking.openURL(`sms:${phone}`).catch(() => Alert.alert("Error", "Could not open SMS app."));
        };

        const handleEmail = () => {
            if (!email || email.trim() === "") return Alert.alert("No Email", "No email address available.");
            Linking.openURL(`mailto:${email}`).catch(() => Alert.alert("Error", "Could not open Email app."));
        };

        const renderRightActions = () => (
            <View style={styles.rightActions}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={[styles.swipeAction, { backgroundColor: "#2563EB" }]}
                    onPress={() => {
                        swipeableRef.current?.close();
                        handleCall();
                    }}
                >
                    <Ionicons name="call" size={18} color="#fff" />
                    <Text style={styles.swipeLabel}>Call</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={[styles.swipeAction, { backgroundColor: "#F59E0B" }]}
                    onPress={() => {
                        swipeableRef.current?.close();
                        handleSMS();
                    }}
                >
                    <Ionicons name="chatbubble" size={18} color="#fff" />
                    <Text style={styles.swipeLabel}>SMS</Text>
                </TouchableOpacity>
            </View>
        );

        const renderLeftActions = () => (
            <View style={styles.leftActions}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={[styles.swipeAction, { backgroundColor: "#10B981" }]}
                    onPress={() => {
                        swipeableRef.current?.close();
                        handleWhatsApp();
                    }}
                >
                    <Ionicons name="logo-whatsapp" size={18} color="#fff" />
                    <Text style={styles.swipeLabel}>WhatsApp</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={[styles.swipeAction, { backgroundColor: "#6366F1" }]}
                    onPress={() => {
                        swipeableRef.current?.close();
                        handleEmail();
                    }}
                >
                    <Ionicons name="mail" size={18} color="#fff" />
                    <Text style={styles.swipeLabel}>Email</Text>
                </TouchableOpacity>
            </View>
        );

        const designationVal = getLookupValue("ProfessionalDesignation", contact.designation);
        const finalDesignation =
            designationVal && designationVal !== "—" && !/^[a-f0-9]{24}$/i.test(designationVal)
                ? designationVal
                : null;
        const companyName = contact.company ? contact.company.trim() : null;
        const subtitleText = [finalDesignation, companyName].filter(Boolean).join(" • ");

        return (
            <Swipeable
                key={contact._id}
                ref={swipeableRef}
                renderRightActions={renderRightActions}
                renderLeftActions={renderLeftActions}
                onSwipeableWillOpen={() => onSwipeWillOpen && onSwipeWillOpen(swipeableRef.current)}
            >
                <Pressable
                    unstable_pressDelay={40}
                    onPress={() => onPress(contact)}
                    style={({ pressed }) => [
                        styles.card,
                        {
                            backgroundColor: isDark ? theme.card : "#FFFFFF",
                            borderColor: theme.border,
                        },
                        pressed && { opacity: 0.9, transform: [{ scale: 0.988 }] },
                    ]}
                >
                            {/* Identity + Compact Meta Row */}
                            <View style={styles.cardTopRow}>
                                <View style={[styles.avatar, { backgroundColor: color + (isDark ? "24" : "15") }]}>
                                    <Text style={[styles.avatarText, { color }]}>
                                        {getInitials(contact)}
                                    </Text>
                                    <View style={[styles.avatarDot, { backgroundColor: stageColor, borderColor: isDark ? (theme.card || "#181818") : "#FFFFFF" }]} />
                                </View>

                                <View style={styles.cardIdentityCol}>
                                    <View style={styles.cardTitleLine}>
                                        <Text style={[styles.cardName, { color: theme.text }]} numberOfLines={1}>
                                            {name}
                                        </Text>
                                        <View style={[styles.statusBadgePill, { backgroundColor: stageColor + "16" }]}>
                                            <View style={[styles.statusBadgeDot, { backgroundColor: stageColor }]} />
                                            <Text style={[styles.statusBadgeText, { color: stageColor }]}>
                                                {isHot ? "Hot" : rawStage}
                                            </Text>
                                        </View>
                                    </View>

                                    {!!subtitleText && (
                                        <View style={styles.metaInlineRow}>
                                            <Ionicons name="business-outline" size={12} color="#8B5CF6" />
                                            <Text style={[styles.cardSubtitle, { color: theme.textSecondary }]} numberOfLines={1}>
                                                {subtitleText}
                                            </Text>
                                        </View>
                                    )}

                                    {!!phone && (
                                        <View style={styles.metaInlineRow}>
                                            <Ionicons name="call-outline" size={12.5} color="#22C55E" />
                                            <Text style={[styles.metaValueText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                {phone}
                                            </Text>
                                        </View>
                                    )}

                                    {!!email && (
                                        <View style={styles.metaInlineRow}>
                                            <Ionicons name="mail-outline" size={12.5} color="#38BDF8" />
                                            <Text style={[styles.metaValueText, { color: theme.textSecondary }]} numberOfLines={1}>
                                                {email}
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                <TouchableOpacity
                                    style={styles.menuTrigger}
                                    onPress={(e) => {
                                        e?.stopPropagation?.();
                                        onMenuPress(contact, color);
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Actions for ${name}`}
                                >
                                    <Ionicons name="ellipsis-vertical" size={18} color={theme.textLight} />
                                </TouchableOpacity>
                            </View>
                </Pressable>
            </Swipeable>
        );
    }
);

export default function ContactsScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const router = useRouter();
    const { isAuthenticated } = useAuth();
    const userCtx = (useUsers() as any) || {};
    const users: any[] = userCtx.users || [];
    const teams: any[] = userCtx.teams || [];
    const [activeFilter, setActiveFilter] = useState("all");
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [filters, setFilters] = useState<ContactFilters>(EMPTY_CONTACT_FILTERS);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({
        label: "Newest First",
        by: "createdAt",
        order: -1,
        icon: "time-outline",
    });
    const lastFocusRefreshRef = useRef<number>(0);

    const {
        items: contacts,
        setItems: setContacts,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        filtering,
        revalidating,
        refreshing,
        loadingMore,
        total: totalContactsCount,
        loadMore,
        refresh: onRefresh,
        reload: reloadContacts,
    } = usePaginatedSearch<Contact, { activeFilter: string; sortBy: string; sortOrder: number; filters: ContactFilters }>({
        initialFilters: { activeFilter: "all", sortBy: "createdAt", sortOrder: -1, filters: EMPTY_CONTACT_FILTERS },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@contacts_list_default_v1",
        enabled: isAuthenticated,
        isDefaultFilterFn: (f) =>
            f.activeFilter === "all" &&
            f.sortBy === "createdAt" &&
            f.sortOrder === -1 &&
            countActiveContactFilters(f.filters) === 0,
        fetcher: (params, opts) => getContacts(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const apiFilters = buildContactApiParams(f.filters);
            const params: Record<string, any> = {
                ...apiFilters,
                page: String(pg),
                limit: String(lim),
                view: "compact",
                includeFacets: "false",
                includeStats: "false",
                sortBy: f.sortBy,
                sortOrder: String(f.sortOrder),
            };
            if (q) params.search = q;
            if (f.activeFilter === "business") params.contactType = "business";
            else if (f.activeFilter === "individual") params.contactType = "individual";
            return params;
        },
        onResponse: (_res, meta) => {
            if (meta.page === 1 && !meta.isSearch) {
                lastFocusRefreshRef.current = Date.now();
            }
        },
    });

    const didMountContactsFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountContactsFiltersRef.current) {
            didMountContactsFiltersRef.current = true;
            return;
        }
        setHookFilters({
            activeFilter,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
            filters,
        });
    }, [activeFilter, sortConfig, filters, setHookFilters]);

    const activeRowRef = useRef<any>(null);
    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
    const [selectedContactColor, setSelectedContactColor] = useState<string>(AVATAR_COLORS[0]);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const slideAnim = useRef(new Animated.Value(Dimensions.get("window").height)).current;
    const sectionListRef = useRef<SectionList>(null);

    const openHub = (contact: Contact, accentColor: string = AVATAR_COLORS[0]) => {
        setSelectedContact(contact);
        setSelectedContactColor(accentColor);
        setHubVisible(true);
        Animated.spring(slideAnim, {
            toValue: 0,
            useNativeDriver: true,
            tension: 50,
            friction: 8,
        }).start();
    };

    const closeHub = () => {
        Animated.timing(slideAnim, {
            toValue: Dimensions.get("window").height,
            duration: 200,
            useNativeDriver: true,
        }).start(() => {
            setHubVisible(false);
            setSelectedContact(null);
            setShowReassign(false);
        });
    };

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (isAuthenticated && lastFocusRefreshRef.current > 0 && now - lastFocusRefreshRef.current > 120000) {
                reloadContacts(1);
            }
        }, [isAuthenticated, reloadContacts])
    );

    // Server-driven contacts list: group into A-Z sections ONLY when sorted alphabetically ("name"),
    // otherwise preserve authoritative chronological server ordering without scrambling into A-Z buckets.
    const isAlphaSort = sortConfig.by === "name";
    const uniqueContacts = useMemo(() => {
        const seen = new Set<string>();
        const deduped: Contact[] = [];
        contacts.forEach((c) => {
            const cid = c?._id || (c as any)?.id;
            if (!cid || seen.has(cid)) return;
            seen.add(cid);
            deduped.push(c);
        });
        return deduped;
    }, [contacts]);

    const sections = useMemo(() => {
        if (!isAlphaSort) return [];
        const groups: Record<string, Contact[]> = {};
        uniqueContacts.forEach((c) => {
            const firstLetter = contactFullName(c)[0]?.toUpperCase() || "#";
            const key = /[A-Z]/.test(firstLetter) ? firstLetter : "#";
            if (!groups[key]) groups[key] = [];
            groups[key].push(c);
        });

        return Object.keys(groups)
            .sort((a, b) => (a === "#" ? 1 : b === "#" ? -1 : a.localeCompare(b)))
            .map((key) => ({
                title: key,
                data: groups[key].sort((a, b) => contactFullName(a).localeCompare(contactFullName(b))),
            }));
    }, [isAlphaSort, uniqueContacts]);

    const filteredCount = uniqueContacts.length;

    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#".split("");

    const scrollToIndex = (letter: string) => {
        const index = sections.findIndex((s) => s.title === letter);
        if (index !== -1) {
            try {
                sectionListRef.current?.scrollToLocation({
                    sectionIndex: index,
                    itemIndex: 0,
                    viewOffset: 0,
                    animated: true,
                });
                Vibration.vibrate(10);
            } catch (err) {
                console.warn("[Contacts] Scroll error:", err);
                sectionListRef.current?.scrollToLocation({
                    sectionIndex: index,
                    itemIndex: 0,
                    animated: false,
                });
            }
        }
    };

    const renderAlphabetIndex = () => (
        <View style={styles.alphabetIndex}>
            {alphabet.map((letter) => (
                <TouchableOpacity
                    key={letter}
                    onPress={() => scrollToIndex(letter)}
                    style={styles.alphabetLetter}
                    hitSlop={{ top: 1, bottom: 1, left: 6, right: 6 }}
                >
                    <Text style={[styles.alphabetText, { color: isDark ? "#60A5FA" : "#007AFF" }]}>{letter}</Text>
                </TouchableOpacity>
            ))}
        </View>
    );

    const activeFilterCount = useMemo(() => countActiveContactFilters(filters), [filters]);

    const contactFilterChips = useMemo(
        () =>
            buildGenericFilterChips<ContactFilters>(
                filters,
                EMPTY_CONTACT_FILTERS,
                {
                    contactType: 'Type',
                    role: 'Role',
                    status: 'Status',
                    source: 'Source',
                    subSource: 'Sub-Source',
                    campaign: 'Campaign',
                    professionCategory: 'Profession',
                    professionSubCategory: 'Sub-Profession',
                    designation: 'Designation',
                    company: 'Company',
                    country: 'Country',
                    state: 'State',
                    city: 'City',
                    location: 'Locality',
                    tehsil: 'Tehsil',
                    postOffice: 'Post Office',
                    pincode: 'Pincode',
                    groups: 'Groups',
                    teams: 'Teams',
                    assignedTo: 'Assigned',
                    visibleTo: 'Visibility',
                    tags: 'Tags',
                    reachability: 'Reachability',
                    consentOptOut: 'Consent',
                    crmLinkage: 'Linkage',
                    activityFilter: 'Activity',
                    datePreset: 'Date',
                    createdFrom: 'From',
                    createdTo: 'To',
                },
                (key) => setFilters((prev) => ({ ...prev, [key]: EMPTY_CONTACT_FILTERS[key] }))
            ),
        [filters]
    );

    const handleContactPress = useCallback((item: Contact) => {
        if (activeRowRef.current) {
            activeRowRef.current.close();
            activeRowRef.current = null;
            return;
        }
        seedDetailEntity("contact", item._id, item);
        router.push(`/contact-detail?id=${item._id}`);
    }, [router]);

    const handleContactMenuPress = useCallback((item: Contact, accentColor: string) => {
        openHub(item, accentColor);
    }, []);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            {/* Deep Navy Hero Header matching Contact Details Page */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={["top", "left", "right"]}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    {/* Top Identity + Action Icons Row */}
                    <View style={styles.headerTop}>
                        <View style={styles.headerTitleCol}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.headerTitle}>Contacts</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{filteredCount}</Text>
                                </View>
                            </View>
                            <Text style={styles.headerCount}>{totalContactsCount || contacts.length} CRM Relationships</Text>
                        </View>

                        <View style={styles.headerRightBtns}>
                            <TouchableOpacity
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                onPress={() => router.push("/add-contact")}
                                accessibilityRole="button"
                                accessibilityLabel="Add contact"
                            >
                                <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* Navy Glass Search Bar */}
                    <View style={styles.heroSearchBox}>
                        <Ionicons name="search" size={17} color="#94A3B8" />
                        <TextInput
                            style={styles.heroSearchInput}
                            placeholder="Search name, phone, company..."
                            placeholderTextColor="#94A3B8"
                            value={search}
                            onChangeText={setSearch}
                        />
                        {(searching || filtering || revalidating || (loading && contacts.length > 0)) && (
                            <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 4 }} />
                        )}
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <Ionicons name="close-circle" size={17} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                        <HeroSearchActionControls
                            onPressSort={() => setSortVisible(true)}
                            onPressFilter={() => setShowFilterModal(true)}
                            sortActive={sortConfig.label !== 'Newest First'}
                            filterCount={activeFilterCount}
                            accentColor={accents.primary}
                            badgeTextColor={accents.heroBg}
                            sortAccessibilityLabel="Sort contacts"
                            filterAccessibilityLabel="Filter contacts"
                        />
                    </View>
                </SafeAreaView>

                {/* Clean Underline Segment Tabs Bar matching DetailHeroHeader */}
                <View
                    style={[
                        styles.tabsSurface,
                        {
                            backgroundColor: isDark ? theme.card : "#FFFFFF",
                            borderBottomColor: theme.border,
                        },
                    ]}
                >
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.tabsScroll}
                    >
                        {["All", "Individual", "Business"].map((tabLabel) => {
                            const isActive = activeFilter === tabLabel.toLowerCase();
                            const activeColor = accents.primary;
                            const inactiveColor = isDark ? theme.textSecondary : "#475569";
                            return (
                                <TouchableOpacity
                                    key={tabLabel}
                                    style={[
                                        styles.tabItem,
                                        isActive && { borderBottomColor: activeColor },
                                    ]}
                                    onPress={() => {
                                        Vibration.vibrate(10);
                                        setActiveFilter(tabLabel.toLowerCase());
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
                                        {tabLabel}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            </View>

            {/* Body List */}
            <View style={{ flex: 1 }}>
                <ActiveFilterChipsBar chips={contactFilterChips} onClearAll={() => setFilters(EMPTY_CONTACT_FILTERS)} />
                {(loading || filtering) && contacts.length === 0 ? (
                    <ListSkeleton count={6} variant="contact" />
                ) : isAlphaSort ? (
                    <SectionList
                        ref={sectionListRef}
                        sections={sections}
                        contentContainerStyle={{
                            paddingTop: 12,
                            paddingBottom: 140,
                            paddingLeft: 10,
                            paddingRight: 18,
                        }}
                        stickySectionHeadersEnabled={true}
                        keyExtractor={(item) => item._id}
                        onScrollBeginDrag={() => {
                            if (activeRowRef.current) {
                                activeRowRef.current.close();
                                activeRowRef.current = null;
                            }
                        }}
                        renderItem={({ item, index }) => (
                            <ContactCard
                                contact={item}
                                idx={index}
                                onPress={handleContactPress}
                                onMenuPress={handleContactMenuPress}
                                onSwipeWillOpen={onSwipeableWillOpen}
                            />
                        )}
                        renderSectionHeader={({ section }) => (
                            <View
                                style={[
                                    styles.sectionHeader,
                                    { backgroundColor: isDark ? theme.background : "#F8FAFC" },
                                ]}
                            >
                                <View style={[styles.sectionHeaderBadge, { backgroundColor: accents.primary + "15" }]}>
                                    <Text style={[styles.sectionTitle, { color: accents.primary }]}>{section.title}</Text>
                                </View>
                                <Text style={[styles.sectionCount, { color: theme.textLight }]}>
                                    {section.data.length}
                                </Text>
                            </View>
                        )}
                        initialNumToRender={12}
                        maxToRenderPerBatch={12}
                        windowSize={7}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.8}
                        refreshControl={
                            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />
                        }
                        onScrollToIndexFailed={(info) => {
                            console.warn("[Contacts] Scroll to index failed, retrying...", info);
                            sectionListRef.current?.scrollToLocation({
                                sectionIndex: info.index,
                                itemIndex: 0,
                                animated: false,
                            });
                        }}
                        ListFooterComponent={
                            loadingMore ? (
                                <ActivityIndicator color={accents.primary} style={{ marginVertical: 20 }} />
                            ) : null
                        }
                        ListEmptyComponent={
                            <View
                                style={[
                                    styles.empty,
                                    {
                                        backgroundColor: isDark ? theme.card : "#FFFFFF",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <Ionicons name="people-outline" size={44} color={theme.textLight} />
                                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                                    {search ? "No results found." : "Quiet here. No contacts found."}
                                </Text>
                            </View>
                        }
                    />
                ) : (
                    <FlatList
                        data={uniqueContacts}
                        contentContainerStyle={{
                            paddingTop: 12,
                            paddingBottom: 140,
                            paddingHorizontal: 10,
                        }}
                        keyExtractor={(item) => item._id}
                        onScrollBeginDrag={() => {
                            if (activeRowRef.current) {
                                activeRowRef.current.close();
                                activeRowRef.current = null;
                            }
                        }}
                        renderItem={({ item, index }) => (
                            <ContactCard
                                contact={item}
                                idx={index}
                                onPress={handleContactPress}
                                onMenuPress={handleContactMenuPress}
                                onSwipeWillOpen={onSwipeableWillOpen}
                            />
                        )}
                        initialNumToRender={12}
                        maxToRenderPerBatch={12}
                        windowSize={7}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.8}
                        refreshControl={
                            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />
                        }
                        ListFooterComponent={
                            loadingMore ? (
                                <ActivityIndicator color={accents.primary} style={{ marginVertical: 20 }} />
                            ) : null
                        }
                        ListEmptyComponent={
                            <View
                                style={[
                                    styles.empty,
                                    {
                                        backgroundColor: isDark ? theme.card : "#FFFFFF",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <Ionicons name="people-outline" size={44} color={theme.textLight} />
                                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                                    {search ? "No results found." : "Quiet here. No contacts found."}
                                </Text>
                            </View>
                        }
                    />
                )}
                {isAlphaSort ? renderAlphabetIndex() : null}
            </View>

            {/* Floating "+" Action Button matching Contact Details */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: accents.primary, shadowColor: accents.primary }]}
                onPress={() => router.push("/add-contact")}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Create contact"
            >
                <Ionicons name="add" size={28} color="#fff" />
            </TouchableOpacity>

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable
                    style={[styles.modalOverlay, { backgroundColor: "rgba(11, 30, 61, 0.55)" }]}
                    onPress={closeHub}
                >
                    <Animated.View
                        style={[
                            styles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || "#181818") : "#FFFFFF",
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                                transform: [{ translateY: slideAnim }],
                            },
                        ]}
                    >
                        <View
                            style={[
                                styles.navySheetHeader,
                                {
                                    backgroundColor: selectedContactColor + (isDark ? "24" : "15"),
                                    borderBottomWidth: 1,
                                    borderBottomColor: selectedContactColor + "30",
                                },
                            ]}
                        >
                            <View
                                style={[
                                    styles.sheetHeaderAvatar,
                                    { backgroundColor: selectedContactColor + (isDark ? "30" : "22") },
                                ]}
                            >
                                <Text style={{ fontSize: 14, fontWeight: "800", color: selectedContactColor }}>
                                    {selectedContact ? getInitials(selectedContact) : "C"}
                                </Text>
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.navySheetTitle, { color: isDark ? "#FFFFFF" : "#0F172A" }]} numberOfLines={1}>
                                    {selectedContact ? contactFullName(selectedContact) : "Contact Actions"}
                                </Text>
                                <Text style={[styles.navySheetSub, { color: isDark ? "#CBD5E1" : theme.textSecondary }]} numberOfLines={1}>
                                    {selectedContact?.company || "Professional Contact"}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={closeHub}
                                style={[styles.heroIconBtn, { backgroundColor: selectedContactColor + "20" }]}
                                accessibilityRole="button"
                                accessibilityLabel="Close contact actions"
                            >
                                <Ionicons name="close" size={20} color={selectedContactColor} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.sheetBodyPad}>
                            <View style={styles.actionGrid}>
                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={() => {
                                        router.push(`/add-contact?id=${selectedContact?._id}`);
                                        closeHub();
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#2563EB18" }]}>
                                        <Ionicons name="create" size={21} color="#2563EB" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Edit</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={() => {
                                        router.push(`/add-document?id=${selectedContact?._id}&type=Contact`);
                                        closeHub();
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#0EA5E918" }]}>
                                        <Ionicons name="document-attach" size={21} color="#0EA5E9" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Document</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={() => {
                                        router.push(`/sequences?id=${selectedContact?._id}&module=contacts`);
                                        closeHub();
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#8B5CF618" }]}>
                                        <Ionicons name="repeat" size={21} color="#8B5CF6" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Sequence</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: showReassign
                                                ? (isDark ? "rgba(124, 58, 237, 0.16)" : "#F5F3FF")
                                                : (isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC"),
                                            borderColor: showReassign
                                                ? "#7C3AED"
                                                : (isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0"),
                                        },
                                    ]}
                                    onPress={() => setShowReassign(!showReassign)}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#7C3AED18" }]}>
                                        <Ionicons name="person-add" size={21} color="#7C3AED" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: showReassign ? "#7C3AED" : theme.text }]}>Assign</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={() => {
                                        router.push(`/add-lead?refContact=${selectedContact?._id}`);
                                        closeHub();
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#EC489918" }]}>
                                        <Ionicons name="person-add" size={21} color="#EC4899" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Lead</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={() => {
                                        router.push(`/add-activity?id=${selectedContact?._id}&type=Contact`);
                                        closeHub();
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#3B82F618" }]}>
                                        <Ionicons name="add-circle" size={21} color="#3B82F6" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Activity</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[
                                        styles.actionItem,
                                        {
                                            backgroundColor: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
                                            borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "#E2E8F0",
                                        },
                                    ]}
                                    onPress={async () => {
                                        if (!selectedContact) return;
                                        try {
                                            const act = await getOrCreateCallActivity(
                                                selectedContact._id,
                                                "Contact",
                                                contactFullName(selectedContact)
                                            );
                                            if (act?._id) {
                                                router.push(`/outcome?id=${act._id}`);
                                                closeHub();
                                            }
                                        } catch {
                                            Alert.alert("Error", "Failed to prepare call outcome");
                                        }
                                    }}
                                >
                                    <View style={[styles.actionIcon, { backgroundColor: "#10B98118" }]}>
                                        <Ionicons name="checkmark-done-circle" size={21} color="#10B981" />
                                    </View>
                                    <Text style={[styles.actionLabel, { color: theme.text }]}>Outcome</Text>
                                </TouchableOpacity>
                            </View>

                            {showReassign && users && users.length > 0 && (
                                <View
                                    style={{
                                        backgroundColor: isDark ? "rgba(124, 58, 237, 0.10)" : "#F5F3FF",
                                        borderColor: isDark ? "rgba(167, 139, 250, 0.25)" : "#E9D5FF",
                                        borderWidth: 1,
                                        padding: 14,
                                        marginTop: 8,
                                        borderRadius: 16,
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: 11,
                                            fontWeight: "800",
                                            color: isDark ? "#C4B5FD" : "#7C3AED",
                                            marginBottom: 10,
                                            letterSpacing: 0.5,
                                        }}
                                    >
                                        ASSIGN TO RELATIONSHIP MANAGER
                                    </Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                                        {users.map((u) => {
                                            const isAssigned =
                                                selectedContact?.owner === u._id ||
                                                (typeof selectedContact?.owner === "object" &&
                                                    (selectedContact?.owner as any)?._id === u._id);
                                            return (
                                                <TouchableOpacity
                                                    key={u._id}
                                                    style={{
                                                        borderColor: isAssigned ? "#7C3AED" : theme.border,
                                                        backgroundColor: isAssigned ? "#7C3AED18" : (isDark ? theme.card : "#FFFFFF"),
                                                        flexDirection: "row",
                                                        alignItems: "center",
                                                        gap: 8,
                                                        paddingHorizontal: 12,
                                                        paddingVertical: 8,
                                                        borderRadius: 12,
                                                        borderWidth: 1,
                                                    }}
                                                    onPress={async () => {
                                                        const res = await safeApiCall(() =>
                                                            updateContact(selectedContact!._id, {
                                                                assignedTo: u._id,
                                                                owner: u._id,
                                                            })
                                                        );
                                                        if (!res.error) {
                                                            setContacts((prev) =>
                                                                prev.map((c) =>
                                                                    c._id === selectedContact!._id
                                                                        ? { ...c, owner: u._id }
                                                                        : c
                                                                )
                                                            );
                                                            closeHub();
                                                            Vibration.vibrate(20);
                                                            Alert.alert("Success", "Contact assigned successfully.");
                                                        }
                                                    }}
                                                >
                                                    <View
                                                        style={{
                                                            width: 24,
                                                            height: 24,
                                                            borderRadius: 12,
                                                            backgroundColor: "#2563EB18",
                                                            justifyContent: "center",
                                                            alignItems: "center",
                                                        }}
                                                    >
                                                        <Text style={{ fontSize: 10, fontWeight: "800", color: "#2563EB" }}>
                                                            {(u.fullName || u.name || "?")[0].toUpperCase()}
                                                        </Text>
                                                    </View>
                                                    <Text
                                                        style={{
                                                            color: isAssigned ? "#7C3AED" : theme.text,
                                                            fontWeight: "600",
                                                        }}
                                                    >
                                                        {u.fullName || u.name}
                                                    </Text>
                                                    {isAssigned && <Ionicons name="checkmark-circle" size={16} color="#7C3AED" />}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}
                        </View>
                    </Animated.View>
                </Pressable>
            </Modal>

            <ContactFilterModal
                visible={showFilterModal}
                filters={filters}
                users={users}
                teams={teams}
                onApply={(next) => {
                    setFilters(next);
                    setShowFilterModal(false);
                }}
                onReset={() => {
                    setFilters(EMPTY_CONTACT_FILTERS);
                    setShowFilterModal(false);
                }}
                onClose={() => setShowFilterModal(false)}
            />

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={[styles.modalOverlay, { backgroundColor: "rgba(11, 30, 61, 0.55)" }]} onPress={() => setSortVisible(false)}>
                    <View
                        style={[
                            styles.sheetContainer,
                            {
                                backgroundColor: isDark ? (theme.card || "#181818") : "#FFFFFF",
                                borderColor: theme.border,
                                borderTopWidth: isDark ? 1 : 0,
                                minHeight: 300,
                            },
                        ]}
                    >
                        <View
                            style={[
                                styles.navySheetHeader,
                                {
                                    backgroundColor: AVATAR_COLORS[0] + (isDark ? "24" : "15"),
                                    borderBottomWidth: 1,
                                    borderBottomColor: AVATAR_COLORS[0] + "30",
                                },
                            ]}
                        >
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.navySheetTitle, { color: isDark ? "#FFFFFF" : "#0F172A" }]}>Sort Contacts</Text>
                                <Text style={[styles.navySheetSub, { color: isDark ? "#CBD5E1" : theme.textSecondary }]}>Order relationships by date or name</Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setSortVisible(false)}
                                style={[styles.heroIconBtn, { backgroundColor: AVATAR_COLORS[0] + "20" }]}
                                accessibilityRole="button"
                                accessibilityLabel="Close sort modal"
                            >
                                <Ionicons name="close" size={20} color={AVATAR_COLORS[0]} />
                            </TouchableOpacity>
                        </View>
                        <View style={[styles.sheetBodyPad, { gap: 10 }]}>
                            {[
                                { label: "Newest First", by: "createdAt", order: -1, icon: "time-outline" },
                                { label: "Oldest First", by: "createdAt", order: 1, icon: "hourglass-outline" },
                                { label: "Name (A-Z)", by: "name", order: 1, icon: "text-outline" },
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
                                                backgroundColor: selected
                                                    ? accents.primaryTint
                                                    : (isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC"),
                                                borderColor: selected ? activeColor : theme.border,
                                            },
                                        ]}
                                    >
                                        <Ionicons
                                            name={opt.icon as any}
                                            size={20}
                                            color={selected ? activeColor : theme.textLight}
                                        />
                                        <Text
                                            style={{
                                                flex: 1,
                                                color: selected ? activeColor : theme.text,
                                                fontWeight: selected ? "800" : "600",
                                            }}
                                        >
                                            {opt.label}
                                        </Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color={activeColor} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },

    /* Navy Hero Header matching Contact Details */
    heroWrapper: {
        backgroundColor: "#0B1E3D",
    },
    navyHero: {
        backgroundColor: "#0B1E3D",
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: "relative",
        overflow: "hidden",
    },
    heroGlow: {
        position: "absolute",
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: "rgba(59, 130, 246, 0.10)",
    },
    headerTop: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 12,
    },
    headerTitleCol: {
        flex: 1,
    },
    headerTitleLine: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: "800",
        color: "#FFFFFF",
        letterSpacing: -0.3,
    },
    whiteCountBadge: {
        backgroundColor: "#FFFFFF",
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 7,
    },
    whiteCountBadgeText: {
        fontSize: 12,
        fontWeight: "800",
        color: "#0B1E3D",
    },
    headerCount: {
        fontSize: 12,
        color: "#94A3B8",
        fontWeight: "600",
        marginTop: 2,
    },
    headerRightBtns: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: "rgba(255, 255, 255, 0.10)",
        alignItems: "center",
        justifyContent: "center",
    },
    heroSearchBox: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "rgba(255, 255, 255, 0.09)",
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.15)",
        borderRadius: 12,
        paddingLeft: 12,
        paddingRight: 7,
        height: 42,
    },
    heroSearchInput: {
        flex: 1,
        minWidth: 0,
        marginLeft: 9,
        fontSize: 14,
        color: "#FFFFFF",
        fontWeight: "500",
    },

    /* Underline Tabs Bar */
    tabsSurface: {
        borderBottomWidth: 1,
    },
    tabsScroll: {
        paddingHorizontal: 16,
        gap: 24,
    },
    tabItem: {
        paddingVertical: 12,
        borderBottomWidth: 2.5,
        borderBottomColor: "transparent",
    },
    tabLabel: {
        fontSize: 13.5,
        fontWeight: "600",
    },
    tabLabelActive: {
        fontWeight: "700",
    },

    sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 6,
        marginBottom: 4,
    },
    sectionHeaderBadge: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: 7,
    },
    sectionTitle: { fontSize: 13, fontWeight: "800", color: "#2563EB" },
    sectionCount: { fontSize: 11.5, fontWeight: "700" },

    /* Contact Cards matching Contact Detail look */
    card: {
        borderRadius: 16,
        borderWidth: 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 6,
    },
    cardTopRow: {
        flexDirection: "row",
        alignItems: "flex-start",
    },
    avatar: {
        width: 44,
        height: 44,
        borderRadius: 14,
        justifyContent: "center",
        alignItems: "center",
        marginRight: 12,
        position: "relative",
    },
    avatarText: { fontSize: 14, fontWeight: "800" },
    avatarDot: {
        position: "absolute",
        bottom: -2,
        right: -2,
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
        borderColor: "#FFFFFF",
    },
    cardIdentityCol: {
        flex: 1,
        gap: 2,
    },
    cardTitleLine: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    cardName: { fontSize: 15.5, fontWeight: "800", flexShrink: 1 },
    statusBadgePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 8,
    },
    statusBadgeDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    statusBadgeText: {
        fontSize: 10.5,
        fontWeight: "700",
    },
    cardSubtitle: { fontSize: 12, fontWeight: "500", flexShrink: 1 },
    menuTrigger: { padding: 4, marginLeft: 2 },

    metaInlineRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        marginTop: 1,
    },
    metaValueText: {
        fontSize: 12.5,
        fontWeight: "500",
        flex: 1,
    },

    rightActions: { flexDirection: "row", paddingLeft: 8, marginBottom: 10 },
    leftActions: { flexDirection: "row", paddingRight: 8, marginBottom: 10 },
    swipeAction: { width: 68, height: "100%", borderRadius: 14, justifyContent: "center", alignItems: "center", marginHorizontal: 2 },
    swipeLabel: { color: "#fff", fontSize: 10, fontWeight: "800", marginTop: 4 },

    empty: {
        alignItems: "center",
        marginTop: 40,
        padding: 32,
        borderRadius: 16,
        borderWidth: 1,
        gap: 10,
    },
    emptyText: { fontSize: 14, fontWeight: "600", textAlign: "center" },

    fab: {
        position: "absolute",
        bottom: 92,
        right: 92,
        width: 54,
        height: 54,
        borderRadius: 27,
        justifyContent: "center",
        alignItems: "center",
        elevation: 8,
        shadowOpacity: 0.35,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 5 },
    },

    /* Modals */
    modalOverlay: { flex: 1, backgroundColor: "rgba(11, 30, 61, 0.55)", justifyContent: "flex-end" },
    sheetContainer: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingBottom: 32,
        minHeight: 360,
        overflow: "hidden",
    },
    navySheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingHorizontal: 20,
        paddingVertical: 16,
        gap: 12,
    },
    sheetHeaderAvatar: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    navySheetTitle: { fontSize: 18, fontWeight: "800" },
    navySheetSub: { fontSize: 12, fontWeight: "600", marginTop: 2 },
    sheetBodyPad: { padding: 18 },
    actionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 },
    actionItem: {
        width: "22.5%",
        alignItems: "center",
        paddingVertical: 12,
        paddingHorizontal: 4,
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 4,
    },
    actionIcon: {
        width: 44,
        height: 44,
        borderRadius: 13,
        justifyContent: "center",
        alignItems: "center",
        marginBottom: 6,
    },
    actionLabel: { fontSize: 11, fontWeight: "700", textAlign: "center" },

    alphabetIndex: {
        position: "absolute",
        right: 2,
        top: 14,
        bottom: 72,
        justifyContent: "center",
        alignItems: "center",
        width: 18,
        zIndex: 1000,
    },
    alphabetLetter: {
        width: "100%",
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: 0.5,
    },
    alphabetText: { fontSize: 11, fontWeight: "600", lineHeight: 13 },

    sortItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        borderRadius: 12,
        borderWidth: 1,
    },
    filterBadge: { position: "absolute", top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: "#FFFFFF", justifyContent: "center", alignItems: "center" },
    filterBadgeText: { color: "#0B1E3D", fontSize: 9, fontWeight: "900" },
});
