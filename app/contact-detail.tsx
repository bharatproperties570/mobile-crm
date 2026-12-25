import { useCallback, useState, useRef } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Linking,
    Alert,
    Animated,
    Dimensions,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { useDocumentManager, NormalizedDocument } from "@/hooks/useDocumentManager";
import { getDocumentLifecycleInfo } from "@/utils/inventoryDocuments";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { getContactById, getContactRentalSummary } from "@/services/contacts.service";
import { getUnifiedTimeline } from "@/services/activities.service";
import { getInventoryByContact, getInventoryHistoryByContact } from "@/services/inventory.service";
import { getDeals } from "@/services/deals.service";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import AsyncStorage from "@react-native-async-storage/async-storage";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const CACHE_KEY_PREFIX = "@cache_contact_detail_";

const TABS = ["Activities", "Details", "Deals", "Inventory", "History", "Documents"];

function lv(
    field: unknown,
    typeHint = "Any",
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint, getLookupValue, findUser, findTeam, fallback: "—" });
}

function getContactScore(contact: any, activities: any[], isDark = false) {
    let score = 50;
    if (Array.isArray(activities) && activities.length > 5) score += 20;
    if (contact.phones?.length > 1) score += 10;
    if (contact.emails?.length > 0) score += 10;

    score = Math.min(score, 100);
    const color = score > 80 ? "#10B981" : score > 50 ? "#F59E0B" : "#EF4444";
    const bgOpacity = isDark ? "20" : "15";
    return { val: score, color, bg: color + bgOpacity };
}

function getContactInsight(contact: any, activities: any[]) {
    if (!Array.isArray(activities) || activities.length === 0) {
        return "First contact pending. Initiate a warm intro via WhatsApp.";
    }
    const lastActivity = activities[0];
    const refTime = lastActivity.timestamp || lastActivity.createdAt || lastActivity.dueDate;
    const daysSince = refTime ? Math.floor((Date.now() - new Date(refTime).getTime()) / 86400000) : 0;
    if (daysSince > 30) return "Stale contact. Reach out to stay relevant.";
    if (contact.tags?.includes("Hot")) return "High value contact. Prioritize all interactions.";
    return "Consistently active contact. Maintain professional rapport.";
}

function formatAddress(addr: any, getLookupValue: (type: string, val: any) => string): string {
    if (!addr || typeof addr !== "object") return "";
    const resolveAddrField = (type: string, val: any) => {
        const direct = lv(val);
        if (direct && direct !== "—" && !/^[a-f0-9]{24}$/i.test(direct)) return direct;
        const looked = getLookupValue(type, val);
        return looked && looked !== "—" ? looked : "";
    };
    return [
        addr.hNo || "",
        addr.street || "",
        addr.area || "",
        resolveAddrField("Location", addr.location),
        resolveAddrField("City", addr.city),
        resolveAddrField("State", addr.state),
        resolveAddrField("Country", addr.country),
        addr.pinCode || addr.pincode || "",
    ]
        .filter(Boolean)
        .join(", ");
}

