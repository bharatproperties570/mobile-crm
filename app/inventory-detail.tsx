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
} from "react-native";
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
import { getActivities } from "@/services/activities.service";
import { useLookup } from "@/context/LookupContext";
import { getSizeLabel, formatSize, formatPrice } from "@/utils/format.utils";
import { useCallTracking } from "@/context/CallTrackingContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import Toast from "react-native-toast-message";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import {
    DetailCard,
    DetailEmptyBox,
    DetailInfoRow,
    DetailSectionHeader,
} from "@/components/detail/DetailPrimitives";
import {
    filterPreviousOwnerHistory,
    OwnershipHistoryList,
    OwnershipListContent,
} from "@/components/detail/OwnershipSections";
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_inventory_detail_";

const TABS = ["Activities", "Details", "Location", "Owner", "History", "Documents", "Matches"];

function lv(field: unknown, getLookupValue?: (type: string, val: any) => string): string {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") {
        return "—";
    }
    if (Array.isArray(field)) {
        return field.map((f) => lv(f, getLookupValue)).filter((v) => v !== "—").join(", ") || "—";
    }
    if (typeof field === "object" && field !== null) {
        const val =
            (field as any).lookup_value ||
            (field as any).fullName ||
            (field as any).name ||
            (field as any).label ||
            (field as any).value;
        if (val && typeof val !== "object") return String(val).trim();
    }
    const str = String(field).trim();
    if (/^[a-f0-9]{24}$/i.test(str) && getLookupValue) {
        const resolved = getLookupValue("Any", str);
        if (resolved && resolved !== str) return resolved;
    }
    return str && str !== "[object Object]" ? str : "—";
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
    const [inv, setInv] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [authorityLinks, setAuthorityLinks] = useState<any[]>([]);
    const [matchedLeads, setMatchedLeads] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState(0);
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
        if (typeof val === "object") return val.lookup_value || val.name || "";
        return getLookupValue("Status", val) || getLookupValue("InventoryStatus", val) || String(val);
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
        if (sizeArea !== "—") {
            text += `*Size/Area:* ${formatSize(inv?.sizeArea || inv?.size, "Sq.Ft.", getLookupValue)}\n`;
        }

        text += `\nPlease contact me for more details!`;
        return text;
    };

    const handleCopyDetails = async () => {
        const text = generateShareText();
        await Clipboard.setStringAsync(text);
        Toast.show({ type: "success", text1: "Details Copied", text2: "Property details copied to clipboard" });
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

    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;

    const fetchData = useCallback(
        async (isRefresh = false) => {
            if (!id) return;
            const cacheKey = `${CACHE_KEY_PREFIX}${id}`;
            const now = Date.now();
            if (!isRefresh && lastFetchRef.current && now - lastFetchRef.current < 120000) return;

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
                    getActivities({ entityId: id, limit: 20 }),
                ]);

                const currentInv = invRes.data?.data ?? invRes.data;
                const currentActivities = Array.isArray(actRes?.data)
                    ? actRes.data
                    : Array.isArray(actRes)
                    ? actRes
                    : [];

                setInv(currentInv);
                setActivities(currentActivities);
                lastFetchRef.current = Date.now();

                Promise.allSettled([
                    api.get(`/authority-verification/links/${encodeURIComponent(String(id))}`).catch(() => null),
                    api.get(`/inventory/match`, { params: { inventoryId: id } }).catch(() => null),
                ]).then(([authR, matchR]) => {
                    if (authR.status === "fulfilled" && authR.value?.data) {
                        const links = authR.value.data?.data || authR.value.data?.links || [];
                        if (Array.isArray(links)) setAuthorityLinks(links);
                    }
                    if (matchR.status === "fulfilled" && matchR.value?.data) {
                        const mList = matchR.value.data?.data || matchR.value.data?.leads || [];
                        if (Array.isArray(mList)) setMatchedLeads(mList);
                    }
                });

                AsyncStorage.setItem(
                    cacheKey,
                    JSON.stringify({
                        inv: currentInv,
                        activities: currentActivities,
                        timestamp: Date.now(),
                    })
                ).catch((e) => console.warn("Cache save error:", e));

                if (loading) {
                    Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
                }
            } catch (error) {
                console.error("Inventory Detail Fetch error:", error);
            } finally {
                setLoading(false);
            }
        },
        [id, loading, fadeAnim]
    );

    const onTabPress = (index: number) => {
        setActiveTab(index);
        contentScrollViewRef.current?.scrollTo({ x: index * appWidth, animated: true });
    };

    const onScroll = (event: any) => {
        const offsetX = event.nativeEvent.contentOffset.x;
        const index = Math.round(offsetX / appWidth);
        if (index !== activeTab && index >= 0 && index < TABS.length) {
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
        block !== "—" ? `Block ${block}` : "",
        inv?.intent ? lv(inv.intent, getLookupValue) : "",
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
            key: "copy",
            label: "Copy",
            icon: "copy-outline",
            color: "#CBD5E1",
            onPress: handleCopyDetails,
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
                onMomentumScrollEnd={onScroll}
                style={{ flex: 1 }}
            >
                {/* 0. Activities */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ActivityTimelineTab
                        activities={activities}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Inventory`)}
                    />
                </View>

                {/* 1. Details */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* Navy Highlight Strip matching Lead Details UI */}
                        <View style={styles.navySnapshotBanner}>
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>DEMAND</Text>
                                <Text style={[styles.navySnapValue, { color: "#60A5FA" }]} numberOfLines={1}>
                                    {formattedDemand}
                                </Text>
                            </View>
                            <View style={styles.navySnapDivider} />
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>SIZE</Text>
                                <Text style={styles.navySnapValue} numberOfLines={1}>
                                    {resolvedSizeLabel}
                                </Text>
                            </View>
                            <View style={styles.navySnapDivider} />
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>STATUS</Text>
                                <Text style={[styles.navySnapValue, { color: stageColor }]} numberOfLines={1}>
                                    {stageLabel}
                                </Text>
                            </View>
                        </View>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Pricing & Commercials"
                                icon="cash-outline"
                                color="#10B981"
                            />
                            <DetailInfoRow
                                label="Demand"
                                value={formattedDemand}
                                icon="cash-outline"
                                iconColor="#10B981"
                                accent
                            />
                            <DetailInfoRow
                                label="Maintenance"
                                value={lv(inv?.maintenance)}
                                icon="construct-outline"
                                iconColor="#D97706"
                            />
                            <DetailInfoRow
                                label="Ownership"
                                value={lv(inv?.ownership)}
                                icon="document-text-outline"
                                iconColor="#2563EB"
                            />
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Unit Configuration"
                                icon="cube-outline"
                                color="#2563EB"
                            />
                            <DetailInfoRow
                                label="Category"
                                value={lv(inv?.category)}
                                icon="list-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Sub-Category"
                                value={lv(inv?.subCategory)}
                                icon="layers-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Size Label"
                                value={resolvedSizeLabel}
                                icon="cube-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <DetailInfoRow
                                label="Facing"
                                value={lv(inv?.facing)}
                                icon="compass-outline"
                                iconColor="#0891B2"
                            />
                            <DetailInfoRow
                                label="Floor"
                                value={lv(inv?.floor)}
                                icon="layers-outline"
                                iconColor="#059669"
                            />
                            <DetailInfoRow
                                label="Road Width"
                                value={lv(inv?.roadWidth)}
                                icon="trail-sign-outline"
                                iconColor="#D97706"
                            />
                        </DetailCard>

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

                        <DetailCard>
                            <DetailSectionHeader
                                title="Assignment & Teams"
                                icon="people-outline"
                                color="#0891B2"
                            />
                            <DetailInfoRow
                                label="Assigned To"
                                value={lv(inv?.assignedTo)}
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
                            <DetailInfoRow
                                label="Intent"
                                value={lv(inv?.intent, getLookupValue)}
                                icon="flag-outline"
                                iconColor="#EC4899"
                            />
                        </DetailCard>
                    </ScrollView>
                </View>

                {/* 2. Location */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Property Location"
                                icon="location-outline"
                                color="#EF4444"
                                rightElement={
                                    <TouchableOpacity
                                        onPress={() => router.push(`/add-inventory?id=${id}&step=2`)}
                                        style={styles.headerAddPill}
                                    >
                                        <Ionicons name="create-outline" size={16} color="#2563EB" />
                                    </TouchableOpacity>
                                }
                            />
                            <DetailInfoRow
                                label="City"
                                value={lv(inv?.address?.city || inv?.city, getLookupValue)}
                                icon="business-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Sector/Locality"
                                value={lv(
                                    inv?.address?.locality || inv?.sector || inv?.locArea,
                                    getLookupValue
                                )}
                                icon="map-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Pin Code"
                                value={lv(inv?.address?.pincode || inv?.pincode, getLookupValue)}
                                icon="pin-outline"
                                iconColor="#D97706"
                            />
                            <DetailInfoRow
                                label="Address"
                                value={lv(inv?.address?.street || inv?.address?.hNo)}
                                icon="location-outline"
                                iconColor="#EF4444"
                            />
                        </DetailCard>

                        {(inv?.latitude || inv?.address?.lat) && (
                            <TouchableOpacity
                                style={[styles.googleMapsBtn, { backgroundColor: "#0B1E3D" }]}
                                onPress={() => {
                                    const lat = inv?.latitude || inv?.address?.lat;
                                    const lng = inv?.longitude || inv?.address?.lng;
                                    Linking.openURL(`geo:${lat},${lng}?q=${lat},${lng}(${unitNo})`);
                                }}
                            >
                                <Ionicons name="map" size={18} color="#60A5FA" />
                                <Text style={styles.googleMapsBtnText}>Open in Google Maps</Text>
                            </TouchableOpacity>
                        )}
                    </ScrollView>
                </View>

                {/* 3. Owner */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>

                {/* 4. History */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>

                {/* 5. Resources (Doc + Media) */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>

                {/* 6. Matching Buyers */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>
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

    navySnapshotBanner: {
        backgroundColor: "#0B1E3D",
        borderRadius: 16,
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 14,
    },
    navySnapCol: { flex: 1, alignItems: "center" },
    navySnapLabel: {
        fontSize: 9.5,
        fontWeight: "700",
        color: "#94A3B8",
        letterSpacing: 0.6,
        marginBottom: 4,
    },
    navySnapValue: { fontSize: 14, fontWeight: "800", color: "#FFFFFF" },
    navySnapDivider: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.14)" },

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
