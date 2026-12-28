import { useEffect, useState, useCallback, useRef } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    RefreshControl,
    Linking,
    Alert,
    Animated,
    Dimensions,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { getProjectById, deleteProject, getProjectAnalytics, getProjectLeads, getProjectActivities, type Project } from "@/services/projects.service";
import { lookupVal, safeApiCall } from "@/services/api.helpers";
import { getActivities } from "@/services/activities.service";
import {
    getDetailMemoryCache,
    getSeededDetailEntity,
    readDetailSnapshot,
    writeDetailSnapshot,
} from "@/utils/detailCache";
import {
    getDocumentLifecycleInfo,
    isInventoryMediaVideo,
    partitionInventoryDocuments,
    tagLegacyInventoryMedia,
} from "@/utils/inventoryDocuments";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import { useDetailTabSync } from "@/hooks/useDetailTabSync";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import {
    DetailCard,
    DetailEmptyBox,
    DetailInfoRow,
    DetailSectionHeader,
    DetailTabErrorBanner,
    LazyDetailTab,
} from "@/components/detail/DetailPrimitives";
import LiveBroadcastBoard from "@/components/marketing/LiveBroadcastBoard";
import { useAppWidth } from "@/utils/responsive";
import { formatPrice } from "@/utils/format.utils";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const TABS = ["Activities", "Overview", "Resources", "Prospects", "Analytics", "Marketing"];

function lv(
    field: unknown,
    typeHint = "Any",
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint, getLookupValue, findUser, findTeam, fallback: "—" });
}