function InfoRow({
    label,
    value,
    accent,
    icon,
}: {
    label: string;
    value: string;
    accent?: boolean;
    icon?: any;
}) {
    const { theme } = useTheme();
    if (!value || value === "—") return null;
    return (
        <View style={[styles.infoRow, { borderBottomColor: theme.border }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                {icon && <Ionicons name={icon} size={14} color={theme.textLight} />}
                <Text style={[styles.infoLabel, { color: theme.textLight }]}>{label}</Text>
            </View>
            <Text style={[styles.infoValue, { color: theme.text }, accent && { color: theme.primary }]}>
                {value}
            </Text>
        </View>
    );
}

export default function ContactDetailScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme, isDarkMode: isDark } = useTheme();
    const appWidth = useAppWidth();
    const { trackCall } = useCallTracking();
    const { getLookupValue } = useLookup();
    const { findUser, findTeam } = useUsers();
    const resolveField = (field: unknown, hint = "Any") => lv(field, hint, getLookupValue, findUser, findTeam);
    const [contact, setContact] = useState<any>(null);
    const [activities, setActivities] = useState<any[]>([]);
    const [ownedInventory, setOwnedInventory] = useState<any[]>([]);
    const [historyInventory, setHistoryInventory] = useState<any[]>([]);
    const [deals, setDeals] = useState<any[]>([]);
    const [rentalSummary, setRentalSummary] = useState<any>(null);
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

    const contactLegacyDocs = Array.isArray(contact?.documents) ? contact.documents : [];
    const invLegacyDocs = (ownedInventory || []).reduce((acc: any[], inv: any) => {
        const docs = (Array.isArray(inv.inventoryDocuments) ? inv.inventoryDocuments : []).map((d: any) => ({
            ...d,
            projectName: inv.projectName,
            block: inv.block,
            unitNumber: inv.unitNumber || inv.unitNo,
            isInventoryDoc: true,
        }));
        return [...acc, ...docs];
    }, []);
    const aggregatedLegacyDocs = [...contactLegacyDocs, ...invLegacyDocs];

    const { documents: phase11Docs, handlePreview: handleDocPreview, refreshDocuments } = useDocumentManager({
        entityType: "Contact",
        entityId: id as string,
        legacyDocuments: aggregatedLegacyDocs,
    });
    const hasFocusedDocsRef = useRef<boolean>(false);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState(0);
    const lastFetchRef = useRef<number>(0);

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
                        setContact(parsed.contact);
                        setActivities(parsed.activities || []);
                        setOwnedInventory(parsed.ownedInventory || []);
                        setHistoryInventory(parsed.historyInventory || []);
                        setDeals(parsed.deals || []);
                        setLoading(false);
                        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
                    }
                }

                const safeFetch = async (promise: Promise<any>, fallback: any, name: string) => {
                    try {
                        const res = await promise;
                        if (res?.records) return res.records;
                        if (res?.data) return res.data;
                        return res || fallback;
                    } catch (err: any) {
                        console.warn(`[ContactDetail] Fetch failed for ${name}:`, err.message, err.response?.status);
                        return fallback;
                    }
                };

                const contactTask = getContactById(id as string).then((res) => res?.data ?? res);
                const timelineTask = getUnifiedTimeline("contact", id as string).then((res) =>
                    Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []
                );

                const [currentContact, currentActivities] = await Promise.all([
                    contactTask.catch((e) => {
                        console.error("Contact fetch failed:", e.message);
                        return null;
                    }),
                    timelineTask.catch((e) => {
                        console.error("Timeline fetch failed:", e.message);
                        return [];
                    }),
                ]);
                if (typeof getContactRentalSummary === "function") {
                    getContactRentalSummary(id as string)
                        .then((rRes) => setRentalSummary(rRes?.data || rRes))
                        .catch(() => {});
                }

                if (currentContact) {
                    setContact(currentContact);
                }
                setActivities(currentActivities);

                const [currentInventory, currentHistory, currentDeals] = await Promise.all([
                    safeFetch(getInventoryByContact(id as string), [], "Inventory"),
                    safeFetch(getInventoryHistoryByContact(id as string), [], "History"),
                    safeFetch(getDeals({ contactId: id as string }), [], "Deals"),
                ]);

                setOwnedInventory(currentInventory);
                setHistoryInventory(currentHistory);
                setDeals(currentDeals);
                lastFetchRef.current = Date.now();

                AsyncStorage.setItem(
                    cacheKey,
                    JSON.stringify({
                        contact: currentContact || contact,
                        activities: currentActivities,
                        ownedInventory: currentInventory,
                        historyInventory: currentHistory,
                        deals: currentDeals,
                        timestamp: Date.now(),
                    })
                ).catch((e) => console.warn("Cache save error:", e));

                if (loading) {
                    Animated.timing(fadeAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start();
                }
            } catch (error: any) {
                console.error("Contact Detail Fetch error:", error.message, error.response?.status);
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
            if (hasFocusedDocsRef.current) {
                refreshDocuments();
            } else {
                hasFocusedDocsRef.current = true;
            }
        }, [refreshDocuments])
    );

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.primary} />
            </View>
        );
    }
    if (!contact) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.textLight }]}>Contact not found</Text>
            </View>
        );
    }

    const firstName = contact.name ?? "";
    const lastName = contact.surname ?? "";
    const baseFullName = [firstName, lastName].filter(Boolean).join(" ") || contact.fullName || "Unknown";
    const rawContactTitle = getLookupValue("Title", contact.title);
    const contactTitlePrefix = rawContactTitle && rawContactTitle !== "—" ? rawContactTitle.trim() : "";
    const fullName =
        contactTitlePrefix && !baseFullName.toLowerCase().startsWith(contactTitlePrefix.toLowerCase())
            ? `${contactTitlePrefix} ${baseFullName}`.trim()
            : baseFullName;
    const phone = contact.phones?.[0]?.number ?? contact.mobile ?? "";
    const email = contact.emails?.[0]?.address ?? contact.email ?? "";
    const allPhones = [
        ...(Array.isArray(contact.phones) ? contact.phones.map((p: any) => p?.number ?? p) : []),
        contact.mobile,
    ]
        .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
        .join(", ");
    const allEmails = [
        ...(Array.isArray(contact.emails) ? contact.emails.map((e: any) => e?.address ?? e) : []),
        contact.email,
    ]
        .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
        .join(", ");

    const personalAddrText = formatAddress(contact.personalAddress, getLookupValue);
    const correspondenceAddrText = formatAddress(contact.correspondenceAddress, getLookupValue);
    const heroAddress = personalAddrText || correspondenceAddrText;

    const score = getContactScore(contact, activities, isDark);
    const relationLabel = resolveField(contact.status, "Status") !== "—" ? resolveField(contact.status, "Status") : "Contact";
    const isHot = Array.isArray(contact.tags) && contact.tags.includes("Hot");
    const heroBadgeLabel = isHot ? "Hot" : relationLabel;
    const heroBadgeColor = isHot ? "#DC2626" : "#2563EB";

    const heroActions: HeroActionItem[] = [
        {
            key: "call",
            label: "Call",
            icon: "call-outline",
            color: "#22C55E",
            onPress: () =>
                phone
                    ? trackCall(phone, id!, "Contact", fullName)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "whatsapp",
            label: "WhatsApp",
            icon: "logo-whatsapp",
            color: "#25D366",
            onPress: () =>
                phone
                    ? Linking.openURL(`https://wa.me/${phone.replace(/\D/g, "")}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "email",
            label: "Email",
            icon: "mail-outline",
            color: "#38BDF8",
            onPress: () =>
                email
                    ? Linking.openURL(`mailto:${email}`)
                    : Alert.alert("No Email", "Email address not available"),
        },
        {
            key: "sms",
            label: "SMS",
            icon: "chatbubble-outline",
            color: "#FBBF24",
            onPress: () =>
                phone
                    ? Linking.openURL(`sms:${phone.replace(/\D/g, "")}`)
                    : Alert.alert("No Phone", "Contact number not available"),
        },
        {
            key: "activity",
            label: "Activity",
            icon: "calendar-outline",
            color: "#A78BFA",
            onPress: () => router.push(`/add-activity?id=${id}&type=Contact`),
        },
    ];

    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Contact",
                entityName: fullName,
                actType: act.type,
            },
        });
    };

    const assignedToName =
        resolveField(contact.assignment?.assignedTo, "Any") !== "—"
            ? resolveField(contact.assignment?.assignedTo, "Any")
            : resolveField(contact.assignedTo, "Any") !== "—"
            ? resolveField(contact.assignedTo, "Any")
            : resolveField(contact.owner, "Any") !== "—"
            ? resolveField(contact.owner, "Any")
            : "Unassigned";
    const teamLabel = resolveField(contact.teams?.length ? contact.teams : (contact.team || contact.assignment?.team), "Any");
    const visibilityValue = String(contact.visibleTo || contact.assignment?.visibleTo || "Everyone");
    const sourceLabel = resolveField(contact.source, "Source");
    const subSourceLabel = resolveField(contact.subSource, "Sub-Source") !== "—"
        ? resolveField(contact.subSource, "Sub-Source")
        : resolveField(contact.contactDetails?.subSource, "Sub-Source");

    const noteTimestamp = contact.updatedAt || contact.createdAt;
    const profileNotes = [
        {
            label: "Profile Notes",
            text: String(contact.description || ""),
            createdAt: noteTimestamp,
            actor: assignedToName !== "Unassigned" ? assignedToName : "Profile Note",
        },
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Contact Details"
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/contacts"))}
                onEdit={() => router.push(`/add-contact?id=${id}`)}
                name={fullName}
                code={`#${String(id).slice(-6).toUpperCase()}`}
                badgeLabel={heroBadgeLabel}
                badgeColor={heroBadgeColor}
                scoreValue={score.val}
                scoreColor={score.color}
                phonesText={allPhones}
                onPhonePress={() =>
                    phone
                        ? trackCall(phone, id!, "Contact", fullName)
                        : Alert.alert("No Phone", "Contact number not available")
                }
                emailsText={allEmails}
                onEmailPress={() =>
                    email
                        ? Linking.openURL(`mailto:${email}`)
                        : Alert.alert("No Email", "Email address not available")
                }
                addressText={heroAddress}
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
                        profileNotes={profileNotes}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Contact`)}
                    />
                </View>

                {/* 1. Details */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* AI Insight Card */}
                        <View
                            style={[
                                styles.insightCard,
                                {
                                    backgroundColor: theme.primary + (isDark ? "15" : "08"),
                                    borderColor: theme.primary + "25",
                                },
                            ]}
                        >
                            <View style={[styles.insightIconBox, { backgroundColor: theme.primary + "20" }]}>
                                <Ionicons name="sparkles-outline" size={16} color={theme.primary} />
                            </View>
                            <Text style={[styles.insightText, { color: theme.text }]}>
                                {getContactInsight(contact, activities)}
                            </Text>
                        </View>

                        {/* Relation, Attribution & Assignment (Preserved from old header) */}
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>
                                Relation, Source & Assignment
                            </Text>
                            <InfoRow label="Relation / Status" value={relationLabel} icon="people-circle-outline" accent />
                            <InfoRow
                                label="Source"
                                value={
                                    sourceLabel && sourceLabel !== "—"
                                        ? `${sourceLabel}${subSourceLabel && subSourceLabel !== "—" ? ` • ${subSourceLabel}` : ""}`
                                        : "Direct"
                                }
                                icon="megaphone-outline"
                            />
                            <InfoRow label="Campaign" value={getLookupValue("Campaign", contact.campaign)} icon="flag-outline" />
                            <InfoRow label="Assigned To" value={assignedToName} icon="person-circle-outline" />
                            <InfoRow
                                label="Team"
                                value={teamLabel && teamLabel !== "—" ? teamLabel : "Standard Team"}
                                icon="people-outline"
                            />
                            <InfoRow label="Visibility" value={visibilityValue} icon="eye-outline" />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Communication Details</Text>
                            {contact.phones?.map((p: any, i: number) => (
                                <InfoRow
                                    key={`p-${i}`}
                                    label={i === 0 ? "Primary Mobile" : `Phone ${i + 1}`}
                                    value={p.number}
                                    icon="call-outline"
                                    accent
                                />
                            ))}
                            {contact.emails?.map((e: any, i: number) => (
                                <InfoRow
                                    key={`e-${i}`}
                                    label={i === 0 ? "Primary Email" : `Email ${i + 1}`}
                                    value={e.address}
                                    icon="mail-outline"
                                />
                            ))}
                        </View>

                        {(personalAddrText || correspondenceAddrText) && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Addresses</Text>
                                {personalAddrText ? (
                                    <View style={{ marginBottom: correspondenceAddrText ? 12 : 0 }}>
                                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.textLight, marginBottom: 4 }}>
                                            PERSONAL ADDRESS
                                        </Text>
                                        <Text style={{ fontSize: 13, color: theme.text, lineHeight: 19 }}>
                                            {personalAddrText}
                                        </Text>
                                    </View>
                                ) : null}
                                {correspondenceAddrText ? (
                                    <View>
                                        <Text style={{ fontSize: 11, fontWeight: "700", color: theme.textLight, marginBottom: 4 }}>
                                            CORRESPONDENCE ADDRESS
                                        </Text>
                                        <Text style={{ fontSize: 13, color: theme.text, lineHeight: 19 }}>
                                            {correspondenceAddrText}
                                        </Text>
                                    </View>
                                ) : null}
                            </View>
                        )}

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Professional Details</Text>
                            <InfoRow label="Company" value={contact.company} icon="business-outline" />
                            <InfoRow label="Work Office" value={contact.workOffice} icon="location-outline" />
                            <InfoRow
                                label="Profession"
                                value={getLookupValue("ProfessionalCategory", contact.professionCategory)}
                                icon="briefcase-outline"
                            />
                            <InfoRow
                                label="Specialization"
                                value={getLookupValue("ProfessionalSubCategory", contact.professionSubCategory)}
                                icon="ribbon-outline"
                            />
                            <InfoRow
                                label="Designation"
                                value={getLookupValue("ProfessionalDesignation", contact.designation)}
                                icon="medal-outline"
                            />
                        </View>

                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Personal & Management</Text>
                            <InfoRow label="Father's Name" value={contact.fatherName} icon="people-outline" />
                            <InfoRow label="Gender" value={contact.gender} icon="person-outline" />
                            <InfoRow label="Marital Status" value={contact.maritalStatus} icon="heart-outline" />
                            <InfoRow
                                label="Date of Birth"
                                value={contact.birthDate ? new Date(contact.birthDate).toLocaleDateString() : ""}
                                icon="calendar-outline"
                            />
                            <InfoRow
                                label="Anniversary"
                                value={contact.anniversaryDate ? new Date(contact.anniversaryDate).toLocaleDateString() : ""}
                                icon="heart-circle-outline"
                            />
                            <InfoRow
                                label="Owner"
                                value={resolveField(contact.owner, "Any")}
                                icon="shield-checkmark-outline"
                            />
                            <InfoRow
                                label="Assigned To"
                                value={assignedToName}
                                icon="person-circle-outline"
                            />
                            <InfoRow
                                label="Created On"
                                value={contact.createdAt ? new Date(contact.createdAt).toLocaleDateString() : ""}
                                icon="calendar-outline"
                            />
                            {contact.description ? (
                                <View
                                    style={{
                                        marginTop: 12,
                                        padding: 12,
                                        borderRadius: 12,
                                        backgroundColor: theme.border + "20",
                                        borderLeftWidth: 3,
                                        borderLeftColor: theme.primary,
                                    }}
                                >
                                    <Text style={{ fontSize: 13, color: theme.text, lineHeight: 20, fontStyle: "italic" }}>
                                        {contact.description}
                                    </Text>
                                </View>
                            ) : null}
                            {contact.tags && contact.tags.length > 0 && (
                                <View style={styles.tagRow}>
                                    {contact.tags.map((tag: any, i: number) => (
                                        <View key={i} style={[styles.tag, { backgroundColor: theme.primary + "15" }]}>
                                            <Text style={[styles.tagText, { color: theme.primary }]}>{tag}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>

                        {Array.isArray(contact.educations) && contact.educations.length > 0 && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Education</Text>
                                {contact.educations.map((ed: any, i: number) => (
                                    <View key={i} style={{ marginBottom: i < contact.educations.length - 1 ? 12 : 0 }}>
                                        <InfoRow label="Education" value={resolveField(ed.education, "Education-Level")} icon="school-outline" />
                                        <InfoRow label="Degree" value={resolveField(ed.degree, "Degree")} icon="ribbon-outline" />
                                        <InfoRow label="School" value={ed.school} icon="location-outline" />
                                    </View>
                                ))}
                            </View>
                        )}

                        {(contact.loans?.length > 0 || contact.incomes?.length > 0) && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Financial Details</Text>
                                {contact.loans?.map((ln: any, i: number) => (
                                    <InfoRow
                                        key={`loan-${i}`}
                                        label={`${resolveField(ln.loanType, "LoanType")} Loan`}
                                        value={`₹${ln.loanAmount} (${resolveField(ln.bank, "Bank")})`}
                                        icon="cash-outline"
                                    />
                                ))}
                                {contact.incomes?.map((inc: any, i: number) => (
                                    <InfoRow
                                        key={`inc-${i}`}
                                        label={resolveField(inc.incomeType, "Income-Source")}
                                        value={`₹${inc.amount}`}
                                        icon="wallet-outline"
                                    />
                                ))}
                            </View>
                        )}

                        {rentalSummary && (
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Rental Portfolio</Text>
                                <InfoRow label="Active Mandates" value={String(rentalSummary.mandatesCount ?? rentalSummary.mandates?.length ?? 0)} icon="document-lock-outline" />
                                <InfoRow label="Active Tenancies" value={String(rentalSummary.tenanciesCount ?? rentalSummary.tenancies?.length ?? 0)} icon="key-outline" />
                                <InfoRow label="Pending Settlements" value={`₹${Number(rentalSummary.pendingSettlementAmount || 0).toLocaleString("en-IN")}`} icon="wallet-outline" />
                            </View>
                        )}
                    </ScrollView>
                </View>

                {/* 2. Deals */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>
                                    Associated Pipeline Deals
                                </Text>
                                <TouchableOpacity onPress={() => router.push(`/add-deal?contactId=${id}`)}>
                                    <Text style={{ color: theme.primary, fontWeight: "700" }}>+ New Deal</Text>
                                </TouchableOpacity>
                            </View>
                            {Array.isArray(deals) && deals.length === 0 ? (
                                <Text style={styles.emptyText}>No active or past deals found for this contact.</Text>
                            ) : (
                                Array.isArray(deals) &&
                                deals.map((deal, i) => (
                                    <TouchableOpacity
                                        key={i}
                                        style={[styles.matchItem, { borderBottomColor: theme.border }]}
                                        onPress={() => router.push(`/deal-detail?id=${deal._id}`)}
                                    >
                                        <View style={styles.matchLeft}>
                                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>
                                                    {deal.dealId || "Deal"}
                                                </Text>
                                                <View
                                                    style={[
                                                        styles.relationBadge,
                                                        { backgroundColor: theme.primary + "10" },
                                                    ]}
                                                >
                                                    <Text
                                                        style={{ fontSize: 9, color: theme.primary, fontWeight: "800" }}
                                                    >
                                                        {String(resolveField(deal.stage, "Stage")).toUpperCase()}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.matchProject, { color: theme.textLight }]}>
                                                {deal.projectName}
                                                {deal.unitNo ? ` • ${deal.unitNo}` : ""}
                                                {deal.block ? ` • ${deal.block}` : ""}
                                            </Text>
                                        </View>
                                        <View style={styles.matchRight}>
                                            <Text style={{ fontSize: 17, fontWeight: "900", color: theme.text }}>
                                                ₹{(deal.price || deal.amount || 0).toLocaleString()}
                                            </Text>
                                            <Text style={{ fontSize: 9, color: theme.textLight }}>
                                                {new Date(deal.createdAt).toLocaleDateString()}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                ))
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 6. Inventory */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Owned / Associated Units</Text>
                            {Array.isArray(ownedInventory) && ownedInventory.length === 0 ? (
                                <Text style={styles.emptyText}>No inventory linked to this contact.</Text>
                            ) : (
                                Array.isArray(ownedInventory) &&
                                ownedInventory.map((inv, i) => (
                                    <TouchableOpacity
                                        key={i}
                                        style={[styles.matchItem, { borderBottomColor: theme.border }]}
                                        onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}
                                    >
                                        <View style={styles.matchLeft}>
                                            <Text style={[styles.matchUnit, { color: theme.text }]}>
                                                {inv.unitNumber || inv.unitNo}
                                            </Text>
                                            <Text style={[styles.matchProject, { color: theme.textLight }]}>
                                                {[resolveField(inv.projectName, "Any"), resolveField(inv.block, "Any")].filter(v => v && v !== "—").join(" • ") || "Property"}
                                            </Text>
                                        </View>
                                        <View style={styles.matchRight}>
                                            <View
                                                style={[
                                                    styles.relationBadge,
                                                    {
                                                        backgroundColor: isDark
                                                            ? "rgba(37, 99, 235, 0.15)"
                                                            : theme.primary + "10",
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={{
                                                        fontSize: 10,
                                                        color: isDark ? "#60A5FA" : theme.primary,
                                                        fontWeight: "700",
                                                    }}
                                                >
                                                    OWNER
                                                </Text>
                                            </View>
                                        </View>
                                    </TouchableOpacity>
                                ))
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 7. History */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.cardTitle, { color: theme.text }]}>Previous Ownership History</Text>
                            {Array.isArray(historyInventory) && historyInventory.length === 0 ? (
                                <Text style={styles.emptyText}>No previous ownership records found.</Text>
                            ) : (
                                Array.isArray(historyInventory) &&
                                historyInventory.map((inv, i) => {
                                    const histEntry = inv.ownerHistory?.find(
                                        (h: any) => h.contactId === id || h.contactMobile === phone
                                    );
                                    return (
                                        <TouchableOpacity
                                            key={i}
                                            style={[styles.matchItem, { borderBottomColor: theme.border }]}
                                            onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}
                                        >
                                            <View style={styles.matchLeft}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>
                                                    {inv.unitNumber || inv.unitNo}
                                                </Text>
                                                <Text style={[styles.matchProject, { color: theme.textLight }]}>
                                                    {[resolveField(inv.projectName, "Any"), resolveField(inv.block, "Any")].filter(v => v && v !== "—").join(" • ") || "Property"}
                                                </Text>
                                                {!!histEntry && (
                                                    <Text style={{ fontSize: 9, color: theme.textLight, marginTop: 2 }}>
                                                        Record: {histEntry.type} on{" "}
                                                        {new Date(histEntry.date).toLocaleDateString()}
                                                    </Text>
                                                )}
                                            </View>
                                            <View style={styles.matchRight}>
                                                <View
                                                    style={[
                                                        styles.relationBadge,
                                                        {
                                                            backgroundColor: isDark
                                                                ? "rgba(239, 68, 68, 0.15)"
                                                                : "#EF4444" + "10",
                                                        },
                                                    ]}
                                                >
                                                    <Text
                                                        style={{
                                                            fontSize: 10,
                                                            color: isDark ? "#F87171" : "#EF4444",
                                                            fontWeight: "700",
                                                        }}
                                                    >
                                                        HISTORICAL
                                                    </Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </View>
                    </ScrollView>
                </View>

                {/* 5. Docs (Preserving Phase 11 lifecycle rules + contact & owned-inventory legacy docs) */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 0 }]}>
                                    Contact Documents
                                </Text>
                                <TouchableOpacity onPress={() => router.push(`/add-document?id=${id}&type=Contact`)}>
                                    <Text style={{ color: theme.primary, fontWeight: "700" }}>+ Add</Text>
                                </TouchableOpacity>
                            </View>
                            {(() => {
                                if (!phase11Docs || phase11Docs.length === 0) {
                                    return (
                                        <Text style={styles.emptyText}>
                                            No documents uploaded for this contact or their properties.
                                        </Text>
                                    );
                                }

                                return phase11Docs.map((doc: NormalizedDocument, i: number) => {
                                    const meta =
                                        doc.source === "phase11" ? doc.originalData.metadata : doc.originalData;
                                    const isInventoryDoc =
                                        !!meta?.isInventoryDoc ||
                                        !!meta?.projectName ||
                                        doc.originalData.isInventoryDoc;
                                    const docType = resolveField(meta?.documentType, "Document-Type") !== "—"
                                        ? resolveField(meta?.documentType, "Document-Type")
                                        : resolveField(meta?.documentName, "Any") !== "—"
                                        ? resolveField(meta?.documentName, "Any")
                                        : doc.name;
                                    const docNo = meta?.documentNo || meta?.documentNumber;
                                    const category = resolveField(meta?.documentCategory, "Document-Category");
                                    const lifecycle = getDocumentLifecycleInfo(doc);

                                    return (
                                        <View key={doc.id || i} style={[styles.docItem, { borderBottomColor: theme.border }]}>
                                            <View
                                                style={[
                                                    styles.docIcon,
                                                    {
                                                        backgroundColor:
                                                            (lifecycle.tintColor || theme.primary) +
                                                            (isDark ? "25" : "15"),
                                                    },
                                                ]}
                                            >
                                                <Ionicons
                                                    name={
                                                        lifecycle.category !== "active"
                                                            ? lifecycle.iconName
                                                            : isInventoryDoc
                                                            ? "business"
                                                            : "document-text"
                                                    }
                                                    size={20}
                                                    color={lifecycle.tintColor || theme.primary}
                                                />
                                            </View>
                                            <View style={styles.docInfo}>
                                                <Text style={[styles.docName, { color: theme.text }]}>
                                                    {docType || "Unnamed Document"}
                                                </Text>
                                                <Text
                                                    style={[
                                                        styles.docMeta,
                                                        { color: lifecycle.tintColor || theme.textLight },
                                                    ]}
                                                >
                                                    {lifecycle.statusHint ? (
                                                        lifecycle.statusHint
                                                    ) : (
                                                        <>
                                                            {docNo ? `No: ${docNo}` : ""}
                                                            {category && category !== "—" ? ` • ${category}` : ""}
                                                            {isInventoryDoc && (
                                                                <Text style={{ color: theme.primary, fontWeight: "700" }}>
                                                                    {" "}
                                                                    • Property Doc
                                                                </Text>
                                                            )}
                                                        </>
                                                    )}
                                                </Text>
                                                {meta?.projectName && (
                                                    <Text style={[styles.docMeta, { color: theme.textLight }]}>
                                                        {meta.projectName} {meta.block ? `| ${meta.block}` : ""}{" "}
                                                        {meta.unitNumber ? `| Unit ${meta.unitNumber}` : ""}
                                                    </Text>
                                                )}
                                            </View>
                                            <TouchableOpacity onPress={() => handleDocPreview(doc)}>
                                                {lifecycle.badgeLabel ? (
                                                    <Text
                                                        style={{
                                                            fontSize: 10,
                                                            fontWeight: "700",
                                                            color: lifecycle.tintColor,
                                                        }}
                                                    >
                                                        {lifecycle.badgeLabel}
                                                    </Text>
                                                ) : (
                                                    <Ionicons name="eye-outline" size={20} color={theme.primary} />
                                                )}
                                            </TouchableOpacity>
                                        </View>
                                    );
                                });
                            })()}
                        </View>
                    </ScrollView>
                </View>
            </ScrollView>

            {/* Screenshot-Style Floating "+" Action Button */}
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
                title="Contact Quick Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity",
                        subtitle: "Record a call, meeting, or site visit",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Contact`),
                    },
                    {
                        key: "task",
                        label: "Add Task",
                        subtitle: "Schedule a follow-up reminder or checklist",
                        icon: "checkbox-outline",
                        color: "#F59E0B",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Contact&actType=Task`),
                    },
                    {
                        key: "deal",
                        label: "Create Deal",
                        subtitle: "Link a new property deal to this contact",
                        icon: "briefcase-outline",
                        color: "#10B981",
                        onPress: () => router.push(`/add-deal?contactId=${id}`),
                    },
                    {
                        key: "document",
                        label: "Upload Document",
                        subtitle: "Attach KYC, ID proof, or ownership docs",
                        icon: "document-attach-outline",
                        color: "#06B6D4",
                        onPress: () => router.push(`/add-document?id=${id}&type=Contact`),
                    },
                    {
                        key: "edit",
                        label: "Edit Contact",
                        subtitle: "Update phones, emails, address, or profile",
                        icon: "create-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-contact?id=${id}`),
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
    card: { borderRadius: 18, padding: 13, marginBottom: 12, borderWidth: 1 },
    cardTitle: { fontSize: 15, fontWeight: "800", marginBottom: 14 },
    sectionHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },

    infoRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 11,
        borderBottomWidth: 1,
    },
    infoLabel: { fontSize: 13, fontWeight: "600" },
    infoValue: { fontSize: 13, fontWeight: "700", flexShrink: 1, textAlign: "right", marginLeft: 12 },

    insightCard: {
        padding: 16,
        borderRadius: 18,
        borderLeftWidth: 4,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginBottom: 16,
    },
    insightIconBox: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    insightText: { flex: 1, fontSize: 13, fontWeight: "600", lineHeight: 18 },

    emptyText: { textAlign: "center", color: "#94A3B8", padding: 20, fontSize: 13 },

    matchItem: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 12,
        borderBottomWidth: 1,
    },
    matchLeft: { flex: 1 },
    matchUnit: { fontSize: 14, fontWeight: "800" },
    matchProject: { fontSize: 11 },
    matchRight: { alignItems: "flex-end" },
    relationBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
    tagText: { fontSize: 12, fontWeight: "700" },

    docItem: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, gap: 12 },
    docIcon: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    docInfo: { flex: 1 },
    docName: { fontSize: 14, fontWeight: "700" },
    docMeta: { fontSize: 11, marginTop: 2 },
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
