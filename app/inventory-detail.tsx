import { useEffect, useState, useRef, useCallback } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Animated,
    Linking,
    Dimensions,
    DeviceEventEmitter,
} from "react-native";
import { SyncEvents } from "@/utils/sync-events";
import { shareContent } from "@/utils/share";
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
import { getActivities, getUnifiedTimeline } from "@/services/activities.service";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import { getSizeLabel, formatSize, formatPrice } from "@/utils/format.utils";
import { useCallTracking } from "@/context/CallTrackingContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
    getDetailMemoryCache,
    getSeededDetailEntity,
    writeDetailSnapshot,
} from "@/utils/detailCache";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import { useDetailTabSync } from "@/hooks/useDetailTabSync";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import {
    UnitSpecificationsSection,
    BuiltupDetailsSection,
    LocationIntelligenceSection,
} from "@/components/detail/PropertySpecsSections";
import AuthorityVerificationSection from "@/components/detail/AuthorityVerificationSection";
import {
    DetailCard,
    DetailEmptyBox,
    DetailInfoRow,
    DetailSectionHeader,
    DetailTabErrorBanner,
    LazyDetailTab,
} from "@/components/detail/DetailPrimitives";
import {
    filterPreviousOwnerHistory,
    OwnershipHistoryList,
    OwnershipListContent,
} from "@/components/detail/OwnershipSections";
import { useAppWidth } from "@/utils/responsive";
import { InventoryRentalTab } from "@/components/rental/InventoryRentalTab";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_inventory_detail_";

const TABS = ["Activities", "Details", "Location", "Authority", "Owner", "History", "Documents", "Matches", "Rental"];

function lv(
    field: unknown,
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint: "Any", getLookupValue, findUser, findTeam, fallback: "—" });
}

const INACTIVE_STATUSES = [
    "Sold Out",
    "Rented Out",
    "Not Interested",
    "Inactive",
    "Wrong Number / Invalid",
    "Switch Off / Unreachable",
];