export default function ProjectDetailScreen() {
    const params = useLocalSearchParams<{ id: string }>();
    const id = params.id;
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A";
    const { getLookupValue } = useLookup();
    const { findUser, findTeam } = useUsers();
    const resolveField = (field: unknown, hint = "Any") => lv(field, hint, getLookupValue, findUser, findTeam);

    const initialCached = id ? getDetailMemoryCache<any>("project", String(id))?.data : null;
    const initialSeeded = !initialCached && id ? getSeededDetailEntity<any>("project", String(id)) : null;
    const hasInitialRenderData = Boolean(initialCached?.project || initialSeeded);

    const [project, setProject] = useState<Project | null>(() => initialCached?.project || initialSeeded || null);
    const [activities, setActivities] = useState<any[]>(() => initialCached?.activities || []);
    const [projectLeads, setProjectLeads] = useState<any[]>(() => initialCached?.projectLeads || []);
    const [projectAnalytics, setProjectAnalytics] = useState<any>(() => initialCached?.projectAnalytics || null);
    const [loading, setLoading] = useState(!hasInitialRenderData);
    const hasFocusedOnceRef = useRef<boolean>(false);
    const lastFetchRef = useRef<number>(0);
    const lastFetchedIdRef = useRef<string | null>(null);
    const hasRenderedRef = useRef<boolean>(hasInitialRenderData);

    const legacyProjectResources = (() => {
        const tagged = [
            ...tagLegacyInventoryMedia(project?.projectDocuments, "doc"),
            ...tagLegacyInventoryMedia(project?.projectImages, "image"),
            ...tagLegacyInventoryMedia(project?.projectVideos, "video"),
        ];
        const seen = new Set<string>();
        return tagged.filter((item: any) => {
            const urlKey = item?.url || item?.documentPicture || "";
            const dedupKey = `${item?._mediaLegacyType || "doc"}:${urlKey || item?._id || JSON.stringify(item)}`;
            if (seen.has(dedupKey)) return false;
            seen.add(dedupKey);
            return true;
        });
    })();

    const { documents: allDocs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Project",
        entityId: id as string,
        legacyDocuments: legacyProjectResources,
    });
    const { displayDocs, displayMedia } = partitionInventoryDocuments(allDocs, getLookupValue);
    const [refreshing, setRefreshing] = useState(false);
    const {
        activeTab,
        tabScrollViewRef,
        contentScrollViewRef,
        onTabPress,
        shouldRenderTab,
        scrollProps,
    } = useDetailTabSync({ tabCount: TABS.length, pageWidth: appWidth });
    const [tabErrors, setTabErrors] = useState<Record<string, string | null>>({});
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

    const fadeAnim = useRef(new Animated.Value(hasInitialRenderData ? 1 : 0)).current;

    const fetchData = useCallback(async (isRefresh = false) => {
        if (!id) return;
        const idStr = String(id);
        const now = Date.now();
        if (!isRefresh && lastFetchedIdRef.current === idStr && lastFetchRef.current && now - lastFetchRef.current < 120000) {
            setLoading(false);
            return;
        }
        if (lastFetchedIdRef.current !== idStr && !hasRenderedRef.current) {
            const snap = await readDetailSnapshot<any>("project", idStr);
            if (snap?.project) {
                setProject(snap.project);
                if (snap.activities) setActivities(snap.activities);
                if (snap.projectLeads) setProjectLeads(snap.projectLeads);
                if (snap.projectAnalytics) setProjectAnalytics(snap.projectAnalytics);
                hasRenderedRef.current = true;
                setLoading(false);
                fadeAnim.setValue(1);
            } else {
                setLoading(true);
            }
        }
        try {
            const nextErrors: Record<string, string | null> = {};
            const actPromise = (
                typeof getProjectActivities === "function"
                    ? getProjectActivities(id as string).catch(() =>
                          getActivities({ entityId: id as string, limit: 100 })
                      )
                    : getActivities({ entityId: id as string, limit: 100 })
            ).catch((e: any) => {
                nextErrors.activities = e?.message || "Failed to load project activities";
                return null;
            });
            const leadsPromise =
                typeof getProjectLeads === "function"
                    ? getProjectLeads(id as string).catch((e: any) => {
                          nextErrors.prospects = e?.message || "Failed to load project prospects";
                          return null;
                      })
                    : Promise.resolve(null);
            const analyticsPromise =
                typeof getProjectAnalytics === "function"
                    ? getProjectAnalytics(id as string).catch((e: any) => {
                          nextErrors.analytics = e?.message || "Failed to load project analytics";
                          return null;
                      })
                    : Promise.resolve(null);

            // Phase 1: Render project core immediately
            const projRes = await getProjectById(id as string);
            const found = projRes.data || projRes.record || projRes;
            if (found) {
                setProject(found);
                if (!hasRenderedRef.current) {
                    hasRenderedRef.current = true;
                    setLoading(false);
                    Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                }
            }
            lastFetchedIdRef.current = idStr;
            lastFetchRef.current = Date.now();

            const [actRes, leadsRes, analyticsRes] = await Promise.all([actPromise, leadsPromise, analyticsPromise]);
            const nextActs = Array.isArray(actRes?.data) ? actRes.data : Array.isArray(actRes) ? actRes : [];
            const nextLeads = Array.isArray(leadsRes?.data) ? leadsRes.data : Array.isArray(leadsRes) ? leadsRes : [];
            const nextAnalytics = analyticsRes?.data || analyticsRes || null;

            setActivities(nextActs);
            if (leadsRes) setProjectLeads(nextLeads);
            if (analyticsRes) setProjectAnalytics(nextAnalytics);
            setTabErrors(nextErrors);

            if (found) {
                writeDetailSnapshot("project", idStr, {
                    project: found,
                    activities: nextActs,
                    projectLeads: nextLeads,
                    projectAnalytics: nextAnalytics,
                    timestamp: Date.now(),
                }).catch(() => {});
            }

            if (!hasRenderedRef.current) {
                hasRenderedRef.current = true;
                Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
            }
        } catch (err) {
            console.error("[ProjectDetail] Fetch error:", err);
            if (!hasRenderedRef.current) {
                Alert.alert("Error", "Could not load project info. Please try again.");
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [id, fadeAnim]);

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

    const handleDelete = () => {
        Alert.alert("Delete Project", "Permanently remove this project?", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: async () => {
                    const res = await safeApiCall(() => deleteProject(id as string));
                    if (!res.error) {
                        if (router.canGoBack()) {
                            router.back();
                        } else {
                            router.replace("/(tabs)/projects");
                        }
                    }
                },
            },
        ]);
    };

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.primary} />
            </View>
        );
    }
    if (!project) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.textLight }]}>Project not found</Text>
            </View>
        );
    }

    const statusLabel = resolveField(project.status, "ProjectStatus");
    const categoryLabel = resolveField(project.category, "Category");
    const locParts = [
        resolveField(project.address?.location, "Location"),
        resolveField(project.address?.city, "City"),
    ].filter((v) => v && v !== "—");
    const location =
        (project.locationSearch && resolveField(project.locationSearch, "Location") !== "—"
            ? resolveField(project.locationSearch, "Location")
            : "") ||
        locParts.join(", ") ||
        "No Location Specified";
    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Project",
                entityName: project.name,
                actType: act.type,
            },
        });
    };

    const heroActions: HeroActionItem[] = [
        {
            key: "maps",
            label: "Maps",
            icon: "map-outline",
            color: "#22C55E",
            onPress: () =>
                Linking.openURL(
                    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`
                ),
        },
        {
            key: "doc",
            label: "Add Doc",
            icon: "document-text-outline",
            color: "#38BDF8",
            onPress: () => router.push(`/add-document?id=${id}&type=Project&mode=document`),
        },
        {
            key: "media",
            label: "Media",
            icon: "cloud-upload-outline",
            color: "#A78BFA",
            onPress: () => router.push(`/add-document?id=${id}&type=Project&mode=upload`),
        },
        {
            key: "promote",
            label: "Promote",
            icon: "megaphone-outline",
            color: "#A78BFA",
            onPress: () => router.push(`/promote-studio?projectId=${id}&type=Project`),
        },
        {
            key: "broadcast",
            label: "Broadcast",
            icon: "radio-outline",
            color: "#38BDF8",
            onPress: () => router.push(`/marketing-broadcast?projectId=${id}&type=Project`),
        },
        {
            key: "task",
            label: "Log Task",
            icon: "calendar-outline",
            color: "#FBBF24",
            onPress: () => router.push(`/add-activity?id=${id}&type=Project`),
        },
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Project Details"
                onBack={() =>
                    router.canGoBack() ? router.back() : router.replace("/(tabs)/projects")
                }
                onEdit={() => router.push(`/add-project?id=${id}`)}
                onDelete={handleDelete}
                name={project.name}
                code={project.reraNumber ? `RERA: ${project.reraNumber}` : undefined}
                badgeLabel={statusLabel && statusLabel !== "—" ? statusLabel : undefined}
                badgeColor="#10B981"
                stageLabel={categoryLabel && categoryLabel !== "—" ? categoryLabel : undefined}
                stageDotColor="#10B981"
                onStagePress={() => onTabPress(TABS.indexOf("Overview"))}
                addressText={location !== "No Location Specified" ? location : undefined}
                actions={heroActions}
                lastActivityText={formatHeroDateTime(lastActTime)}
                tabs={TABS}
                activeTab={activeTab}
                onTabPress={onTabPress}
                tabScrollViewRef={tabScrollViewRef}
            />

            <ScrollView
                ref={contentScrollViewRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                {...scrollProps}
                style={{ flex: 1 }}
            >
                {/* 0. Activities */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    {tabErrors.activities ? (
                        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
                            <DetailTabErrorBanner message={tabErrors.activities} onRetry={() => fetchData(true)} />
                        </View>
                    ) : null}
                    <ActivityTimelineTab
                        activities={activities}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Project`)}
                    />
                </View>

                {/* 1. Overview */}
                <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabContent}>
                    <ScrollView
                        contentContainerStyle={styles.innerScroll}
                        showsVerticalScrollIndicator={false}
                        refreshControl={
                            <RefreshControl
                                refreshing={refreshing}
                                onRefresh={() => {
                                    setRefreshing(true);
                                    fetchData(true);
                                }}
                                tintColor={theme.primary}
                            />
                        }
                    >
                        <Animated.View style={{ opacity: fadeAnim }}>
                            {/* Navy Snapshot Banner matching Lead Details UI */}
                            <View style={styles.navySnapshotBanner}>
                                <View style={styles.navySnapCol}>
                                    <Text style={styles.navySnapLabel}>CATEGORY</Text>
                                    <Text style={styles.navySnapValue} numberOfLines={1}>
                                        {categoryLabel || "—"}
                                    </Text>
                                </View>
                                <View style={styles.navySnapDivider} />
                                <View style={styles.navySnapCol}>
                                    <Text style={styles.navySnapLabel}>AREA</Text>
                                    <Text style={styles.navySnapValue} numberOfLines={1}>
                                        {project.landArea || "—"}
                                    </Text>
                                </View>
                                <View style={styles.navySnapDivider} />
                                <View style={styles.navySnapCol}>
                                    <Text style={styles.navySnapLabel}>BLOCKS</Text>
                                    <Text style={styles.navySnapValue}>
                                        {project.blocks?.length || 0}
                                    </Text>
                                </View>
                            </View>

                            <DetailCard>
                                <DetailSectionHeader
                                    title="Technical Details"
                                    icon="construct-outline"
                                    color="#2563EB"
                                />
                                <DetailInfoRow
                                    label="RERA Number"
                                    value={project.reraNumber}
                                    icon="document-text-outline"
                                    iconColor="#2563EB"
                                    accent
                                />
                                <DetailInfoRow
                                    label="Sub-Category"
                                    value={resolveField(project.subCategory, "SubCategory")}
                                    icon="list-outline"
                                    iconColor="#8B5CF6"
                                />
                                <DetailInfoRow
                                    label="Land Area"
                                    value={
                                        project.landArea
                                            ? `${project.landArea} ${project.landAreaUnit || ""}`
                                            : "—"
                                    }
                                    icon="resize-outline"
                                    iconColor="#10B981"
                                />
                                <DetailInfoRow
                                    label="City"
                                    value={resolveField(project.address?.city, "City")}
                                    icon="location-outline"
                                    iconColor="#EF4444"
                                />
                            </DetailCard>

                            {project.blocks && project.blocks.length > 0 && (
                                <DetailCard>
                                    <DetailSectionHeader
                                        title="Blocks / Phases"
                                        icon="layers-outline"
                                        color="#8B5CF6"
                                        count={project.blocks.length}
                                    />
                                    <View style={styles.blockGrid}>
                                        {project.blocks.map((b: any, i: number) => (
                                            <View
                                                key={i}
                                                style={[
                                                    styles.blockChip,
                                                    {
                                                        backgroundColor: isDark
                                                            ? "rgba(255,255,255,0.04)"
                                                            : "#F8FAFC",
                                                        borderColor: theme.border,
                                                    },
                                                ]}
                                            >
                                                <Ionicons name="cube-outline" size={14} color="#2563EB" />
                                                <Text style={[styles.blockText, { color: theme.text }]}>
                                                    {typeof b === "string" ? b : b.name}
                                                </Text>
                                            </View>
                                        ))}
                                    </View>
                                </DetailCard>
                            )}
                        </Animated.View>
                    </ScrollView>
                </LazyDetailTab>

                {/* 2. Resources (Documents & Site Media) */}
                <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Documents"
                                icon="document-text-outline"
                                color="#2563EB"
                                count={displayDocs?.length || 0}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() =>
                                            router.push(`/add-document?id=${id}&type=Project&mode=document`)
                                        }
                                        style={styles.headerAddPill}
                                        activeOpacity={0.75}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Add</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {!displayDocs || displayDocs.length === 0 ? (
                                <DetailEmptyBox
                                    icon="document-text-outline"
                                    message="No documents uploaded."
                                />
                            ) : (
                                displayDocs.map((doc: NormalizedDocument, i: number) => {
                                    const meta = doc.originalData?.metadata;
                                    const rawDocType =
                                        doc.source === "phase11"
                                            ? meta?.type ||
                                              meta?.documentType ||
                                              meta?.documentName ||
                                              doc.name
                                            : doc.originalData?.documentType ||
                                              doc.originalData?.documentName ||
                                              doc.name;
                                    const docType =
                                        resolveField(rawDocType, "Document-Type") !== "—"
                                            ? resolveField(rawDocType, "Document-Type")
                                            : doc.name;
                                    const docNo =
                                        doc.source === "phase11"
                                            ? meta?.documentNo || meta?.documentNumber
                                            : doc.originalData?.documentNo;
                                    const lifecycle = getDocumentLifecycleInfo(doc);
                                    const docTint = lifecycle.tintColor || "#2563EB";

                                    return (
                                        <TouchableOpacity
                                            key={doc.id || i}
                                            style={[
                                                styles.docCardRow,
                                                {
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                            onPress={() => handleDocPreview(doc)}
                                            activeOpacity={0.75}
                                        >
                                            <View
                                                style={[
                                                    styles.docIconBox,
                                                    { backgroundColor: docTint + "15" },
                                                ]}
                                            >
                                                <Ionicons
                                                    name={lifecycle.iconName}
                                                    size={18}
                                                    color={docTint}
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Document"}
                                                </Text>
                                                <Text
                                                    style={[
                                                        styles.docMeta,
                                                        { color: lifecycle.tintColor || theme.textSecondary },
                                                    ]}
                                                >
                                                    {lifecycle.statusHint ||
                                                        (docNo ? `No: ${docNo}` : "No details")}
                                                </Text>
                                            </View>
                                            <View
                                                style={[
                                                    styles.docActionPill,
                                                    {
                                                        backgroundColor: lifecycle.badgeLabel
                                                            ? (lifecycle.tintColor || "#64748B") + "18"
                                                            : "#2563EB15",
                                                    },
                                                ]}
                                            >
                                                {lifecycle.badgeLabel ? (
                                                    <Text
                                                        style={{
                                                            fontSize: 10.5,
                                                            fontWeight: "700",
                                                            color: lifecycle.tintColor,
                                                        }}
                                                    >
                                                        {lifecycle.badgeLabel}
                                                    </Text>
                                                ) : (
                                                    <Ionicons name="eye-outline" size={18} color="#2563EB" />
                                                )}
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Site Media"
                                icon="images-outline"
                                color="#8B5CF6"
                                count={displayMedia.length}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() =>
                                            router.push(`/add-document?id=${id}&type=Project&mode=upload`)
                                        }
                                        style={styles.headerAddPill}
                                        activeOpacity={0.75}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Upload</Text>
                                    </TouchableOpacity>
                                }
                            />

                            {displayMedia.length === 0 ? (
                                <DetailEmptyBox icon="images-outline" message="No media uploaded." />
                            ) : (
                                <View style={styles.mediaGrid}>
                                    {displayMedia.map((doc: NormalizedDocument, i: number) => {
                                        const isVideo = isInventoryMediaVideo(doc, getLookupValue);
                                        const lifecycle = getDocumentLifecycleInfo(doc);
                                        const mediaRestricted =
                                            doc.source === "phase11" && !lifecycle.previewable;
                                        const mediaIcon = mediaRestricted
                                            ? lifecycle.iconName
                                            : isVideo
                                            ? "play-circle"
                                            : "image";
                                        const title =
                                            doc.source === "phase11"
                                                ? doc.originalData?.metadata?.name || doc.name || "Media"
                                                : doc.originalData?.title || doc.name || "Media";

                                        return (
                                            <TouchableOpacity
                                                key={doc.id || i}
                                                style={[styles.mediaItem, { width: (appWidth - 58) / 2 }]}
                                                onPress={() => handleDocPreview(doc)}
                                            >
                                                <View
                                                    style={[
                                                        styles.mediaPlaceholder,
                                                        {
                                                            backgroundColor: isDark
                                                                ? "rgba(255,255,255,0.03)"
                                                                : "#F8FAFC",
                                                            borderColor: mediaRestricted
                                                                ? lifecycle.tintColor
                                                                : theme.border,
                                                        },
                                                    ]}
                                                >
                                                    <Ionicons
                                                        name={mediaIcon}
                                                        size={30}
                                                        color={
                                                            mediaRestricted
                                                                ? lifecycle.tintColor
                                                                : "#2563EB"
                                                        }
                                                    />
                                                </View>
                                                <Text
                                                    style={[styles.mediaTitle, { color: theme.text }]}
                                                    numberOfLines={1}
                                                >
                                                    {title}
                                                </Text>
                                                {mediaRestricted && lifecycle.badgeLabel && (
                                                    <Text
                                                        style={{
                                                            fontSize: 10,
                                                            fontWeight: "700",
                                                            color: lifecycle.tintColor,
                                                            marginTop: 2,
                                                            textAlign: "center",
                                                        }}
                                                    >
                                                        {lifecycle.badgeLabel}
                                                    </Text>
                                                )}
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Prospects */}
                <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabContent} error={tabErrors.prospects} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Project Prospects"
                                icon="people-outline"
                                color="#2563EB"
                                count={projectLeads.length}
                            />
                            {projectLeads.length === 0 ? (
                                <DetailEmptyBox icon="people-outline" message="No prospects linked to this project yet." />
                            ) : (
                                projectLeads.map((l: any, idx: number) => {
                                    const lName = [l.firstName, l.lastName].filter(Boolean).join(" ") || l.name || "Prospect";
                                    return (
                                        <TouchableOpacity
                                            key={l._id || idx}
                                            style={[styles.docCardRow, { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border }]}
                                            onPress={() => l._id && router.push(`/lead-detail?id=${l._id}`)}
                                        >
                                            <View style={[styles.docIconBox, { backgroundColor: "#2563EB15" }]}>
                                                <Ionicons name="person" size={16} color="#2563EB" />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.docName, { color: theme.text }]}>{lName}</Text>
                                                <Text style={[styles.docMeta, { color: theme.textSecondary }]}>
                                                    {l.mobile || "No Phone"} • {resolveField(l.stage, "Stage") !== "—" ? resolveField(l.stage, "Stage") : "Active"}
                                                </Text>
                                            </View>
                                            <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 4. Visual Analytics */}
                <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabContent} error={tabErrors.analytics} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader title="Project Absorption & Funnel" icon="bar-chart-outline" color="#8B5CF6" />
                            <DetailInfoRow label="Total Units" value={String(projectAnalytics?.inventory?.total ?? projectAnalytics?.totalUnits ?? project?.totalUnits ?? "—")} icon="grid-outline" />
                            <DetailInfoRow label="Available Units" value={String(projectAnalytics?.inventory?.available ?? projectAnalytics?.availableUnits ?? "—")} icon="checkmark-circle-outline" iconColor="#10B981" />
                            <DetailInfoRow label="Active Deals" value={String(projectAnalytics?.deals?.active ?? projectAnalytics?.deals?.total ?? projectAnalytics?.totalDeals ?? projectAnalytics?.activeDeals ?? "—")} icon="briefcase-outline" iconColor="#2563EB" />
                            <DetailInfoRow label="Total Prospects" value={String(projectAnalytics?.totalLeads ?? projectLeads.length)} icon="people-outline" iconColor="#8B5CF6" />
                            <DetailInfoRow label="Bookings" value={String(projectAnalytics?.bookings?.total ?? projectAnalytics?.totalBookings ?? "—")} icon="ribbon-outline" iconColor="#F59E0B" />
                            {projectAnalytics?.inventory?.absorptionRate !== undefined && (
                                <DetailInfoRow label="Absorption Rate" value={`${projectAnalytics.inventory.absorptionRate}%`} icon="analytics-outline" iconColor="#059669" />
                            )}
                            {projectAnalytics?.deals?.totalPipelineValue !== undefined && (
                                <DetailInfoRow label="Pipeline Value" value={formatPrice(projectAnalytics.deals.totalPipelineValue)} icon="cash-outline" iconColor="#0284C7" />
                            )}
                            {projectAnalytics?.bookings?.realizedRevenue !== undefined && (
                                <DetailInfoRow label="Realized Revenue" value={formatPrice(projectAnalytics.bookings.realizedRevenue)} icon="wallet-outline" iconColor="#10B981" />
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 5. Marketing (Promote + Broadcast) */}
                <LazyDetailTab active={shouldRenderTab(5)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Promote Studio (Social & Portals)"
                                icon="share-social-outline"
                                color="#7C3AED"
                            />
                            <Text style={{ color: theme.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
                                Publish AI-tailored Project campaigns with Privacy Guard to Facebook, Instagram,
                                LinkedIn, Google Business, YouTube, X, and 11 Indian property portals.
                            </Text>
                            <TouchableOpacity
                                style={{
                                    backgroundColor: "#7C3AED",
                                    paddingVertical: 13,
                                    borderRadius: 12,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 8,
                                }}
                                onPress={() => router.push(`/promote-studio?projectId=${id}&type=Project`)}
                                activeOpacity={0.85}
                            >
                                <Ionicons name="megaphone-outline" size={18} color="#FFFFFF" />
                                <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "800" }}>Open Promote Studio</Text>
                            </TouchableOpacity>
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Omnichannel Project Broadcast"
                                icon="radio-outline"
                                color="#2563EB"
                            />
                            <Text style={{ color: theme.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
                                Broadcast project inventory & updates to Broker Groups, Contact Groups, Baileys
                                WhatsApp Groups, and Project Prospects across WhatsApp, RCS, SMS & Email.
                            </Text>
                            <TouchableOpacity
                                style={{
                                    backgroundColor: "#0B1E3D",
                                    paddingVertical: 13,
                                    borderRadius: 12,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 8,
                                }}
                                onPress={() => router.push(`/marketing-broadcast?projectId=${id}&type=Project`)}
                                activeOpacity={0.85}
                            >
                                <Ionicons name="rocket-outline" size={18} color="#60A5FA" />
                                <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "800" }}>Launch Project Broadcast</Text>
                            </TouchableOpacity>
                        </DetailCard>

                        {(() => {
                            const socialPosts = (Array.isArray(activities) ? activities : []).filter((a: any) =>
                                String(a?.type || "").toLowerCase().includes("social")
                            );
                            return (
                                <DetailCard>
                                    <DetailSectionHeader
                                        title="Social Post History"
                                        icon="share-outline"
                                        color="#EC4899"
                                        count={socialPosts.length}
                                    />
                                    {socialPosts.length === 0 ? (
                                        <DetailEmptyBox
                                            icon="share-outline"
                                            message="No social posts published yet for this project."
                                        />
                                    ) : (
                                        socialPosts.slice(0, 8).map((post: any, idx: number) => (
                                            <View
                                                key={post._id || idx}
                                                style={{
                                                    paddingVertical: 10,
                                                    borderBottomWidth: idx < socialPosts.length - 1 ? 1 : 0,
                                                    borderBottomColor: theme.border,
                                                    gap: 4,
                                                }}
                                            >
                                                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }} numberOfLines={1}>
                                                    {post.subject || post.title || "Social Post"}
                                                </Text>
                                                {!!post.description && (
                                                    <Text style={{ fontSize: 12, color: theme.textSecondary }} numberOfLines={2}>
                                                        {post.description}
                                                    </Text>
                                                )}
                                            </View>
                                        ))
                                    )}
                                </DetailCard>
                            );
                        })()}

                        <LiveBroadcastBoard projectId={String(id || "")} />
                    </ScrollView>
                </LazyDetailTab>
            </ScrollView>

            {/* Lead-Style Floating "+" Action Button */}
            <TouchableOpacity
                style={[styles.fab, { backgroundColor: "#5B5CE6", shadowColor: "#5B5CE6" }]}
                onPress={() => setIsQuickAddOpen(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Quick add action"
            >
                <Ionicons name="add" size={28} color="#fff" />
            </TouchableOpacity>

            <QuickAddActionModal
                visible={isQuickAddOpen}
                onClose={() => setIsQuickAddOpen(false)}
                title="Project Quick Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity / Task",
                        subtitle: "Record a site meeting, call, or task",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Project`),
                    },
                    {
                        key: "document",
                        label: "Add Document",
                        subtitle: "Upload RERA, brochure, or legal document",
                        icon: "document-attach-outline",
                        color: "#10B981",
                        onPress: () => router.push(`/add-document?id=${id}&type=Project&mode=document`),
                    },
                    {
                        key: "media",
                        label: "Upload Site Media",
                        subtitle: "Add photos, elevation renders, or videos",
                        icon: "cloud-upload-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-document?id=${id}&type=Project&mode=upload`),
                    },
                    {
                        key: "promote",
                        label: "Promote Studio",
                        subtitle: "Publish to 6 Social Channels & 11 Portals",
                        icon: "megaphone-outline",
                        color: "#7C3AED",
                        onPress: () => router.push(`/promote-studio?projectId=${id}&type=Project`),
                    },
                    {
                        key: "broadcast",
                        label: "Omnichannel Broadcast",
                        subtitle: "WhatsApp, RCS, SMS & Email to groups/prospects",
                        icon: "radio-outline",
                        color: "#0EA5E9",
                        onPress: () => router.push(`/marketing-broadcast?projectId=${id}&type=Project`),
                    },
                    {
                        key: "edit",
                        label: "Edit Project",
                        subtitle: "Update RERA, land area, or phases",
                        icon: "create-outline",
                        color: "#F59E0B",
                        onPress: () => router.push(`/add-project?id=${id}`),
                    },
                ]}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    noData: { fontSize: 16, fontWeight: "700" },
    tabContent: { flex: 1 },
    innerScroll: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 100 },

    navySnapshotBanner: {
        backgroundColor: "#0B1E3D",
        borderRadius: 16,
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 14,
    },
    navySnapCol: {
        flex: 1,
        alignItems: "center",
    },
    navySnapLabel: {
        fontSize: 9.5,
        fontWeight: "700",
        color: "#94A3B8",
        letterSpacing: 0.6,
        marginBottom: 4,
    },
    navySnapValue: {
        fontSize: 14,
        fontWeight: "800",
        color: "#FFFFFF",
    },
    navySnapDivider: {
        width: 1,
        height: 28,
        backgroundColor: "rgba(255,255,255,0.14)",
    },

    blockGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    blockChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
    },
    blockText: { fontSize: 12.5, fontWeight: "700" },

    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: {
        color: "#2563EB",
        fontSize: 12,
        fontWeight: "700",
    },

    docCardRow: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
        gap: 12,
    },
    docIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    docName: { fontSize: 13.5, fontWeight: "700" },
    docMeta: { fontSize: 11.5, marginTop: 2 },
    docActionPill: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },

    mediaGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    mediaItem: { width: "48%", marginBottom: 12 },
    mediaPlaceholder: {
        width: "100%",
        height: 100,
        borderRadius: 12,
        borderWidth: 1,
        justifyContent: "center",
        alignItems: "center",
    },
    mediaTitle: { fontSize: 12, fontWeight: "700", marginTop: 6, textAlign: "center" },

    fab: {
        position: "absolute",
        bottom: 28,
        right: 20,
        width: 56,
        height: 56,
        borderRadius: 28,
        justifyContent: "center",
        alignItems: "center",
        elevation: 8,
        shadowOpacity: 0.35,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 5 },
    },
});
