import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity,
    TextInput, RefreshControl, ActivityIndicator, Dimensions, Animated, Modal, Pressable, Alert, ScrollView, StatusBar
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getProjects, updateProject, type Project } from "@/services/projects.service";
import { lookupVal, safeApiCall, extractList } from "@/services/api.helpers";
import api from "@/services/api";
import { useTheme } from "@/context/ThemeContext";
import { seedDetailEntity } from "@/utils/detailCache";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useLookup } from "@/context/LookupContext";
import ProjectFilterModal from "@/components/filter/ProjectFilterModal";
import { ActiveFilterChipsBar } from "@/components/filter/EnterpriseFilterPrimitives";
import {
    EMPTY_PROJECT_FILTERS,
    ProjectFilters,
    buildProjectApiParams,
    countActiveProjectFilters,
} from "@/utils/projectFilterUtils";
import { buildGenericFilterChips } from "@/utils/filterOptionHelpers";
import { useUsers } from "@/context/UserContext";
import { Vibration } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { shareContent } from "@/utils/share";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import ListSkeleton from "@/components/common/ListSkeleton";
import HeroSearchBar from "@/components/common/HeroSearchBar";
import HeaderAddIcon from "@/components/common/HeaderAddIcon";
import ProjectsMapView from "@/components/ProjectsMapView";
import { OriginAwareSheet, SkeletonHandoff } from "@/components/common/MotionPrimitives";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

function getStatusProgress(status: string, isDark: boolean) {
    const s = status.toLowerCase();
    if (s.includes("ready") || s.includes("completed")) return { percent: 1, color: isDark ? '#34D399' : "#10B981", label: "COMPLETED" };
    if (s.includes("construction") || s.includes("building")) return { percent: 0.65, color: isDark ? '#FBBF24' : "#F59E0B", label: "65% BUILT" };
    return { percent: 0.2, color: isDark ? '#818CF8' : "#6366F1", label: "PLANNED" };
}

