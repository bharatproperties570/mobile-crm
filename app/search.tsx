import { useState, useCallback, useEffect, useRef, memo } from "react";
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    SafeAreaView,
    Keyboard,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "@/context/ThemeContext";
import { useAuthOptional } from "@/context/AuthContext";
import { formatPrice } from "@/utils/format.utils";
import {
    globalSearch,
    type GlobalSearchEntityType,
    type GlobalSearchResponse,
} from "@/services/search.service";

type ResultType = "Lead" | "Contact" | "Deal" | "Project" | "Inventory" | "Company" | "Tenancy" | "Mandate" | "Command";

interface SearchResult {
    id: string;
    title: string;
    subtitle?: string;
    type: ResultType;
    icon: string;
    color: string;
    route: string;
}

const RECENT_SEARCHES_KEY = "@crm_global_recent_searches_v1";

const ENTITY_TABS: Array<{ id: GlobalSearchEntityType; label: string }> = [
    { id: "all", label: "All" },
    { id: "lead", label: "Leads" },
    { id: "contact", label: "Contacts" },
    { id: "deal", label: "Deals" },
    { id: "inventory", label: "Inventory" },
    { id: "tenancy", label: "Tenancies" },
    { id: "mandate", label: "Mandates" },
    { id: "project", label: "Projects" },
    { id: "company", label: "Companies" },
];

const COMMANDS: SearchResult[] = [
    { id: "c1", title: "Add New Lead", type: "Command", icon: "person-add", color: "#3B82F6", route: "/add-lead" },
    { id: "c2", title: "Schedule Activity", type: "Command", icon: "calendar", color: "#F59E0B", route: "/add-activity" },
    { id: "c3", title: "Create Deal", type: "Command", icon: "briefcase", color: "#10B981", route: "/add-deal" },
    { id: "c4", title: "Add Inventory", type: "Command", icon: "add-circle", color: "#8B5CF6", route: "/add-inventory" },
    { id: "c5", title: "Go to Dashboard", type: "Command", icon: "home", color: "#6366F1", route: "/(tabs)" },
];

const ResultItem = memo(
    ({
        item,
        onPress,
        cardBg,
        borderColor,
        textColor,
        mutedColor,
    }: {
        item: SearchResult;
        onPress: (item: SearchResult) => void;
        cardBg: string;
        borderColor: string;
        textColor: string;
        mutedColor: string;
    }) => (
        <TouchableOpacity
            style={[styles.resultItem, { backgroundColor: cardBg, borderColor }]}
            onPress={() => onPress(item)}
            activeOpacity={0.75}
        >
            <View style={[styles.iconBox, { backgroundColor: item.color + "18" }]}>
                <Ionicons name={item.icon as any} size={20} color={item.color} />
            </View>
            <View style={styles.resultInfo}>
                <View style={styles.resultHeader}>
                    <Text style={[styles.resultTitle, { color: textColor }]} numberOfLines={1}>
                        {item.title}
                    </Text>
                    <View style={[styles.typeBadge, { backgroundColor: item.color + "16" }]}>
                        <Text style={[styles.typeText, { color: item.color }]}>{item.type.toUpperCase()}</Text>
                    </View>
                </View>
                {!!item.subtitle && (
                    <Text style={[styles.resultSubtitle, { color: mutedColor }]} numberOfLines={1}>
                        {item.subtitle}
                    </Text>
                )}
            </View>
            <Ionicons name="chevron-forward" size={16} color={mutedColor} />
        </TouchableOpacity>
    )
);

