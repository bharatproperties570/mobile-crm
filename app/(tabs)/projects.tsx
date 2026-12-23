import { useEffect, useState, useCallback, useMemo, memo, useRef } from "react";
import {
    View, Text, StyleSheet, SectionList, TouchableOpacity,
    TextInput, RefreshControl, ActivityIndicator, Dimensions, Animated, Modal, Pressable, Alert, ScrollView
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getProjects, updateProject, type Project } from "@/services/projects.service";
import { lookupVal, safeApiCall, extractList } from "@/services/api.helpers";
import api from "@/services/api";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import FilterModal, { FilterField } from "@/components/FilterModal";
import { useUsers } from "@/context/UserContext";
import { Vibration } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

const PROJECT_FILTER_FIELDS: FilterField[] = [
    { key: "status", label: "Status", type: "lookup", lookupType: "ProjectStatus" },
    { key: "category", label: "Category", type: "lookup", lookupType: "Category" },
    { key: "city", label: "City", type: "lookup", lookupType: "City" },
];

const { width: SCREEN_WIDTH } = Dimensions.get("window");

function getStatusProgress(status: string, isDark: boolean) {
    const s = status.toLowerCase();
    if (s.includes("ready") || s.includes("completed")) return { percent: 1, color: isDark ? '#34D399' : "#10B981", label: "COMPLETED" };
    if (s.includes("construction") || s.includes("building")) return { percent: 0.65, color: isDark ? '#FBBF24' : "#F59E0B", label: "65% BUILT" };
    return { percent: 0.2, color: isDark ? '#818CF8' : "#6366F1", label: "PLANNED" };
}

const ProjectCard = memo(({ project, onPress, onMenuPress }: { project: Project; onPress: () => void; onMenuPress: () => void }) => {
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A';
    const { getLookupValue } = useLookup();
    const statusLabel = getLookupValue('ProjectStatus', project.status);
    const progress = getStatusProgress(statusLabel, isDark);
    const categories = getLookupValue('Category', project.category);
    const location = project.locationSearch || project.address?.location || project.address?.city || "No Location";

    const scaleAnim = useRef(new Animated.Value(1)).current;

    const animatePress = (toValue: number) => {
        Animated.spring(scaleAnim, {
            toValue,
            useNativeDriver: true,
            tension: 100,
            friction: 5
        }).start();
    };

    return (
        <Pressable 
            onPressIn={() => animatePress(0.97)}
            onPressOut={() => animatePress(1)}
            onPress={onPress}
        >
            <Animated.View style={[
                styles.card, 
                { backgroundColor: theme.card, borderColor: theme.border, transform: [{ scale: scaleAnim }] }
            ]}>
            <View style={[styles.cardAccent, { backgroundColor: progress.color }]} />
            <View style={styles.cardMain}>
                <View style={styles.cardHeader}>
                    <View style={styles.identityGroup}>
                        <Text style={styles.projectId}>PRJ-{project._id.substring(0, 6).toUpperCase()}</Text>
                        <Text style={[styles.projectName, { color: theme.text }]} numberOfLines={1}>{project.name}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {project.isPublished && (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: isDark ? 'rgba(52, 211, 153, 0.15)' : '#10B98115', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                <Ionicons name="globe" size={12} color={isDark ? '#34D399' : "#10B981"} />
                                <Text style={{ fontSize: 10, color: isDark ? '#34D399' : '#10B981', fontWeight: '800' }}>LIVE</Text>
                            </View>
                        )}
                        <View style={[styles.statusPill, { backgroundColor: progress.color + "15" }]}>
                            <View style={[styles.statusDot, { backgroundColor: progress.color }]} />
                            <Text style={[styles.statusText, { color: progress.color }]}>{statusLabel}</Text>
                        </View>
                        <TouchableOpacity style={styles.menuTrigger} onPress={(e) => { e.stopPropagation(); onMenuPress(); }}>
                            <Ionicons name="ellipsis-vertical" size={18} color="#94A3B8" />
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.locationRow}>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Ionicons name="location-sharp" size={12} color={theme.textLight} />
                        <Text style={[styles.locationText, { color: theme.textLight }]} numberOfLines={1}>{location}</Text>
                    </View>
                    <View style={[styles.progressMini, { backgroundColor: progress.color + "15" }]}>
                        <Text style={[styles.progressMiniText, { color: progress.color }]}>{progress.label}</Text>
                    </View>
                </View>
            </View>
            </Animated.View>
        </Pressable>
    );
});