const ProjectCard = memo(({ project, onPress, onMenuPress }: { project: Project; onPress: (project: Project) => void; onMenuPress: (project: Project) => void }) => {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const { getLookupValue } = useLookup();
    const statusLabel = getLookupValue('ProjectStatus', project.status);
    const progress = getStatusProgress(statusLabel, isDark);
    const categories = getLookupValue('Category', project.category);
    const resolvePlaceLabel = (val: any, typeHint: string) => {
        if (!val) return "";
        if (typeof val === "object") {
            return String(val.lookup_value || val.name || val.label || val.value || "").trim();
        }
        const raw = String(val).trim();
        if (!raw) return "";
        if (/^[a-f0-9]{24}$/i.test(raw)) {
            const looked = getLookupValue(typeHint, raw);
            return looked && looked !== "—" && !/^[a-f0-9]{24}$/i.test(looked) ? looked : "";
        }
        return raw;
    };
    const location =
        project.locationSearch ||
        resolvePlaceLabel(project.address?.location, "Location") ||
        project.resolvedCity ||
        resolvePlaceLabel(project.address?.city, "City") ||
        "No Location";

    return (
        <Pressable
            onPress={() => onPress(project)}
            style={({ pressed }) => [
                styles.card,
                {
                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                    borderColor: theme.border,
                },
                pressed && { opacity: 0.9, transform: [{ scale: 0.988 }] },
            ]}
        >
                <View style={styles.cardTopRow}>
                    <View style={[styles.projectBadgeIcon, { backgroundColor: progress.color + (isDark ? "24" : "15") }]}>
                        <Ionicons name="business" size={18} color={progress.color} />
                        <View style={[styles.projectBadgeDot, { backgroundColor: progress.color, borderColor: isDark ? (theme.card || "#181818") : "#FFFFFF" }]} />
                    </View>

                    <View style={styles.identityGroup}>
                        <View style={styles.codePillRow}>
                            {Boolean(project.isPublished) && (
                                <View style={[styles.livePill, { backgroundColor: isDark ? "rgba(52, 211, 153, 0.15)" : "#10B98115" }]}>
                                    <Ionicons name="globe" size={11} color={isDark ? "#34D399" : "#10B981"} />
                                    <Text style={[styles.livePillText, { color: isDark ? "#34D399" : "#10B981" }]}>LIVE</Text>
                                </View>
                            )}
                            <View style={[styles.statusPill, { backgroundColor: progress.color + "16" }]}>
                                <View style={[styles.statusDot, { backgroundColor: progress.color }]} />
                                <Text style={[styles.statusText, { color: progress.color }]} numberOfLines={1}>{statusLabel}</Text>
                            </View>
                        </View>
                        <Text style={[styles.projectName, { color: theme.text }]} numberOfLines={1}>{project.name}</Text>
                    </View>

                    <TouchableOpacity
                        style={styles.menuTrigger}
                        onPress={(e) => {
                            e?.stopPropagation?.();
                            onMenuPress(project);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Actions for ${project.name}`}
                    >
                        <Ionicons name="ellipsis-vertical" size={18} color={theme.textLight} />
                    </TouchableOpacity>
                </View>

                <View
                    style={[
                        styles.metaFooterBox,
                        {
                            backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                            borderColor: isDark ? "rgba(255,255,255,0.08)" : "#E2E8F0",
                        },
                    ]}
                >
                    <View style={styles.locationRow}>
                        <View style={styles.locationLeft}>
                            <Ionicons name="location-outline" size={13} color="#EF4444" />
                            <Text style={[styles.locationText, { color: theme.textSecondary }]} numberOfLines={1}>
                                {location}
                            </Text>
                        </View>
                        <View style={[styles.progressMini, { backgroundColor: progress.color + "18" }]}>
                            <Text style={[styles.progressMiniText, { color: progress.color }]}>{progress.label}</Text>
                        </View>
                    </View>
                </View>
        </Pressable>
    );
});

export default function ProjectsScreen() {
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const router = useRouter();
    const { getLookupValue } = useLookup();
    const [filters, setFilters] = useState<ProjectFilters>(EMPTY_PROJECT_FILTERS);
    const [activeTab, setActiveTab] = useState<"all" | "live" | "completed" | "building">("all");
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [sortVisible, setSortVisible] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' });
    const [isPublishing, setIsPublishing] = useState(false);
    const lastFocusRefreshRef = useRef<number>(0);

    const {
        items: projects,
        setItems: setProjects,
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
        reload: reloadProjects,
    } = usePaginatedSearch<Project, { activeTab: string; sortBy: string; sortOrder: number; filters: ProjectFilters }>({
        initialFilters: { activeTab: "all", sortBy: "createdAt", sortOrder: -1, filters: EMPTY_PROJECT_FILTERS },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@projects_list_default_v1",
        isDefaultFilterFn: (f) =>
            f.activeTab === "all" &&
            f.sortBy === "createdAt" &&
            f.sortOrder === -1 &&
            countActiveProjectFilters(f.filters) === 0,
        fetcher: (params, opts) => getProjects(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const apiFilters = buildProjectApiParams(f.filters);
            const params: Record<string, any> = {
                ...apiFilters,
                page: String(pg),
                limit: String(lim),
                sortBy: f.sortBy,
                sortOrder: String(f.sortOrder),
                view: "compact",
                includeFacets: "false",
                includeStats: "false",
            };
            if (q) params.search = q;
            if (f.activeTab === "live") params.isPublished = "true";
            else if (f.activeTab !== "all") params.statusTab = f.activeTab;
            return params;
        },
        onResponse: (_res, meta) => {
            if (meta.page === 1 && !meta.isSearch) {
                lastFocusRefreshRef.current = Date.now();
            }
        },
        onError: (err) => {
            Alert.alert("Sync Error", err?.message || "Could not load projects");
        },
    });

    const didMountProjFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountProjFiltersRef.current) {
            didMountProjFiltersRef.current = true;
            return;
        }
        setHookFilters({
            activeTab,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
            filters,
        });
    }, [activeTab, sortConfig, filters, setHookFilters]);

    // Action Hub State
    const [selectedProject, setSelectedProject] = useState<Project | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
    const userCtx = (useUsers() as any) || {};
    const users: any[] = userCtx.users || [];
    const teams: any[] = userCtx.teams || [];

    const activeFilterCount = useMemo(() => countActiveProjectFilters(filters), [filters]);

    const projectFilterChips = useMemo(
        () =>
            buildGenericFilterChips<ProjectFilters>(
                filters,
                EMPTY_PROJECT_FILTERS,
                {
                    status: 'Status',
                    hasBlocks: 'Has Blocks',
                    reraStatus: 'RERA',
                    isPublished: 'Published',
                    inventoryHealth: 'Inventory',
                    dealActivity: 'Deals',
                    category: 'Category',
                    subCategory: 'Sub-Category',
                    developer: 'Developer',
                    city: 'City',
                    locality: 'Locality',
                    location: 'Location',
                    readiness: 'Readiness',
                    teams: 'Teams',
                    assignedTo: 'Assigned',
                },
                (key) => setFilters((prev) => ({ ...prev, [key]: EMPTY_PROJECT_FILTERS[key] }))
            ),
        [filters]
    );

    const openHub = (project: Project) => {
        setSelectedProject(project);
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
            setSelectedProject(null);
            setShowReassign(false);
        });
    };

    const submitPublishData = async (project: Project, metadata: any) => {
        setIsPublishing(true);
        const result = await safeApiCall(() => updateProject(project._id, {
            isPublished: !project.isPublished,
            websiteMetadata: metadata
        }));

        if (!result.error) {
            Alert.alert("Success", `Project ${project.isPublished ? 'Unpublished' : 'Published'} successfully!`);
            // Update local state directly to skip a full refetch
            setProjects(prev => prev.map(p => {
                if (p._id === project._id) {
                    return { ...p, isPublished: !project.isPublished, websiteMetadata: metadata };
                }
                return p;
            }));
            if (hubVisible) {
                closeHub(); 
            }
        }
        setIsPublishing(false);
    };

    const handleDeleteProject = async (project: Project) => {
        Alert.alert(
            "Delete Project?",
            "Are you sure you want to permanently delete this project? This action cannot be undone.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: async () => {
                        const res = await api.delete(`/projects/${project._id}`);
                        if (res.data?.success) {
                            Alert.alert("Success", "Project deleted successfully");
                            setProjects(prev => prev.filter(p => p._id !== project._id));
                            closeHub();
                        } else {
                            Alert.alert("Error", res.data?.error || "Failed to delete project");
                        }
                    } 
                }
            ]
        );
    };

    const handleTogglePublish = useCallback((project: Project | null) => {
        if (!project) return;
        closeHub();

        setTimeout(() => {
            if (project.isPublished) {
                Alert.alert(
                    "Unpublish Project?",
                    "This will remove the project from the public website.",
                    [
                        { text: "Cancel", style: "cancel" },
                        { 
                            text: "Unpublish", 
                            style: "destructive", 
                            onPress: () => submitPublishData(project, { ...project.websiteMetadata }) 
                        }
                    ]
                );
            } else {
                const metadata = { ...(project.websiteMetadata || {}) };
                Alert.alert(
                    "Share Exact Location?",
                    "Do you want to share the exact location of this project on the public website?",
                    [
                        {
                            text: "No",
                            onPress: () => {
                                metadata.shareLocation = false;
                                submitPublishData(project, metadata);
                            },
                        },
                        {
                            text: "Yes",
                            style: "default",
                            onPress: () => {
                                metadata.shareLocation = true;
                                submitPublishData(project, metadata);
                            },
                        },
                    ],
                    { cancelable: true }
                );
            }
        }, 300); // Wait for modal to slide down
    }, []);

    const fetchProjects = useCallback(() => {
        reloadProjects(1);
    }, [reloadProjects]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (lastFocusRefreshRef.current > 0 && now - lastFocusRefreshRef.current > 120000) {
                reloadProjects(1);
            }
        }, [reloadProjects])
    );

    const filteredProjects = useMemo(() => {
        const seen = new Set<string>();
        return projects.filter((p) => {
            if (!p?._id || seen.has(p._id)) return false;
            seen.add(p._id);
            if (activeTab === "live" && !p.isPublished) return false;
            if (activeTab !== "all" && activeTab !== "live") {
                const s = getLookupValue("ProjectStatus", p.status).toLowerCase();
                if (activeTab === "completed" && !(s.includes("ready") || s.includes("completed"))) return false;
                if (activeTab === "building" && !(s.includes("construction") || s.includes("building"))) return false;
            }
            return true;
        });
    }, [projects, activeTab, getLookupValue]);

    const sections = useMemo(() => {
        const resolveCityTitle = (p: Project): string => {
            if (p.resolvedCity && !/^[a-f0-9]{24}$/i.test(p.resolvedCity)) return p.resolvedCity;
            const rawCity: any = p.address?.city;
            if (!rawCity) return "Other Locations";
            if (typeof rawCity === "object") {
                const candidate = String(rawCity.lookup_value || rawCity.name || rawCity.label || "").trim();
                if (candidate && !/^[a-f0-9]{24}$/i.test(candidate)) return candidate;
                if (rawCity._id) {
                    const looked = getLookupValue("City", String(rawCity._id));
                    if (looked && looked !== "—" && !/^[a-f0-9]{24}$/i.test(looked)) return looked;
                }
                return "Other Locations";
            }
            const str = String(rawCity).trim();
            if (/^[a-f0-9]{24}$/i.test(str)) {
                const looked = getLookupValue("City", str);
                return looked && looked !== "—" && !/^[a-f0-9]{24}$/i.test(looked) ? looked : "Other Locations";
            }
            return str || "Other Locations";
        };

        const groups: Record<string, Project[]> = {};
        filteredProjects.forEach(p => {
            const city = resolveCityTitle(p);
            if (!groups[city]) groups[city] = [];
            groups[city].push(p);
        });

        return Object.keys(groups).sort().map(city => ({
            title: city,
            data: groups[city]
        }));
    }, [filteredProjects, getLookupValue]);

    type ProjectListRow =
        | { kind: "header"; key: string; title: string; count: number }
        | { kind: "item"; key: string; project: Project };

    const { flatProjectRows, stickyHeaderIndices } = useMemo(() => {
        const rows: ProjectListRow[] = [];
        const indices: number[] = [];
        sections.forEach((sec) => {
            indices.push(rows.length);
            rows.push({ kind: "header", key: `hdr_${sec.title}`, title: sec.title, count: sec.data.length });
            sec.data.forEach((proj, idx) => {
                rows.push({ kind: "item", key: proj._id || `prj_${sec.title}_${idx}`, project: proj });
            });
        });
        return { flatProjectRows: rows, stickyHeaderIndices: indices };
    }, [sections]);

    const handleProjectPress = useCallback((item: Project) => {
        seedDetailEntity("project", item._id, item);
        router.push(`/project-detail?id=${item._id}`);
    }, [router]);

    const handleProjectMenuPress = useCallback((item: Project) => {
        openHub(item);
    }, []);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead/Contact Details Page */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={["top", "left", "right"]}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.headerTop}>
                        <View style={styles.headerTitleCol}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.headerTitle}>Projects</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{filteredProjects.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.headerSubtitle}>{projects.length} development sites</Text>
                        </View>

                        <View style={styles.headerRightBtns}>
                            <View style={styles.viewModeToggle}>
                                <TouchableOpacity
                                    onPress={() => setViewMode('list')}
                                    style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
                                    accessibilityRole="button"
                                    accessibilityLabel="List view"
                                >
                                    <Ionicons name="list" size={16} color={viewMode === 'list' ? accents.heroBg : '#CBD5E1'} />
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
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                onPress={() => router.push("/add-project")}
                                accessibilityRole="button"
                                accessibilityLabel="Add project"
                            >
                                <HeaderAddIcon icon="layers-outline" badgeBgColor={accents.primary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    <HeroSearchBar
                        containerStyle={styles.heroSearchBox}
                        inputStyle={styles.heroSearchInput}
                        placeholder="Search Infrastructure or City..."
                        value={search}
                        onChangeText={setSearch}
                        searching={Boolean(searching || filtering || revalidating || (loading && projects.length > 0))}
                        onPressSort={() => setSortVisible(true)}
                        onPressFilter={() => setShowFilterModal(true)}
                        sortActive={sortConfig.label !== 'Newest First'}
                        filterCount={activeFilterCount}
                        accentColor={accents.primary}
                        badgeTextColor={accents.heroBg}
                        sortAccessibilityLabel="Sort projects"
                        filterAccessibilityLabel="Filter projects"
                    />
                </SafeAreaView>

                {/* Clean Underline Segment Tabs matching DetailHeroHeader */}
                <View
                    style={[
                        styles.tabsSurface,
                        {
                            backgroundColor: isDark ? theme.card : "#FFFFFF",
                            borderBottomColor: theme.border,
                        },
                    ]}
                >
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
                        {[
                            { key: "all", label: "All" },
                            { key: "live", label: "Live" },
                            { key: "completed", label: "Completed" },
                            { key: "building", label: "In Progress" },
                        ].map((tab) => {
                            const isActive = activeTab === tab.key;
                            const activeColor = accents.primary;
                            const inactiveColor = isDark ? theme.textSecondary : "#475569";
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

            <ActiveFilterChipsBar chips={projectFilterChips} onClearAll={() => setFilters(EMPTY_PROJECT_FILTERS)} />

            <SkeletonHandoff
                loading={(loading || filtering) && projects.length === 0}
                skeleton={<ListSkeleton count={5} variant="card" />}
            >
                {viewMode === 'map' ? (
                    <ProjectsMapView
                        projects={filteredProjects}
                        theme={theme}
                        isDark={isDark}
                        accentColor={accents.primary}
                        getLookupValue={getLookupValue}
                        onOpenProject={handleProjectPress}
                        onSwitchToList={() => setViewMode('list')}
                    />
                ) : (
                    <FlashList
                        data={flatProjectRows}
                        keyExtractor={(row: ProjectListRow) => row.key}
                        getItemType={(row: ProjectListRow) => row.kind}
                        stickyHeaderIndices={stickyHeaderIndices}
                        renderItem={({ item: row }: { item: ProjectListRow }) =>
                            row.kind === "header" ? (
                                <View style={[styles.sectionHeader, { backgroundColor: theme.background }]}>
                                    <View style={[styles.sectionHeaderBadge, { backgroundColor: accents.primary + "15" }]}>
                                        <Text style={[styles.sectionTitle, { color: accents.primary }]}>{row.title.toUpperCase()}</Text>
                                    </View>
                                    <Text style={[styles.sectionCount, { color: theme.textLight }]}>
                                        {row.count}
                                    </Text>
                                </View>
                            ) : (
                                <ProjectCard
                                    project={row.project}
                                    onPress={handleProjectPress}
                                    onMenuPress={handleProjectMenuPress}
                                />
                            )
                        }
                        contentContainerStyle={styles.list}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.5}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accents.primary} />}
                        ListFooterComponent={loadingMore ? <ActivityIndicator color={accents.primary} style={{ marginVertical: 20 }} /> : null}
                        ListEmptyComponent={
                            <View style={styles.empty}>
                                <Ionicons name="business-outline" size={64} color={theme.border} />
                                <Text style={[styles.emptyText, { color: theme.textLight }]}>{search ? "No project matches" : "Database is empty"}</Text>
                            </View>
                        }
                    />
                )}
            </SkeletonHandoff>

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <OriginAwareSheet visible={sortVisible} origin="top-right">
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
                            title="Sort Projects"
                            subtitle="Order projects by date or name"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Recently Updated', by: 'updatedAt', order: -1, icon: 'refresh-outline' },
                                { label: 'Project Name (A-Z)', by: 'name', order: 1, icon: 'business-outline' },
                                { label: 'Project Name (Z-A)', by: 'name', order: -1, icon: 'business-outline' },
                                { label: 'By Status', by: 'status', order: 1, icon: 'layers-outline' },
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
                    </OriginAwareSheet>
                </Pressable>
            </Modal>

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={closeHub}>
                    {(() => {
                        const selectedProjectColor = selectedProject
                            ? getStatusProgress(getLookupValue('ProjectStatus', selectedProject.status), isDark).color
                            : '#6366F1';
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
                            title={selectedProject ? selectedProject.name : "Project Actions"}
                            subtitle={selectedProject ? `PRJ-${selectedProject._id?.substring(0, 6).toUpperCase()}` : "Project Actions"}
                            accentColor={selectedProjectColor}
                            icon="business"
                            onClose={closeHub}
                            accessibilityLabel="Close project actions"
                        />

                        <View style={actionSheetStyles.sheetBody}>
                            <View style={actionSheetStyles.actionGrid}>
                                <ActionGridTile
                                    icon="create"
                                    label="Edit"
                                    color="#2563EB"
                                    onPress={() => { router.push(`/add-project?id=${selectedProject?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="cash"
                                    label="Add Price"
                                    color="#DB2777"
                                    onPress={() => {
                                        if (selectedProject?._id) {
                                            router.push(`/add-project?id=${selectedProject._id}&step=pricing`);
                                        }
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="git-compare"
                                    label="Match Leads"
                                    color="#7C3AED"
                                    onPress={() => { router.push(`/match-lead?projectId=${selectedProject?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="document-attach"
                                    label="Documents"
                                    color="#0EA5E9"
                                    onPress={() => { router.push(`/documents?projectId=${selectedProject?._id}`); closeHub(); }}
                                />
                                <ActionGridTile
                                    icon="cloud-upload"
                                    label="Upload"
                                    color="#16A34A"
                                    onPress={() => {
                                        if (selectedProject) router.push(`/add-document?id=${selectedProject._id}&type=Project`);
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="share-social"
                                    label="Share"
                                    color="#3B82F6"
                                    onPress={() => {
                                        if (selectedProject) {
                                            const shareUrl = `https://bharatproperties.in/project/${selectedProject._id}`;
                                            shareContent({
                                                title: selectedProject.name || "Project Details",
                                                message: `${selectedProject.name || "Project"}\n${shareUrl}`,
                                                url: shareUrl,
                                            });
                                        }
                                        closeHub();
                                    }}
                                />
                                <ActionGridTile
                                    icon="trash"
                                    label="Delete"
                                    color="#EF4444"
                                    onPress={() => { if (selectedProject) handleDeleteProject(selectedProject); }}
                                />
                                <ActionGridTile
                                    icon={selectedProject?.isPublished ? "globe" : "globe-outline"}
                                    label={selectedProject?.isPublished ? "Unpublish" : "Publish"}
                                    color={selectedProject?.isPublished ? "#EF4444" : "#10B981"}
                                    loading={isPublishing}
                                    disabled={isPublishing}
                                    onPress={() => handleTogglePublish(selectedProject)}
                                />
                                <ActionGridTile
                                    icon="person-add"
                                    label="Assign"
                                    color="#7C3AED"
                                    active={showReassign}
                                    onPress={() => setShowReassign(!showReassign)}
                                />
                            </View>

                            {showReassign && (
                                <View style={{ backgroundColor: isDark ? 'rgba(124, 58, 237, 0.05)' : '#F5F3FF', padding: 20, marginTop: 10 }}>
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#7C3AED', marginBottom: 12 }}>ASSIGN TO RM</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                                        {users.map((u) => {
                                            const isAssigned = selectedProject?.owner === u._id || (typeof selectedProject?.owner === 'object' && selectedProject?.owner?._id === u._id);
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
                                                        const res = await safeApiCall(() => updateProject(selectedProject!._id, { owner: u._id }));
                                                        if (!res.error) {
                                                            setProjects(prev => prev.map(p => 
                                                                p._id === selectedProject!._id ? { ...p, owner: u._id } : p
                                                            ));
                                                            closeHub();
                                                            Vibration.vibrate(20);
                                                            Alert.alert("Success", "Project assigned successfully.");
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

            <ProjectFilterModal
                visible={showFilterModal}
                filters={filters}
                projects={projects}
                users={users}
                teams={teams}
                onApply={(next) => {
                    setFilters(next);
                    setShowFilterModal(false);
                }}
                onReset={() => {
                    setFilters(EMPTY_PROJECT_FILTERS);
                    setShowFilterModal(false);
                }}
                onClose={() => setShowFilterModal(false)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#F8FAFC" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },

    heroWrapper: {
        zIndex: 10,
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
    headerSubtitle: {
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
    viewModeToggle: {
        flexDirection: "row",
        backgroundColor: "rgba(255, 255, 255, 0.10)",
        borderRadius: 10,
        padding: 2,
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.14)",
    },
    viewToggleBtn: {
        paddingVertical: 5,
        paddingHorizontal: 8,
        borderRadius: 8,
    },
    viewToggleBtnActive: {
        backgroundColor: "#FFFFFF",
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

    list: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 110 },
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
    sectionTitle: { fontSize: 12, fontWeight: "800", color: "#2563EB", letterSpacing: 0.6 },
    sectionCount: { fontSize: 11.5, fontWeight: "700" },

    card: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
        marginBottom: 6,
    },
    cardTopRow: {
        flexDirection: "row",
        alignItems: "flex-start",
    },
    projectBadgeIcon: {
        width: 42,
        height: 42,
        borderRadius: 13,
        justifyContent: "center",
        alignItems: "center",
        marginRight: 12,
        position: "relative",
    },
    projectBadgeDot: {
        position: "absolute",
        bottom: -2,
        right: -2,
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
        borderColor: "#FFFFFF",
    },
    identityGroup: { flex: 1 },
    codePillRow: {
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        marginBottom: 4,
    },
    livePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    livePillText: { fontSize: 10, fontWeight: "800" },
    projectName: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },

    statusPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 7, gap: 5 },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusText: { fontSize: 10.5, fontWeight: "800" },

    metaFooterBox: {
        marginTop: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
    },
    locationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    locationLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    locationText: { fontSize: 12.5, fontWeight: "600", flex: 1 },

    progressMini: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
    progressMiniText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4 },

    empty: { alignItems: "center", marginTop: 90, paddingHorizontal: 40 },
    emptyText: { marginTop: 14, fontSize: 15, color: "#94A3B8", fontWeight: "700", textAlign: 'center' },
    menuTrigger: { padding: 6, marginRight: -4 },
    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
    filterBadge: { position: 'absolute', top: -4, right: -4, width: 15, height: 15, borderRadius: 7.5, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
    filterBadgeText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },
});

const actionHubStyles = StyleSheet.create({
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
});