function mapGlobalResults(
    res: Partial<GlobalSearchResponse>,
    queryText: string,
    activeTab: GlobalSearchEntityType
): SearchResult[] {
    const items: SearchResult[] = [];
    const lowerQ = queryText.toLowerCase();

    if (activeTab === "all") {
        COMMANDS.filter((cmd) => cmd.title.toLowerCase().includes(lowerQ)).forEach((cmd) =>
            items.push(cmd)
        );
    }

    (res.leads || []).forEach((item: any) => {
        items.push({
            id: item._id,
            title: item.name || `${item.firstName || ""} ${item.lastName || ""}`.trim() || "Unnamed Lead",
            subtitle: [item.mobile, item.email, item.projectName].filter(Boolean).join(" • ") || "Lead",
            type: "Lead",
            icon: "people",
            color: "#3B82F6",
            route: `/lead-detail?id=${item._id}`,
        });
    });

    (res.contacts || []).forEach((item: any) => {
        items.push({
            id: item._id,
            title: item.name || item.fullName || "Unnamed Contact",
            subtitle: [item.mobile, item.email].filter(Boolean).join(" • ") || "Contact",
            type: "Contact",
            icon: "person-circle",
            color: "#6366F1",
            route: `/contact-detail?id=${item._id}`,
        });
    });

    (res.deals || []).forEach((item: any) => {
        items.push({
            id: item._id,
            title: item.unitNo
                ? `${item.unitNo}${item.projectName ? ` • ${item.projectName}` : ""}`
                : item.title || item.dealId || "Deal",
            subtitle: [item.block, item.stage, item.price ? formatPrice(item.price) : null].filter(Boolean).join(" • ") || "Deal",
            type: "Deal",
            icon: "briefcase",
            color: "#10B981",
            route: `/deal-detail?id=${item._id}`,
        });
    });

    (res.inventory || []).forEach((item: any) => {
        const unitLabel = item.unitNo || item.unitNumber || "Unit";
        items.push({
            id: item._id,
            title: `${unitLabel}${item.projectName ? ` • ${item.projectName}` : ""}`,
            subtitle: [item.block, item.sector, item.sizeLabel].filter(Boolean).join(" • ") || "Inventory",
            type: "Inventory",
            icon: "grid",
            color: "#8B5CF6",
            route: `/inventory-detail?id=${item._id}`,
        });
    });

    (res.projects || []).forEach((item: any) => {
        items.push({
            id: item._id,
            title: item.name || "Project",
            subtitle: [item.location, item.developerName, item.reraNumber].filter(Boolean).join(" • ") || "Project",
            type: "Project",
            icon: "cube",
            color: "#F59E0B",
            route: `/project-detail?id=${item._id}`,
        });
    });

    (res.companies || []).forEach((item: any) => {
        items.push({
            id: item._id,
            title: item.name || "Company",
            subtitle: [item.companyType, item.mobile, item.gstNumber].filter(Boolean).join(" • ") || "Company",
            type: "Company",
            icon: "business",
            color: "#0EA5E9",
            route: `/company-detail?id=${item._id}`,
        });
    });

    (res.tenancies || []).forEach((item: any) => {
        const bookingTarget = item.bookingId?._id || item.bookingId;
        items.push({
            id: item._id,
            title: `${item.tenancyNumber || "Tenancy"}${item.propertyId?.projectName ? ` • ${item.propertyId.projectName}` : ""}`,
            subtitle: [item.status, item.monthlyRent ? `₹${Number(item.monthlyRent).toLocaleString("en-IN")}/mo` : null].filter(Boolean).join(" • ") || "Rental Tenancy",
            type: "Tenancy",
            icon: "key",
            color: "#0F766E",
            route: bookingTarget ? `/booking-detail?id=${bookingTarget}` : `/rental/tenancies?id=${item._id}`,
        });
    });

    (res.mandates || []).forEach((item: any) => {
        const dealTarget = item.dealId?._id || item.dealId;
        items.push({
            id: item._id,
            title: `${item.propertyId?.projectName || "Mandate"} ${item.propertyId?.unitNo ? `#${item.propertyId.unitNo}` : ""}`.trim(),
            subtitle: [item.mandateType, item.status, item.expectedRent ? `₹${Number(item.expectedRent).toLocaleString("en-IN")}/mo` : null].filter(Boolean).join(" • ") || "Rental Mandate",
            type: "Mandate",
            icon: "document-lock",
            color: "#059669",
            route: dealTarget ? `/deal-detail?id=${dealTarget}` : `/rental/mandate-consent?id=${item._id}`,
        });
    });

    return items;
}