export default function ProjectsScreen() {
    const { theme } = useTheme();
    const isDark = theme.background === '#0F172A';
    const router = useRouter();
    const [projects, setProjects] = useState<Project[]>([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [filters, setFilters] = useState<any>({});
    const [showFilterModal, setShowFilterModal] = useState(false);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' });
    const [isPublishing, setIsPublishing] = useState(false);

    // Action Hub State
    const [selectedProject, setSelectedProject] = useState<Project | null>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const [showReassign, setShowReassign] = useState(false);
    const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
    const { users } = useUsers();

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

    const fetchProjects = useCallback(async (pageNum = 1, shouldAppend = false) => {
        setLoading(true);
        const cacheKey = `@projects_list_p${pageNum}_s${search.length}_f${Object.keys(filters).length}`;

        if (pageNum === 1 && !shouldAppend) {
            try {
                const cached = await AsyncStorage.getItem(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    setProjects(parsed);
                    setLoading(false);
                }
            } catch (e) {
                console.error("Cache read error:", e);
            }
        }

        const result = await safeApiCall<any>(() => getProjects({ 
            page: String(pageNum), 
            limit: "20",
            sortBy: sortConfig.by,
            sortOrder: String(sortConfig.order),
            view: "compact"
        }));

        if (!result.error && result.data) {
            const newRecords = extractList(result.data);
            if (shouldAppend) {
                setProjects(prev => {
                    const existingIds = new Set(prev.map(p => p._id));
                    const uniqueNew = newRecords.filter((p: any) => !existingIds.has(p._id));
                    return [...prev, ...uniqueNew];
                });
            } else {
                setProjects(newRecords);
                if (pageNum === 1) {
                    AsyncStorage.setItem(cacheKey, JSON.stringify(newRecords)).catch(console.error);
                }
            }
            
            const totalPages = (result as any)?.totalPages || (result as any)?.pagination?.totalPages || 1;
            setHasMore(pageNum < totalPages && newRecords.length > 0);
            setPage(pageNum);
        } else if (result.error) {
            console.error("[Projects] Fetch error:", result.error);
            Alert.alert("Sync Error", result.error);
        }
        setLoading(false);
        setRefreshing(false);
    }, [sortConfig.by, sortConfig.order, safeApiCall]);

    useFocusEffect(
        useCallback(() => {
            fetchProjects(1, false);
        }, [fetchProjects, sortConfig])
    );

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        fetchProjects(1, false);
    }, [fetchProjects]);

    const loadMore = useCallback(() => {
        if (!loading && hasMore) {
            fetchProjects(page + 1, true);
        }
    }, [loading, hasMore, page, fetchProjects]);

    const sections = useMemo(() => {
        const filtered = projects.filter(p => {
            const q = search.toLowerCase();
            const matchesSearch = p.name.toLowerCase().includes(q) ||
                (p.locationSearch || "").toLowerCase().includes(q) ||
                (p.address?.city || "").toLowerCase().includes(q);

            if (!matchesSearch) return false;

            // Apply Filters
            if (filters.status?.length > 0 && !filters.status.includes(p.status)) return false;
            if (filters.category?.length > 0) {
                const pCats = Array.isArray(p.category) ? p.category : [p.category];
                if (!filters.category.some((c: string) => pCats.includes(c))) return false;
            }
            if (filters.city?.length > 0 && !filters.city.includes(p.address?.city)) return false;

            return true;
        });

        const groups: Record<string, Project[]> = {};
        filtered.forEach(p => {
            const city = p.address?.city || "Other Locations";
            if (!groups[city]) groups[city] = [];
            groups[city].push(p);
        });

        return Object.keys(groups).sort().map(city => ({
            title: city,
            data: groups[city]
        }));
    }, [projects, search]);

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={[styles.header, { backgroundColor: theme.card, borderBottomWidth: 1, borderBottomColor: theme.border }]}>
                <View>
                    <Text style={[styles.headerTitle, { color: theme.text }]}>Projects</Text>
                    <Text style={[styles.headerSubtitle, { color: theme.textLight }]}>{projects.length} development sites</Text>
                </View>
                <TouchableOpacity
                    style={[styles.addBtn, { backgroundColor: theme.primary }]}
                    onPress={() => router.push("/add-project")}
                >
                    <Ionicons name="add" size={26} color="#fff" />
                </TouchableOpacity>
            </View>

            <View style={[styles.commandBar, { backgroundColor: (theme as any).inputBg || theme.card, borderColor: theme.border }]}>
                <Ionicons name="search" size={20} color={theme.textLight} />
                <TextInput
                    style={[styles.commandInput, { color: theme.text }]}
                    placeholder="Search Infrastructure or City..."
                    placeholderTextColor={theme.textLight + "80"}
                    value={search}
                    onChangeText={setSearch}
                />
                <TouchableOpacity onPress={() => setSortVisible(true)} style={styles.sortBtn}>
                    <Ionicons name="swap-vertical" size={20} color={theme.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setShowFilterModal(true)} style={styles.filterBtn}>
                    <Ionicons name="filter" size={20} color={Object.keys(filters).length > 0 ? theme.primary : theme.textLight} />
                    {Object.keys(filters).length > 0 && <View style={styles.filterBadge} />}
                </TouchableOpacity>
            </View>

            {loading && page === 1 ? (
                <View style={styles.center}><ActivityIndicator color={theme.primary} size="large" /></View>
            ) : (
                <SectionList
                    sections={sections}
                    keyExtractor={(item) => item._id}
                    renderItem={({ item }) => (
                        <ProjectCard
                            project={item}
                            onPress={() => router.push(`/project-detail?id=${item._id}`)}
                            onMenuPress={() => openHub(item)}
                        />
                    )}
                    renderSectionHeader={({ section: { title } }) => (
                        <View style={[styles.sectionHeader, { backgroundColor: theme.background }]}>
                            <Text style={[styles.sectionTitle, { color: theme.textLight }]}>{title.toUpperCase()}</Text>
                        </View>
                    )}
                    initialNumToRender={10}
                    maxToRenderPerBatch={10}
                    windowSize={5}
                    removeClippedSubviews={true}
                    contentContainerStyle={styles.list}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.5}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
                    ListFooterComponent={loading && page > 1 ? <ActivityIndicator color={theme.primary} style={{ marginVertical: 20 }} /> : null}
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Ionicons name="business-outline" size={64} color={theme.border} />
                            <Text style={[styles.emptyText, { color: theme.textLight }]}>{search ? "No project matches" : "Database is empty"}</Text>
                        </View>
                    }
                />
            )}

            {/* Sort Modal */}
            <Modal visible={sortVisible} transparent animationType="fade">
                <Pressable style={actionHubStyles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <View style={[actionHubStyles.sheetContainer, { backgroundColor: theme.card }]}>
                        <View style={actionHubStyles.sheetHandle} />
                        <View style={actionHubStyles.sheetHeader}>
                            <Text style={[actionHubStyles.sheetTitle, { color: theme.text, textAlign: 'center', flex: 1 }]}>SORT PROJECTS</Text>
                        </View>
                        <View style={{ padding: 20, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Project Name (A-Z)', by: 'name', order: 1, icon: 'business-outline' },
                            ].map((opt: any) => (
                                <TouchableOpacity 
                                    key={opt.label}
                                    onPress={() => {
                                        setSortConfig(opt);
                                        setSortVisible(false);
                                    }}
                                    style={[
                                        styles.sortItem, 
                                        sortConfig.label === opt.label && { backgroundColor: theme.primary + '15', borderColor: theme.primary }
                                    ]}
                                >
                                    <Ionicons name={opt.icon as any} size={20} color={sortConfig.label === opt.label ? theme.primary : theme.textMuted} />
                                    <Text style={{ flex: 1, color: sortConfig.label === opt.label ? theme.primary : theme.text, fontWeight: '700' }}>{opt.label}</Text>
                                    {sortConfig.label === opt.label && <Ionicons name="checkmark-circle" size={20} color={theme.primary} />}
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={[actionHubStyles.modalOverlay, { backgroundColor: isDark ? "rgba(0, 0, 0, 0.7)" : "rgba(15, 23, 42, 0.4)" }]} onPress={closeHub}>
                    <Animated.View style={[actionHubStyles.sheetContainer, { backgroundColor: theme.card, transform: [{ translateY: slideAnim }] }]}>
                        <View style={[actionHubStyles.sheetHandle, { backgroundColor: theme.border }]} />
                        <View style={actionHubStyles.sheetHeader}>
                            <Text style={[actionHubStyles.sheetTitle, { color: theme.text }]}>{selectedProject ? selectedProject.name : "Project Actions"}</Text>
                            <Text style={[actionHubStyles.sheetSub, { color: theme.textLight }]}>PRJ-{selectedProject?._id?.substring(0, 6).toUpperCase()}</Text>
                        </View>

                        <View style={actionHubStyles.actionGrid}>
                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                router.push(`/add-project?id=${selectedProject?._id}`); closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : "#F1F5F9" }]}>
                                    <Ionicons name="create" size={24} color={isDark ? theme.textLight : "#64748B"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Edit</Text>
                            </TouchableOpacity >

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                Alert.alert("Add Price", "Navigating to Pricing form..."); closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(219, 39, 119, 0.15)' : "#FDF2F8" }]}>
                                    <Ionicons name="cash" size={24} color={isDark ? '#F472B6' : "#DB2777"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Add Price</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                router.push(`/match-lead?projectId=${selectedProject?._id}`); closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(124, 58, 237, 0.15)' : "#F5F3FF" }]}>
                                    <Ionicons name="git-compare" size={24} color={isDark ? '#A78BFA' : "#7C3AED"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Match Leads</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                router.push(`/documents?projectId=${selectedProject?._id}`); closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(14, 165, 233, 0.15)' : "#F0F9FF" }]}>
                                    <Ionicons name="document-attach" size={24} color={isDark ? '#38BDF8' : "#0EA5E9"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Documents</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                if (selectedProject) router.push(`/add-document?id=${selectedProject._id}&type=Project`);
                                closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(22, 163, 74, 0.15)' : "#F0FDF4" }]}>
                                    <Ionicons name="cloud-upload" size={24} color={isDark ? '#4ADE80' : "#16A34A"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Upload</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                if (selectedProject) {
                                    const shareUrl = `https://bharatproperties.in/project/${selectedProject._id}`;
                                    Alert.alert("Share project", `Link copied to clipboard:\n${shareUrl}`);
                                }
                                closeHub();
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : "#EFF6FF" }]}>
                                    <Ionicons name="share-social" size={24} color={isDark ? '#60A5FA' : "#3B82F6"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Share</Text>
                            </TouchableOpacity>

                            <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => {
                                if (selectedProject) handleDeleteProject(selectedProject);
                            }}>
                                <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : "#FEF2F2" }]}>
                                    <Ionicons name="trash" size={24} color={isDark ? '#F87171' : "#EF4444"} />
                                </View>
                                <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Delete</Text>
                            </TouchableOpacity>

                                <TouchableOpacity 
                                    style={actionHubStyles.actionItem} 
                                    onPress={() => handleTogglePublish(selectedProject)}
                                    disabled={isPublishing}
                                >
                                    <View style={[actionHubStyles.actionIcon, { backgroundColor: selectedProject?.isPublished ? (isDark ? 'rgba(239, 68, 68, 0.15)' : "#FEF2F2") : (isDark ? 'rgba(16, 185, 129, 0.15)' : "#ECFDF5") }]}>
                                        {isPublishing ? (
                                            <ActivityIndicator size="small" color={selectedProject?.isPublished ? (isDark ? '#F87171' : "#EF4444") : (isDark ? '#34D399' : "#10B981")} />
                                        ) : (
                                            <Ionicons name={selectedProject?.isPublished ? "globe" : "globe-outline"} size={24} color={selectedProject?.isPublished ? (isDark ? '#F87171' : "#EF4444") : (isDark ? '#34D399' : "#10B981")} />
                                        )}
                                    </View>
                                    <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>{selectedProject?.isPublished ? "Unpublish" : "Publish"}</Text>
                                </TouchableOpacity>

                                <TouchableOpacity style={actionHubStyles.actionItem} onPress={() => setShowReassign(!showReassign)}>
                                    <View style={[actionHubStyles.actionIcon, { backgroundColor: isDark ? 'rgba(124, 58, 237, 0.1)' : "#F5F3FF" }]}>
                                        <Ionicons name="person-add" size={24} color="#7C3AED" />
                                    </View>
                                    <Text style={[actionHubStyles.actionLabel, { color: theme.textLight }]}>Assign</Text>
                                </TouchableOpacity>
                            </View >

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
                    </Animated.View >
                </Pressable >
            </Modal >

            <FilterModal
                visible={showFilterModal}
                onClose={() => setShowFilterModal(false)}
                onApply={setFilters}
                initialFilters={filters}
                fields={PROJECT_FILTER_FIELDS}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#fff" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },

    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16 },
    headerTitle: { fontSize: 32, fontWeight: "900", color: "#0F172A", letterSpacing: -1 },
    headerSubtitle: { fontSize: 13, color: "#64748B", fontWeight: "600", marginTop: 2 },
    addBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#2563EB", justifyContent: 'center', alignItems: 'center' },

    commandBar: {
        flexDirection: "row", alignItems: "center", marginHorizontal: 20, marginBottom: 12,
        paddingHorizontal: 16, paddingVertical: 12, backgroundColor: "#F8FAFC",
        borderRadius: 16, borderWidth: 1, borderColor: "#E2E8F0"
    },
    commandInput: { flex: 1, marginLeft: 12, fontSize: 15, color: "#1E293B", fontWeight: "600" },
    filterBtn: { padding: 4, marginLeft: 8, position: 'relative' },
    filterBadge: { position: 'absolute', top: 2, right: 2, width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB', borderWidth: 1.5, borderColor: '#fff' },

    list: { paddingBottom: 100 },
    sectionHeader: { backgroundColor: "#fff", paddingHorizontal: 20, paddingVertical: 12 },
    sectionTitle: { fontSize: 11, fontWeight: "900", color: "#94A3B8", letterSpacing: 1.5 },

    // Modern Project Card
    card: {
        flexDirection: "row", backgroundColor: "#fff", marginHorizontal: 0, marginBottom: 6,
        borderRadius: 24, overflow: "hidden", borderWidth: 1, borderColor: "#F1F5F9",
        shadowColor: "#000", shadowOpacity: 0.03, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }
    },
    cardAccent: { width: 6 },
    cardMain: { flex: 1, padding: 16 },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    identityGroup: { flex: 1 },
    projectId: { fontSize: 10, fontWeight: "900", color: "#94A3B8", textTransform: "uppercase", marginBottom: 2 },
    projectName: { fontSize: 18, fontWeight: "800", color: "#1E293B" },

    statusPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, gap: 6 },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusText: { fontSize: 11, fontWeight: "800" },

    locationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 16 },
    locationText: { fontSize: 13, color: "#64748B", fontWeight: "600", flex: 1 },

    progressMini: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    progressMiniText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },

    progressSection: { backgroundColor: "#F8FAFC", borderRadius: 16, padding: 12 },
    progressInfo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    progressLabel: { fontSize: 11, fontWeight: "900", color: "#475569" },
    categoryText: { fontSize: 10, fontWeight: "800", color: "#94A3B8", textTransform: 'uppercase' },
    progressBarBg: { height: 6, backgroundColor: "#E2E8F0", borderRadius: 3, overflow: "hidden" },
    progressBarFill: { height: "100%", borderRadius: 3 },

    empty: { alignItems: "center", marginTop: 100, paddingHorizontal: 40 },
    emptyText: { marginTop: 16, fontSize: 16, color: "#94A3B8", fontWeight: "700", textAlign: 'center' },
    fab: {
        position: "absolute", bottom: 30, right: 20, width: 56, height: 56,
        borderRadius: 28, backgroundColor: "#2563EB", justifyContent: "center",
        alignItems: "center", elevation: 4, shadowColor: "#000",
        shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }
    },
    menuTrigger: { padding: 8, marginRight: -8 },
    sortBtn: { padding: 4, marginLeft: 8 },
    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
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