export default function InventoryDetailScreen() {
    const { id, _unitNo, _projectName, _status } = useLocalSearchParams<{
        id: string;
        _unitNo?: string;
        _projectName?: string;
        _status?: string;
    }>();
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A";
    const { trackCall } = useCallTracking();
    const { getLookupValue } = useLookup();
    const { findUser, findTeam } = useUsers();
    const initialCached = id ? getDetailMemoryCache<any>("inventory", String(id))?.data : null;
    const initialSeeded = !initialCached && id ? getSeededDetailEntity<any>("inventory", String(id)) : null;

    const [inv, setInv] = useState<any>(() => initialCached?.inv || initialSeeded || null);
    const [activities, setActivities] = useState<any[]>(() => initialCached?.activities || []);
    const [authorityLinks, setAuthorityLinks] = useState<any[]>([]);
    const [matchedLeads, setMatchedLeads] = useState<any[]>([]);
    const hasInitialRenderData = Boolean(initialCached?.inv || initialSeeded || _unitNo);
    const [loading, setLoading] = useState(!hasInitialRenderData);
    const hasRenderedRef = useRef(hasInitialRenderData);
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

    const { documents: allDocs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Inventory",
        entityId: id as string,
        legacyDocuments: [
            ...tagLegacyInventoryMedia(inv?.inventoryDocuments, "doc"),
            ...tagLegacyInventoryMedia(inv?.inventoryImages, "image"),
            ...tagLegacyInventoryMedia(inv?.inventoryVideos, "video"),
        ],
    });

    const { displayDocs, displayMedia } = partitionInventoryDocuments(allDocs, getLookupValue);

    const lastFetchRef = useRef<number>(0);
    const hasFocusedOnceRef = useRef<boolean>(false);

    const resolveStatus = (val: any): string => {
        if (!val) return "";
        const resolved = resolveDisplayValue(val, { typeHint: "Status", getLookupValue, findUser, findTeam, fallback: "" });
        return resolved || resolveDisplayValue(val, { typeHint: "InventoryStatus", getLookupValue, findUser, findTeam, fallback: "" });
    };

    const generateShareText = () => {
        if (!inv) return "";
        const uNo = lv(inv?.unitNumber || inv?.unitNo || _unitNo, getLookupValue);
        const pName = lv(inv?.projectName || inv?.area || _projectName || "Unknown Project", getLookupValue);
        const uType = lv(inv?.unitType, getLookupValue);
        const sType = lv(inv?.subCategory || inv?.subType, getLookupValue);
        const dir = lv(inv?.direction, getLookupValue);
        const fac = lv(inv?.facing, getLookupValue);
        const rawPrice = inv?.price?.value ?? inv?.expectedPrice ?? inv?.price;
        const price = rawPrice ? formatPrice(rawPrice) : "Price on Request";

        let text = `*Property Available*\n\n`;
        text += `*Project:* ${pName}\n`;
        text += `*Unit:* ${uNo} ${uType !== "—" ? `(${uType})` : ""}\n`;
        if (sType && sType !== "—") text += `*Type:* ${sType}\n`;
        if (dir && dir !== "—") text += `*Direction:* ${dir}\n`;
        if (fac && fac !== "—") text += `*Facing:* ${fac}\n`;
        text += `*Price:* ${price}\n\n`;

        const rawSizeArea = inv?.sizeLabel || inv?.sizeConfig || inv?.sizeArea || inv?.size;
        const sizeArea = lv(rawSizeArea, getLookupValue);
        if (sizeArea !== "—") {
            text += `*Size/Area:* ${formatSize(rawSizeArea, "Sq.Ft.", getLookupValue)}\n`;
        }

        text += `\nPlease contact me for more details!`;
        return text;
    };

    const handleWhatsAppShare = async () => {
        const text = generateShareText();
        const encodedText = encodeURIComponent(text);
        try {
            await Linking.openURL(`whatsapp://send?text=${encodedText}`);
        } catch {
            Alert.alert("Error", "WhatsApp is not installed on your device.");
        }
    };

    const handleSystemShare = async () => {
        await shareContent({ title: "Property Details", message: generateShareText() });
    };

    const fadeAnim = useRef(new Animated.Value(hasInitialRenderData ? 1 : 0)).current;

    const fetchData = useCallback(
        async (isRefresh = false) => {
            if (!id) return;
            const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
            const now = Date.now();
            if (!isRefresh && lastFetchRef.current && now - lastFetchRef.current < 120000) return;

            try {
                if (!hasRenderedRef.current) {
                    const cachedData = await AsyncStorage.getItem(cacheKey);
                    if (cachedData) {
                        const parsed = JSON.parse(cachedData);
                        if (parsed.inv) {
                            setInv(parsed.inv);
                            setActivities(parsed.activities || []);
                            hasRenderedRef.current = true;
                            setLoading(false);
                            fadeAnim.setValue(1);
                        }
                    }
                }

                // Phase 1: Render inventory immediately; activities + authority + matches complete non-blocking
                const nextErrors: Record<string, string | null> = {};
                const actPromise = Promise.allSettled([
                    typeof getUnifiedTimeline === "function"
                        ? getUnifiedTimeline("inventory", String(id))
                        : Promise.resolve(null),
                    getActivities({
                        entityId: id,
                        origin: "All",
                        includeCommunications: "true",
                        sortBy: "createdAt",
                        sortOrder: -1,
                        limit: 50,
                    }),
                ]).then(([timelineR, actListR]) => {
                    const timelineItems =
                        timelineR.status === "fulfilled" && Array.isArray(timelineR.value?.data)
                            ? timelineR.value.data
                            : timelineR.status === "fulfilled" && Array.isArray(timelineR.value)
                            ? timelineR.value
                            : [];
                    const actListItems =
                        actListR.status === "fulfilled" && Array.isArray(actListR.value?.data)
                            ? actListR.value.data
                            : actListR.status === "fulfilled" && Array.isArray(actListR.value)
                            ? actListR.value
                            : [];
                    if (timelineR.status === "rejected" && actListR.status === "rejected") {
                        nextErrors.activities = actListR.reason?.message || "Failed to load activities";
                    }
                    const byId = new Map<string, any>();
                    for (const item of [...timelineItems, ...actListItems]) {
                        if (!item) continue;
                        const k = String(item._id || item.id || `${item.type}-${item.timestamp || item.createdAt}-${item.title || item.subject}`);
                        if (!byId.has(k)) {
                            byId.set(k, item);
                        }
                    }
                    return Array.from(byId.values()).sort((a, b) => {
                        const ta = new Date(a.timestamp || a.performedAt || a.createdAt || a.dueDate || 0).getTime();
                        const tb = new Date(b.timestamp || b.performedAt || b.createdAt || b.dueDate || 0).getTime();
                        return tb - ta;
                    });
                });
                Promise.allSettled([
                    api.get(`/authority/links/${encodeURIComponent(String(id))}`),
                    api.get(`/inventory/match`, { params: { inventoryId: id } }),
                ]).then(([authR, matchR]) => {
                    if (authR.status === "fulfilled" && authR.value?.data) {
                        const links = authR.value.data?.data || authR.value.data?.links || [];
                        if (Array.isArray(links)) setAuthorityLinks(links);
                    } else if (authR.status === "rejected") {
                        nextErrors.authority = authR.reason?.message || "Failed to load authority records";
                    }
                    if (matchR.status === "fulfilled" && matchR.value?.data) {
                        const mList = matchR.value.data?.data || matchR.value.data?.leads || [];
                        if (Array.isArray(mList)) setMatchedLeads(mList);
                    } else if (matchR.status === "rejected") {
                        nextErrors.matches = matchR.reason?.message || "Failed to load matching buyer leads";
                    }
                    setTabErrors((prev) => ({ ...prev, ...nextErrors }));
                });

                const invRes = await api.get(`/inventory/${id}`);
                const currentInv = invRes.data?.data ?? invRes.data;
                if (currentInv) {
                    setInv(currentInv);
                    if (!hasRenderedRef.current) {
                        hasRenderedRef.current = true;
                        setLoading(false);
                        Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                    }
                }

                const actRes = await actPromise;
                const currentActivities = Array.isArray(actRes) ? actRes : [];

                setActivities(currentActivities);
                lastFetchRef.current = Date.now();

                if (currentInv) {
                    writeDetailSnapshot("inventory", String(id), {
                        inv: currentInv,
                        activities: currentActivities,
                        timestamp: Date.now(),
                    }).catch((e) => console.warn("Cache save error:", e));
                }

                if (!hasRenderedRef.current) {
                    hasRenderedRef.current = true;
                    Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                }
            } catch (error) {
                console.error("Inventory Detail Fetch error:", error);
            } finally {
                setLoading(false);
            }
        },
        [id, fadeAnim]
    );

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
    );

    useEffect(() => {
        const handleSync = (detail?: any) => {
            const targetId = detail?.entityId || detail?.id;
            if (!targetId || String(targetId) === String(id)) {
                lastFetchRef.current = 0;
                fetchData(true);
            }
        };
        const sub1 = DeviceEventEmitter.addListener(SyncEvents.INVENTORY_UPDATED, handleSync);
        const sub2 = DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync);
        const sub3 = DeviceEventEmitter.addListener(SyncEvents.NOTE_ADDED, handleSync);
        return () => {
            sub1.remove();
            sub2.remove();
            sub3.remove();
        };
    }, [id, fetchData]);

    useFocusEffect(
        useCallback(() => {
            if (hasFocusedOnceRef.current) {
                refreshDocuments();
            } else {
                hasFocusedOnceRef.current = true;
            }
        }, [refreshDocuments])
    );

    if (loading && !_unitNo) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.primary} />
            </View>
        );
    }
    if (!inv && !_unitNo) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.textLight }]}>Unit not found</Text>
            </View>
        );
    }

    const resolvedStatus = resolveStatus(inv?.status || _status);
    const stageLabel = INACTIVE_STATUSES.includes(resolvedStatus) ? "InActive" : "Active";
    const stageColor = stageLabel === "Active" ? "#10B981" : "#F59E0B";
    const unitNo = lv(inv?.unitNumber || inv?.unitNo || _unitNo, getLookupValue);
    const unitType = lv(inv?.unitType, getLookupValue);
    const projectName = lv(inv?.projectName || inv?.area || _projectName || "Unknown Project", getLookupValue);
    const block = lv(inv?.block, getLookupValue);

    const primaryOwner = inv?.owners?.[0];
    const ownerName = primaryOwner?.name || primaryOwner?.fullName || inv?.ownerName || "";
    const ownerPhone = primaryOwner?.phones?.[0]?.number || inv?.ownerPhone || "";
    const ownerEmail = primaryOwner?.emails?.[0]?.address || "";
    const cleanPhone = String(ownerPhone).replace(/\D/g, "");

    const heroLocation = [
        lv(inv?.address?.city || inv?.city, getLookupValue),
        lv(inv?.address?.locality || inv?.sector || inv?.locArea, getLookupValue),
    ]
        .filter((v) => v && v !== "—")
        .join(", ");

    const priceVal = typeof inv?.price === "object" ? inv?.price?.value : inv?.price;
    const currency = typeof inv?.price === "object" ? inv?.price?.currency : "INR";
    const formattedDemand = priceVal
        ? `${currency === "INR" ? "₹" : currency}${Number(priceVal).toLocaleString("en-IN")}`
        : "—";
    const resolvedSizeLabel = getSizeLabel(inv, getLookupValue) || "—";
    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Inventory",
                entityName: unitNo,
                actType: act.type,
                mobile: ownerPhone || undefined,
            },
        });
    };

    const heroStageSummary = [
        projectName !== "—" ? projectName : "",
        block !== "—" ? block : "",
    ]
        .filter(Boolean)
        .join(" • ");

    const heroActions: HeroActionItem[] = [
        {
            key: "call",
            label: "Call",
            icon: "call-outline",
            color: "#22C55E",
            onPress: () =>
                ownerPhone
                    ? trackCall(cleanPhone, id as string, "Inventory", ownerName || "Inventory Owner")
                    : Alert.alert("No Phone", "Owner contact number not available"),
        },
        {
            key: "whatsapp",
            label: "WhatsApp",
            icon: "logo-whatsapp",
            color: "#25D366",
            onPress: () =>
                ownerPhone
                    ? Linking.openURL(`https://wa.me/${cleanPhone}`)
                    : handleWhatsAppShare(),
        },
        {
            key: "sms",
            label: "SMS",
            icon: "chatbubble-outline",
            color: "#FBBF24",
            onPress: () =>
                ownerPhone
                    ? Linking.openURL(`sms:${cleanPhone}`)
                    : Alert.alert("No Phone", "Owner contact number not available"),
        },
        {
            key: "email",
            label: "Email",
            icon: "mail-outline",
            color: "#38BDF8",
            onPress: () =>
                ownerEmail
                    ? Linking.openURL(`mailto:${ownerEmail}`)
                    : Alert.alert("No Email", "Owner email address not available"),
        },
        {
            key: "share",
            label: "Share",
            icon: "share-social-outline",
            color: "#A78BFA",
            onPress: handleSystemShare,
        },
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Inventory Details"
                onBack={() =>
                    router.canGoBack() ? router.back() : router.replace("/(tabs)/inventory")
                }
                onEdit={() => router.push(`/add-inventory?id=${id}`)}
                name={unitNo}
                code={unitType !== "—" ? unitType : undefined}
                badgeLabel={resolvedStatus && resolvedStatus !== "—" ? resolvedStatus : stageLabel}
                badgeColor={stageColor}
                stageLabel={heroStageSummary || stageLabel}
                stageDotColor={stageColor}
                onStagePress={() => onTabPress(TABS.indexOf("Details"))}
                phonesText={
                    ownerPhone
                        ? ownerName
                            ? `${ownerName} · ${ownerPhone}`
                            : ownerPhone
                        : ownerName || undefined
                }
                onPhonePress={() =>
                    ownerPhone
                        ? trackCall(cleanPhone, id as string, "Inventory", ownerName || "Inventory Owner")
                        : Alert.alert("No Phone", "Owner contact number not available")
                }
                emailsText={ownerEmail || undefined}
                onEmailPress={() =>
                    ownerEmail
                        ? Linking.openURL(`mailto:${ownerEmail}`)
                        : Alert.alert("No Email", "Owner email address not available")
                }
                addressText={heroLocation || undefined}
                actions={heroActions}
                lastActivityText={formatHeroDateTime(lastActTime)}
                tabs={TABS}
                activeTab={activeTab}
                onTabPress={onTabPress}
                tabScrollViewRef={tabScrollViewRef}
            />

            {/* Horizontal Swipeable Content */}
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
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Inventory`)}
                    />
                </View>

                {/* 1. Details */}
                <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <UnitSpecificationsSection item={inv} />

                        <BuiltupDetailsSection
                            item={inv}
                            onEdit={() => router.push(`/add-builtup-details?id=${id}&type=Inventory`)}
                        />

                        {(inv?.builtUpArea || inv?.carpetArea) ? (
                            <DetailCard>
                                <DetailSectionHeader
                                    title="Area Breakdown"
                                    icon="resize-outline"
                                    color="#8B5CF6"
                                />
                                <DetailInfoRow
                                    label="Built-up Area"
                                    value={formatSize(inv?.builtUpArea, "Sq.Ft.", getLookupValue)}
                                    icon="business-outline"
                                    iconColor="#8B5CF6"
                                />
                                <DetailInfoRow
                                    label="Carpet Area"
                                    value={formatSize(inv?.carpetArea, "Sq.Ft.", getLookupValue)}
                                    icon="grid-outline"
                                    iconColor="#2563EB"
                                />
                            </DetailCard>
                        ) : null}

                        <DetailCard>
                            <DetailSectionHeader
                                title="Assignment & Teams"
                                icon="people-outline"
                                color="#0891B2"
                            />
                            <DetailInfoRow
                                label="Assigned To"
                                value={lv(inv?.assignedTo, getLookupValue, findUser, findTeam)}
                                icon="person-circle-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Team(s)"
                                value={
                                    Array.isArray(inv?.teams) && inv.teams.length > 0
                                        ? lv(inv.teams, getLookupValue)
                                        : lv(inv?.team, getLookupValue)
                                }
                                icon="people-outline"
                                iconColor="#8B5CF6"
                            />
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 2. Location */}
                <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <LocationIntelligenceSection
                            item={inv}
                            onEditLocation={() => router.push(`/add-inventory?id=${id}&step=2`)}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Authority */}
                <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabContent} error={tabErrors.authority} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <AuthorityVerificationSection
                            inventory={inv}
                            onRefresh={() => fetchData(true)}
                            onManageOwners={() => router.push(`/manage-owners?id=${id}&type=Inventory`)}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Owner */}
                <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Current Owners"
                                icon="person-circle-outline"
                                color="#2563EB"
                                count={
                                    (Array.isArray(inv?.owners) ? inv.owners.length : 0) +
                                    (Array.isArray(inv?.associates) && inv.associates.length > 0
                                        ? inv.associates.length
                                        : inv?.associatedContact
                                        ? 1
                                        : 0)
                                }
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() => router.push(`/manage-owners?id=${id}`)}
                                        style={styles.headerAddPill}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Manage</Text>
                                    </TouchableOpacity>
                                }
                            />
                            <OwnershipListContent
                                owners={Array.isArray(inv?.owners) ? inv.owners : []}
                                associates={Array.isArray(inv?.associates) ? inv.associates : []}
                                fallbackOwnerName={inv?.ownerName}
                                fallbackOwnerPhone={inv?.ownerPhone}
                                fallbackAssociateName={inv?.associatedContact}
                                fallbackAssociatePhone={inv?.associatedPhone}
                                getLookupValue={getLookupValue}
                                onPressContact={(contactId) =>
                                    router.push(`/contact-detail?id=${contactId}`)
                                }
                                onCallPhone={(phone, contactName) =>
                                    trackCall(phone, id as string, "Inventory", contactName)
                                }
                                emptyMessage="No owners assigned."
                            />
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 4. History */}
                <LazyDetailTab active={shouldRenderTab(5)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Ownership History"
                                icon="time-outline"
                                color="#10B981"
                                count={
                                    filterPreviousOwnerHistory(
                                        inv?.ownerHistory || [],
                                        Array.isArray(inv?.owners) ? inv.owners : [],
                                        getLookupValue
                                    ).length
                                }
                            />
                            <OwnershipHistoryList
                                ownerHistory={inv?.ownerHistory || []}
                                currentOwners={Array.isArray(inv?.owners) ? inv.owners : []}
                                getLookupValue={getLookupValue}
                                onCallPhone={(phone, contactName) =>
                                    trackCall(phone, id as string, "Inventory", contactName)
                                }
                                emptyMessage="No previous owner recorded."
                            />
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 5. Resources (Doc + Media) */}
                <LazyDetailTab active={shouldRenderTab(6)} width={appWidth} style={styles.tabContent}>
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
                                            router.push(
                                                `/add-document?id=${id}&type=Inventory&mode=document`
                                            )
                                        }
                                        style={styles.headerAddPill}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Add</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {!displayDocs || displayDocs.length === 0 ? (
                                <DetailEmptyBox
                                    icon="document-text-outline"
                                    message="No documents recorded."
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
                                            : doc.originalData?.documentType || doc.name;
                                    const resolvedDocType = lv(rawDocType, getLookupValue);
                                    const docType =
                                        resolvedDocType !== "—" ? resolvedDocType : doc.name || "Document";
                                    const docNo =
                                        doc.source === "phase11"
                                            ? meta?.documentNo || meta?.documentNumber
                                            : doc.originalData?.documentNo;
                                    const lifecycle = getDocumentLifecycleInfo(doc);
                                    const docTint = lifecycle.tintColor || "#2563EB";

                                    return (
                                        <View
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
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Document"}
                                                </Text>
                                                {(lifecycle.statusHint || docNo) && (
                                                    <Text
                                                        style={[
                                                            styles.docMeta,
                                                            {
                                                                color:
                                                                    lifecycle.tintColor ||
                                                                    theme.textSecondary,
                                                            },
                                                        ]}
                                                    >
                                                        {lifecycle.statusHint || docNo}
                                                    </Text>
                                                )}
                                            </View>
                                            <TouchableOpacity
                                                onPress={() => handleDocPreview(doc)}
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
                                            </TouchableOpacity>
                                        </View>
                                    );
                                })
                            )}
                        </DetailCard>

                        {/* Media Section */}
                        <DetailCard>
                            <DetailSectionHeader
                                title="Media Gallery"
                                icon="film-outline"
                                color="#8B5CF6"
                                count={displayMedia.length}
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() =>
                                            router.push(
                                                `/add-document?id=${id}&type=Inventory&mode=upload`
                                            )
                                        }
                                        style={styles.headerAddPill}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Upload</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {displayMedia.length === 0 ? (
                                <DetailEmptyBox icon="film-outline" message="No media uploaded." />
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
                                                        size={32}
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
                            {authorityLinks.length > 0 && (
                                <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.border }}>
                                    <Text style={{ fontSize: 11, fontWeight: "800", color: "#059669", marginBottom: 6 }}>AUTHORITY LEGAL VERIFICATION</Text>
                                    {authorityLinks.slice(0, 3).map((lnk: any, i: number) => (
                                        <DetailInfoRow
                                            key={lnk._id || i}
                                            label={lnk.authorityCode || lnk.authorityName || "Authority"}
                                            value={lnk.verificationStatus || lnk.status || "Linked"}
                                            icon="shield-checkmark-outline"
                                            iconColor="#059669"
                                        />
                                    ))}
                                </View>
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 6. Matching Buyers */}
                <LazyDetailTab active={shouldRenderTab(7)} width={appWidth} style={styles.tabContent} error={tabErrors.matches} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Matching Buyers & Leads"
                                icon="people-outline"
                                color="#2563EB"
                                count={matchedLeads.length}
                            />
                            {matchedLeads.length === 0 ? (
                                <DetailEmptyBox icon="sparkles-outline" message="No matching buyer leads found for this unit." />
                            ) : (
                                matchedLeads.map((m: any, i: number) => {
                                    const l = m.lead || m;
                                    const lName = [l.firstName, l.lastName].filter(Boolean).join(" ") || l.name || "Prospect";
                                    return (
                                        <TouchableOpacity
                                            key={l._id || i}
                                            style={[
                                                styles.partyCard,
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
                                            ]}
                                            onPress={() => l._id && router.push(`/lead-detail?id=${l._id}`)}
                                        >
                                            <View style={[styles.sectionIconBox, { backgroundColor: "#2563EB15" }]}>
                                                <Ionicons name="person" size={16} color="#2563EB" />
                                            </View>
                                            <View style={styles.matchLeft}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>{lName}</Text>
                                                <Text style={[styles.matchProject, { color: theme.textSecondary }]}>
                                                    {l.mobile || "No Phone"} {m.score ? `• ${m.score}% Match` : ""}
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

                {/* 8. Rental Mandate, 72h Heartbeat, Inspection & Leases */}
                <LazyDetailTab active={shouldRenderTab(8)} width={appWidth} style={styles.tabContent}>
                    <InventoryRentalTab
                        inventoryId={String(id || "")}
                        inventory={inv}
                        onRefresh={() => fetchData(true)}
                    />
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
                title="Inventory Quick Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity",
                        subtitle: "Record a site visit, call, or follow-up",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Inventory`),
                    },
                    {
                        key: "document",
                        label: "Add Document",
                        subtitle: "Upload registry, allotment, or legal PDF",
                        icon: "document-attach-outline",
                        color: "#10B981",
                        onPress: () =>
                            router.push(`/add-document?id=${id}&type=Inventory&mode=document`),
                    },
                    {
                        key: "media",
                        label: "Upload Media",
                        subtitle: "Add property photos or walkthrough videos",
                        icon: "cloud-upload-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-document?id=${id}&type=Inventory&mode=upload`),
                    },
                    {
                        key: "feedback",
                        label: "Feedback",
                        subtitle: "Log owner follow-up & send templates",
                        icon: "chatbox-ellipses-outline",
                        color: "#0EA5E9",
                        onPress: () => router.push(`/inventory-feedback?id=${id}`),
                    },
                    {
                        key: "whatsapp",
                        label: "Share via WhatsApp",
                        subtitle: "Send formatted unit summary cleanly",
                        icon: "logo-whatsapp",
                        color: "#25D366",
                        onPress: handleWhatsAppShare,
                    },
                    {
                        key: "edit",
                        label: "Edit Unit",
                        subtitle: "Update demand price, specs, or status",
                        icon: "create-outline",
                        color: "#F59E0B",
                        onPress: () => router.push(`/add-inventory?id=${id}`),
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

    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: { color: "#2563EB", fontSize: 12, fontWeight: "700" },

    partyCard: {
        padding: 14,
        borderRadius: 14,
        borderWidth: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginBottom: 10,
    },
    sectionIconBox: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 14.5, fontWeight: "800", marginBottom: 2 },
    matchProject: { fontSize: 12, fontWeight: "600" },
    navyMiniPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    navyMiniPillText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },

    timelineItem: { borderLeftWidth: 2, marginLeft: 10, paddingLeft: 20, paddingBottom: 22 },
    timelineDot: { width: 11, height: 11, borderRadius: 5.5, position: "absolute", left: -6.5, top: 2 },
    timelineBody: { marginTop: -2 },
    timelineDate: { fontSize: 11, fontWeight: "600" },
    timelineSubject: { fontSize: 14, fontWeight: "700", marginBottom: 2 },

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
    docInfo: { flex: 1 },
    docName: { fontSize: 13.5, fontWeight: "700" },
    docMeta: { fontSize: 11.5, marginTop: 2 },
    docActionPill: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },

    googleMapsBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 14,
        borderRadius: 14,
        marginTop: 4,
    },
    googleMapsBtnText: { color: "#fff", fontSize: 14, fontWeight: "800" },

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