export default function SearchScreen() {
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#121212" || theme.background === "#0F172A";
    const bg = isDark ? (theme.background || "#121212") : "#F8FAFC";
    const cardBg = isDark ? (theme.card || "#181818") : "#FFFFFF";
    const borderColor = isDark ? "rgba(255,255,255,0.10)" : "#E2E8F0";
    const textColor = isDark ? "#FFFFFF" : "#0F172A";
    const mutedColor = isDark ? "#94A3B8" : "#64748B";

    const [query, setQuery] = useState("");
    const [activeTab, setActiveTab] = useState<GlobalSearchEntityType>("all");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [counts, setCounts] = useState<Record<GlobalSearchEntityType, number>>({
        all: 0,
        lead: 0,
        contact: 0,
        deal: 0,
        inventory: 0,
        project: 0,
        company: 0,
        tenancy: 0,
        mandate: 0,
    });
    const [recentSearches, setRecentSearches] = useState<string[]>([]);
    const auth = useAuthOptional();
    const recentSearchesKey = `@cache_global_recent_searches_${String(auth?.user?._id || auth?.user?.id || "anon")}_v1`;
    const [loading, setLoading] = useState(false);

    const requestIdRef = useRef<number>(0);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        setRecentSearches([]);
        AsyncStorage.getItem(recentSearchesKey)
            .then((raw) => {
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) setRecentSearches(parsed);
                }
            })
            .catch(() => {});
    }, [recentSearchesKey]);

    const saveRecentSearch = useCallback(async (term: string) => {
        const clean = term.trim();
        if (clean.length < 2) return;
        setRecentSearches((prev) => {
            const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
            AsyncStorage.setItem(recentSearchesKey, JSON.stringify(next)).catch(() => {});
            return next;
        });
    }, [recentSearchesKey]);

    const clearRecentSearches = useCallback(() => {
        setRecentSearches([]);
        AsyncStorage.removeItem(recentSearchesKey).catch(() => {});
    }, [recentSearchesKey]);

    const performSearch = useCallback(
        async (text: string, entityType: GlobalSearchEntityType) => {
            const trimmed = text.trim();
            if (trimmed.length < 2) {
                if (abortRef.current) abortRef.current.abort();
                setResults([]);
                setLoading(false);
                return;
            }

            if (abortRef.current) abortRef.current.abort();
            const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
            abortRef.current = controller;
            const reqId = ++requestIdRef.current;

            setLoading(true);
            try {
                const res = await globalSearch(
                    { q: trimmed, limit: 8, type: entityType },
                    controller ? { signal: controller.signal } : undefined
                );
                if (reqId !== requestIdRef.current) return;

                if (res?.counts) setCounts(res.counts);
                setResults(mapGlobalResults(res || {}, trimmed, entityType));
            } catch (error: any) {
                if (
                    error?.name !== "AbortError" &&
                    error?.name !== "CanceledError" &&
                    error?.code !== "ERR_CANCELED"
                ) {
                    console.error("Global search error:", error);
                }
            } finally {
                if (reqId === requestIdRef.current) {
                    setLoading(false);
                }
            }
        },
        []
    );

    useEffect(() => {
        const timeout = setTimeout(() => performSearch(query, activeTab), 350);
        return () => clearTimeout(timeout);
    }, [query, activeTab, performSearch]);

    useEffect(() => {
        return () => {
            if (abortRef.current) abortRef.current.abort();
        };
    }, []);

    const handleResultPress = useCallback((item: SearchResult) => {
        Keyboard.dismiss();
        saveRecentSearch(query);
        router.push(item.route as any);
    }, [query, saveRecentSearch, router]);

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
            <View style={[styles.navyHeader, { backgroundColor: "#0B1E3D" }]}>
                <View style={styles.headerRow}>
                    <TouchableOpacity
                        style={styles.backBtn}
                        onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
                        accessibilityRole="button"
                        accessibilityLabel="Back"
                    >
                        <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
                    </TouchableOpacity>
                    <View style={styles.searchBar}>
                        <Ionicons name="search" size={18} color="#94A3B8" />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search leads, contacts, deals, units..."
                            placeholderTextColor="#94A3B8"
                            autoFocus
                            value={query}
                            onChangeText={setQuery}
                            onSubmitEditing={() => saveRecentSearch(query)}
                            returnKeyType="search"
                        />
                        {loading && <ActivityIndicator size="small" color="#60A5FA" style={{ marginRight: 6 }} />}
                        {query.length > 0 && (
                            <TouchableOpacity onPress={() => setQuery("")} accessibilityLabel="Clear search">
                                <Ionicons name="close-circle" size={18} color="#94A3B8" />
                            </TouchableOpacity>
                        )}
                    </View>
                </View>

                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.tabsRow}
                >
                    {ENTITY_TABS.map((tab) => {
                        const isActive = activeTab === tab.id;
                        const countVal = counts[tab.id] || 0;
                        return (
                            <TouchableOpacity
                                key={tab.id}
                                onPress={() => setActiveTab(tab.id)}
                                style={[
                                    styles.tabPill,
                                    isActive && { backgroundColor: "#2563EB", borderColor: "#2563EB" },
                                ]}
                            >
                                <Text style={[styles.tabPillText, isActive && { color: "#FFFFFF" }]}>
                                    {tab.label}
                                    {query.trim().length >= 2 && countVal > 0 ? ` (${countVal})` : ""}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>

            <FlashList
                data={results}
                keyExtractor={(item: SearchResult) => `${item.type}-${item.id}`}
                renderItem={({ item }: { item: SearchResult }) => (
                    <ResultItem
                        item={item}
                        cardBg={cardBg}
                        borderColor={borderColor}
                        textColor={textColor}
                        mutedColor={mutedColor}
                        onPress={handleResultPress}
                    />
                )}
                contentContainerStyle={styles.list}
                ListEmptyComponent={
                    !loading && query.trim().length >= 2 ? (
                        <View style={styles.empty}>
                            <Ionicons name="search-outline" size={64} color={mutedColor} />
                            <Text style={[styles.emptyText, { color: mutedColor }]}>
                                No matches found for "{query}"
                            </Text>
                        </View>
                    ) : !loading && query.trim().length < 2 ? (
                        <View style={styles.suggestions}>
                            {recentSearches.length > 0 && (
                                <View style={{ marginBottom: 24 }}>
                                    <View style={styles.sectionTitleRow}>
                                        <Text style={[styles.suggestionTitle, { color: mutedColor, marginBottom: 0 }]}>
                                            Recent Searches
                                        </Text>
                                        <TouchableOpacity onPress={clearRecentSearches}>
                                            <Text style={{ fontSize: 12, fontWeight: "700", color: "#2563EB" }}>
                                                Clear
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                    <View style={styles.recentWrap}>
                                        {recentSearches.map((term) => (
                                            <TouchableOpacity
                                                key={term}
                                                style={[styles.recentChip, { backgroundColor: cardBg, borderColor }]}
                                                onPress={() => setQuery(term)}
                                            >
                                                <Ionicons name="time-outline" size={14} color={mutedColor} />
                                                <Text style={[styles.recentChipText, { color: textColor }]}>{term}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                </View>
                            )}

                            <Text style={[styles.suggestionTitle, { color: mutedColor }]}>Quick Commands</Text>
                            {COMMANDS.map((cmd) => (
                                <TouchableOpacity
                                    key={cmd.id}
                                    style={styles.suggestionItem}
                                    onPress={() => router.push(cmd.route as any)}
                                >
                                    <View style={[styles.suggestionIcon, { backgroundColor: cmd.color + "18" }]}>
                                        <Ionicons name={cmd.icon as any} size={18} color={cmd.color} />
                                    </View>
                                    <Text style={[styles.suggestionLabel, { color: textColor }]}>{cmd.title}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    ) : null
                }
            />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    navyHeader: {
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 10,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
    },
    backBtn: {
        width: 38,
        height: 38,
        borderRadius: 10,
        backgroundColor: "rgba(255,255,255,0.10)",
        alignItems: "center",
        justifyContent: "center",
        marginRight: 10,
    },
    searchBar: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "rgba(255,255,255,0.10)",
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 44,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.16)",
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 15,
        color: "#FFFFFF",
        fontWeight: "600",
    },
    tabsRow: {
        paddingTop: 10,
        gap: 8,
    },
    tabPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.18)",
        backgroundColor: "rgba(255,255,255,0.06)",
    },
    tabPillText: {
        fontSize: 12,
        fontWeight: "700",
        color: "#CBD5E1",
    },
    list: { padding: 16, paddingBottom: 40 },
    resultItem: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 14,
        marginBottom: 10,
        borderWidth: 1,
    },
    iconBox: {
        width: 42,
        height: 42,
        borderRadius: 11,
        justifyContent: "center",
        alignItems: "center",
        marginRight: 12,
    },
    resultInfo: { flex: 1 },
    resultHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 2 },
    resultTitle: { fontSize: 14.5, fontWeight: "800", flex: 1, marginRight: 8 },
    typeBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
    typeText: { fontSize: 9, fontWeight: "900" },
    resultSubtitle: { fontSize: 12.5, fontWeight: "500" },
    empty: { alignItems: "center", marginTop: 80 },
    emptyText: { marginTop: 14, fontSize: 15, fontWeight: "600" },
    suggestions: { marginTop: 8 },
    sectionTitleRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 10,
    },
    suggestionTitle: {
        fontSize: 12,
        fontWeight: "800",
        marginBottom: 14,
        textTransform: "uppercase",
        letterSpacing: 0.9,
    },
    recentWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    recentChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
        borderWidth: 1,
    },
    recentChipText: { fontSize: 12.5, fontWeight: "600" },
    suggestionItem: {
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 16,
    },
    suggestionIcon: {
        width: 36,
        height: 36,
        borderRadius: 10,
        justifyContent: "center",
        alignItems: "center",
        marginRight: 12,
    },
    suggestionLabel: { fontSize: 14.5, fontWeight: "700" },
});
