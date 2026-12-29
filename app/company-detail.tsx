import React, { useState, useCallback, useRef } from "react";
import {
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    ActivityIndicator,
    Dimensions,
    Alert,
    Linking,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveDisplayValue } from "@/utils/resolveDisplay";
import api from "@/services/api";
import { useCallTracking } from "@/context/CallTrackingContext";
import { getActivities } from "@/services/activities.service";
import {
    getDetailMemoryCache,
    getSeededDetailEntity,
    readDetailSnapshot,
    writeDetailSnapshot,
} from "@/utils/detailCache";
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
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const TABS = ["Activities", "Overview", "Address", "Employees", "Deals", "Inventory", "Projects", "Rental"];

const formatCurrency = (value: number) => {
    if (!value) return "₹0";
    if (value >= 10000000) return `₹${(value / 10000000).toFixed(2)}Cr`;
    if (value >= 100000) return `₹${(value / 100000).toFixed(2)}L`;
    return `₹${value.toLocaleString("en-IN")}`;
};

const getInitials = (name?: string) => {
    if (!name) return "?";
    return name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .substring(0, 2)
        .toUpperCase();
};

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;

function lv(
    field: unknown,
    typeHint = "Any",
    getLookupValue?: (type: string, val: any) => string,
    findUser?: (id: string) => any,
    findTeam?: (id: string) => any
): string {
    return resolveDisplayValue(field, { typeHint, getLookupValue, findUser, findTeam, fallback: "—" });
}

function formatOfficeAddress(
    office: any,
    getLookupValue?: (type: string, val: any) => string
): string {
    if (!office) return "";
    if (Array.isArray(office)) {
        return office
            .map((entry) => formatOfficeAddress(entry, getLookupValue))
            .filter(Boolean)
            .join("\n\n");
    }
    const streetLine = [office.hNo, office.street, office.area].filter(Boolean).join(", ");
    const cityVal = lv(office.city, "City", getLookupValue);
    const stateVal = lv(office.state, "State", getLookupValue);
    const cityState = [cityVal, stateVal].filter((v) => v && v !== "—").join(", ");
    const pinPart = office.pincode ? ` - ${office.pincode}` : "";
    const countryVal = lv(office.country, "Country", getLookupValue);
    const countryPart = countryVal !== "—" ? countryVal : "";
    return [streetLine, `${cityState}${pinPart}`.trim(), countryPart].filter(Boolean).join("\n");
}

export default function CompanyDetailScreen() {
    const params = useLocalSearchParams<{ id: string }>();
    const id = params.id;
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A";
    const { trackCall } = useCallTracking();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const { findUser, findTeam } = useUsers();

    const initialCached = id ? getDetailMemoryCache<any>("company", String(id))?.data : null;
    const initialSeeded = !initialCached && id ? getSeededDetailEntity<any>("company", String(id)) : null;

    const [loading, setLoading] = useState(!Boolean(initialCached?.company || initialSeeded));
    const [company, setCompany] = useState<any>(() => initialCached?.company || initialSeeded || null);
    const [stats, setStats] = useState(() => initialCached?.stats || { projects: 0, inventory: 0, deals: 0, revenue: 0 });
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

    const [projects, setProjects] = useState<any[]>(() => initialCached?.projects || []);
    const [ownedInventory, setOwnedInventory] = useState<any[]>(() => initialCached?.ownedInventory || []);
    const [associateInventory, setAssociateInventory] = useState<any[]>(() => initialCached?.associateInventory || []);
    const [deals, setDeals] = useState<any[]>(() => initialCached?.deals || []);
    const [employees, setEmployees] = useState<any[]>(() => initialCached?.employees || initialSeeded?.employees || []);
    const [activities, setActivities] = useState<any[]>(() => initialCached?.activities || []);
    const [rentalSummary, setRentalSummary] = useState<{
        contactCount: number;
        mandates: any[];
        tenancies: any[];
        statements: any[];
    } | null>(() => initialCached?.rentalSummary || null);

    const lastFetchRef = useRef<number>(0);
    const lastFetchedIdRef = useRef<string | null>(null);
    const hasRenderedRef = useRef<boolean>(Boolean(initialCached?.company || initialSeeded));

    const fetchAssociatedData = async (comp: any) => {
        try {
            const compId = comp._id;
            const emps = comp.employees || [];
            setEmployees(emps);

            const empIds = emps.map((e: any) => String(e._id || e)).filter(Boolean);
            const empIdSet = new Set(empIds);
            const empIdsString = empIds.join(",");

            const nextErrors: Record<string, string | null> = {};
            const [projRes, actRes, assetsRes, dRes, iRes, rentalRes] = await Promise.all([
                api.get(`/projects`, { params: { developerId: compId } }).catch((e: any) => {
                    nextErrors.projects = e?.message || "Failed to load company projects";
                    return { data: { data: [] } };
                }),
                getActivities({ entityId: compId, limit: 100 }).catch((e: any) => {
                    nextErrors.activities = e?.message || "Failed to load company activities";
                    return { data: [] };
                }),
                api.get(`/companies/${compId}/associated-assets`).catch((e: any) => {
                    nextErrors.assets = e?.message || "Failed to load associated assets";
                    return { data: { data: {} } };
                }),
                empIdsString
                    ? api.get(`/deals`, { params: { contactId: empIdsString, limit: "200" } }).catch((e: any) => {
                          nextErrors.deals = e?.message || "Failed to load company deals";
                          return { data: { records: [] } };
                      })
                    : Promise.resolve({ data: { records: [] } }),
                empIdsString
                    ? api.get(`/inventory`, { params: { contactId: empIdsString, limit: "200" } }).catch((e: any) => {
                          nextErrors.inventory = e?.message || "Failed to load company inventory";
                          return { data: { records: [] } };
                      })
                    : Promise.resolve({ data: { records: [] } }),
                api.get(`/rental/companies/${compId}/summary`).catch(() => ({ data: { data: null } })),
            ]);
            const fetchedRental = rentalRes?.data?.data || null;
            setRentalSummary(fetchedRental);
            setTabErrors(nextErrors);

            const projs = projRes.data?.data || [];
            const assetProps = assetsRes?.data?.data?.properties || [];
            const assetDeals = assetsRes?.data?.data?.deals || [];

            let projInv: any[] = [];
            if (projs.length > 0) {
                const projectIds = projs.map((p: any) => p._id).filter(Boolean).join(",");
                if (projectIds) {
                    const projInvRes = await api.get(`/inventory`, { params: { projectIds, limit: "200" } }).catch(() => null);
                    projInv = projInvRes?.data?.records || projInvRes?.data?.data || [];
                }
            }

            const dealMap = new Map<string, any>();
            [...(dRes?.data?.records || []), ...assetDeals].forEach((d: any) => {
                if (d?._id) dealMap.set(String(d._id), d);
            });
            const fetchedDeals = Array.from(dealMap.values());

            const invMap = new Map<string, any>();
            [...(iRes?.data?.records || iRes?.data?.data || []), ...assetProps, ...projInv].forEach((item: any) => {
                if (item?._id) invMap.set(String(item._id), item);
            });
            const allInv = Array.from(invMap.values());

            const ownedList: any[] = [];
            const assocList: any[] = [];

            allInv.forEach((inv: any) => {
                const ownersArr = Array.isArray(inv.owners) ? inv.owners : [];
                const associatesArr = Array.isArray(inv.associates) ? inv.associates : [];
                const isOwnedByEmp = ownersArr.some((o: any) => empIdSet.has(String(o?._id || o)));
                const matchedAssoc = associatesArr.find((a: any) =>
                    empIdSet.has(String(a?.contact?._id || a?.contact || a?._id || ""))
                );

                if (isOwnedByEmp) {
                    ownedList.push({ ...inv, _companyRelation: "Owner" });
                } else if (matchedAssoc) {
                    assocList.push({
                        ...inv,
                        _companyRelation: matchedAssoc.relationship || "Associate",
                    });
                } else {
                    assocList.push({
                        ...inv,
                        _companyRelation: "Associated",
                    });
                }
            });

            const nextActs = Array.isArray(actRes?.data) ? actRes.data : Array.isArray(actRes) ? actRes : [];
            setProjects(projs);
            setDeals(fetchedDeals);
            setOwnedInventory(ownedList);
            setAssociateInventory(assocList);
            setActivities(nextActs);

            const rev = fetchedDeals
                .filter((d: any) => {
                    const s = lv(d.stage, "Stage", getLookupValue).toLowerCase();
                    return s === "closed" || s === "closed won" || s === "won" || (s.includes("closed") && !s.includes("lost"));
                })
                .reduce((acc: number, curr: any) => acc + (Number(curr.price) || Number(curr.amount) || 0), 0);
            const nextStats = {
                projects: projs.length,
                inventory: allInv.length,
                deals: fetchedDeals.length,
                revenue: rev,
            };
            setStats(nextStats);
            writeDetailSnapshot("company", String(compId), {
                company: comp,
                stats: nextStats,
                projects: projs,
                ownedInventory: ownedList,
                associateInventory: assocList,
                deals: fetchedDeals,
                employees: emps,
                activities: nextActs,
                rentalSummary: fetchedRental,
                timestamp: Date.now(),
            }).catch(() => {});
        } catch (err) {
            console.error("Aggregation error:", err);
        }
    };

    const fetchData = useCallback(async (isRefresh = false) => {
        if (!id) return;
        const idStr = String(id);
        const now = Date.now();
        if (!isRefresh && lastFetchedIdRef.current === idStr && lastFetchRef.current && now - lastFetchRef.current < 120000) {
            setLoading(false);
            return;
        }
        if (lastFetchedIdRef.current !== idStr && !hasRenderedRef.current) {
            const snap = await readDetailSnapshot<any>("company", idStr);
            if (snap?.company) {
                setCompany(snap.company);
                if (snap.stats) setStats(snap.stats);
                if (snap.projects) setProjects(snap.projects);
                if (snap.ownedInventory) setOwnedInventory(snap.ownedInventory);
                if (snap.associateInventory) setAssociateInventory(snap.associateInventory);
                if (snap.deals) setDeals(snap.deals);
                if (snap.employees) setEmployees(snap.employees);
                if (snap.activities) setActivities(snap.activities);
                if (snap.rentalSummary) setRentalSummary(snap.rentalSummary);
                hasRenderedRef.current = true;
                setLoading(false);
            } else {
                setLoading(true);
            }
        }
        try {
            const res = await api.get(`/companies/${id}`);
            if (res.data?.success) {
                const compData = res.data.data;
                setCompany(compData);
                hasRenderedRef.current = true;
                setLoading(false);
                lastFetchedIdRef.current = idStr;
                lastFetchRef.current = Date.now();
                // Load associated assets in background so company header/overview renders immediately
                void fetchAssociatedData(compData);
            } else if (!hasRenderedRef.current) {
                Alert.alert("Error", "Company details not found");
            }
        } catch (error) {
            console.error("Failed to load company:", error);
            if (!hasRenderedRef.current) {
                Alert.alert("Error", "Could not load company details from server");
            }
        } finally {
            setLoading(false);
        }
    }, [id]);

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
    );

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={theme.primary} />
            </View>
        );
    }
    if (!company) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <Text style={[styles.noData, { color: theme.textLight }]}>Company not found</Text>
            </View>
        );
    }

    const primaryPhone = company.phones?.[0]?.phoneNumber || company.authorizedSignatory?.mobile;
    const primaryEmail = company.emails?.[0]?.address || company.authorizedSignatory?.email;
    const companyTypeLabel = lv(company.companyType, "CompanyType", getLookupValue);
    const industryLabel = lv(company.industry, "Industry", getLookupValue);
    const regOffice = company.addresses?.registeredOffice;
    const regOfficeInline = [
        regOffice?.area,
        lv(regOffice?.city, "City", getLookupValue) !== "—" ? lv(regOffice?.city, "City", getLookupValue) : "",
        lv(regOffice?.state, "State", getLookupValue) !== "—" ? lv(regOffice?.state, "State", getLookupValue) : "",
    ]
        .filter(Boolean)
        .join(", ");
    const regOfficeText = formatOfficeAddress(regOffice, getLookupValue);
    const branchOfficeText = formatOfficeAddress(company.addresses?.branchOffice, getLookupValue);
    const lastActTime = activities?.[0]?.timestamp || activities?.[0]?.createdAt;

    const handleCompleteActivity = (act: any) => {
        router.push({
            pathname: "/outcome",
            params: {
                id: act._id,
                entityId: id,
                entityType: "Company",
                entityName: company.name,
                actType: act.type,
                mobile: primaryPhone || undefined,
            },
        });
    };

    const heroActions: HeroActionItem[] = [
        {
            key: "call",
            label: "Call",
            icon: "call-outline",
            color: "#22C55E",
            onPress: () =>
                primaryPhone
                    ? trackCall(primaryPhone, id as string, "Company", company.name)
                    : Alert.alert("No Phone", "No contact number available"),
        },
        {
            key: "whatsapp",
            label: "WhatsApp",
            icon: "logo-whatsapp",
            color: "#25D366",
            onPress: () =>
                primaryPhone
                    ? Linking.openURL(`https://wa.me/${primaryPhone.replace(/\D/g, "")}`)
                    : Alert.alert("No WhatsApp", "No mobile number available"),
        },
        {
            key: "sms",
            label: "SMS",
            icon: "chatbubble-outline",
            color: "#FBBF24",
            onPress: () =>
                primaryPhone
                    ? Linking.openURL(`sms:${primaryPhone}`)
                    : Alert.alert("No Phone", "No contact number available"),
        },
        {
            key: "email",
            label: "Email",
            icon: "mail-outline",
            color: "#38BDF8",
            onPress: () =>
                primaryEmail
                    ? Linking.openURL(`mailto:${primaryEmail}`)
                    : Alert.alert("No Email", "No email address available"),
        },
        {
            key: "activity",
            label: "Activity",
            icon: "calendar-outline",
            color: "#A78BFA",
            onPress: () => router.push(`/add-activity?id=${id}&type=Company`),
        },
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Company Details"
                onBack={() =>
                    router.canGoBack() ? router.back() : router.replace("/(tabs)/companies")
                }
                onEdit={() => router.push(`/add-company?id=${id}`)}
                name={company.name}
                code={
                    company.gstNumber
                        ? `GST: ${company.gstNumber}`
                        : company.panNumber
                        ? `PAN: ${company.panNumber}`
                        : `#${String(id).slice(-6).toUpperCase()}`
                }
                badgeLabel={companyTypeLabel !== "—" ? companyTypeLabel : undefined}
                badgeColor="#2563EB"
                stageLabel={
                    [
                        industryLabel !== "—" ? industryLabel : "",
                        company.isPreferredPartner ? "Preferred Partner" : "",
                    ]
                        .filter(Boolean)
                        .join(" · ") || undefined
                }
                stageDotColor="#10B981"
                onStagePress={() => onTabPress(TABS.indexOf("Overview"))}
                phonesText={primaryPhone || undefined}
                onPhonePress={() =>
                    primaryPhone
                        ? trackCall(primaryPhone, id as string, "Company", company.name)
                        : Alert.alert("No Phone", "No contact number available")
                }
                emailsText={primaryEmail || undefined}
                onEmailPress={() =>
                    primaryEmail
                        ? Linking.openURL(`mailto:${primaryEmail}`)
                        : Alert.alert("No Email", "No email address available")
                }
                addressText={regOfficeInline || undefined}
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
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Company`)}
                    />
                </View>

                {/* 1. Overview */}
                <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        {/* Navy Stats Summary Banner matching Lead Details UI */}
                        <View style={styles.navySnapshotBanner}>
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>PROJECTS</Text>
                                <Text style={styles.navySnapValue}>{stats.projects}</Text>
                            </View>
                            <View style={styles.navySnapDivider} />
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>REVENUE</Text>
                                <Text style={[styles.navySnapValue, { color: "#10B981" }]}>
                                    {formatCurrency(stats.revenue)}
                                </Text>
                            </View>
                            <View style={styles.navySnapDivider} />
                            <View style={styles.navySnapCol}>
                                <Text style={styles.navySnapLabel}>DEALS</Text>
                                <Text style={[styles.navySnapValue, { color: "#60A5FA" }]}>
                                    {stats.deals}
                                </Text>
                            </View>
                        </View>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Corporate Identity"
                                icon="business-outline"
                                color="#2563EB"
                            />
                            <DetailInfoRow
                                label="Industry"
                                value={lv(company.industry, "Industry", getLookupValue)}
                                icon="business-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Sub-Category"
                                value={lv(company.companySubCategory, "SubCategory", getLookupValue)}
                                icon="list-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Primary Phone"
                                value={company.phones?.[0]?.phoneNumber}
                                icon="call-outline"
                                iconColor="#10B981"
                                accent
                            />
                            <DetailInfoRow
                                label="Primary Email"
                                value={company.emails?.[0]?.address}
                                icon="mail-outline"
                                iconColor="#3B82F6"
                            />
                            <DetailInfoRow
                                label="PAN Number"
                                value={company.panNumber}
                                icon="card-outline"
                                iconColor="#D97706"
                            />
                            <DetailInfoRow
                                label="GST Number"
                                value={company.gstNumber}
                                icon="receipt-outline"
                                iconColor="#0891B2"
                            />
                            <DetailInfoRow
                                label="CIN Number"
                                value={company.cinNumber}
                                icon="finger-print-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Website"
                                value={company.website}
                                icon="globe-outline"
                                iconColor="#2563EB"
                            />
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Assignment & Relationship"
                                icon="people-outline"
                                color="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Assigned To"
                                value={lv(company.owner, "Any", getLookupValue)}
                                icon="person-circle-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <DetailInfoRow
                                label="Team(s)"
                                value={lv(company.teams || company.team, "Team", getLookupValue)}
                                icon="people-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Source"
                                value={lv(company.source, "Source", getLookupValue)}
                                icon="share-social-outline"
                                iconColor="#0891B2"
                            />
                            <DetailInfoRow
                                label="Preferred Partner"
                                value={company.isPreferredPartner ? "Yes" : "No"}
                                icon="star-outline"
                                iconColor="#F59E0B"
                            />
                        </DetailCard>

                        {company.authorizedSignatory && (
                            <DetailCard>
                                <DetailSectionHeader
                                    title="Authorized Signatory"
                                    icon="shield-checkmark-outline"
                                    color="#10B981"
                                />
                                <DetailInfoRow
                                    label="Name"
                                    value={company.authorizedSignatory.name}
                                    icon="person-circle-outline"
                                    iconColor="#2563EB"
                                    accent
                                />
                                <DetailInfoRow
                                    label="Mobile"
                                    value={company.authorizedSignatory.mobile}
                                    icon="call-outline"
                                    iconColor="#10B981"
                                />
                                <DetailInfoRow
                                    label="Email"
                                    value={company.authorizedSignatory.email}
                                    icon="mail-outline"
                                    iconColor="#3B82F6"
                                />
                            </DetailCard>
                        )}
                    </ScrollView>
                </LazyDetailTab>

                {/* 2. Address */}
                <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Registered Office"
                                icon="location-outline"
                                color="#EF4444"
                            />
                            <View
                                style={[
                                    styles.addressCallout,
                                    {
                                        backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                        borderColor: theme.border,
                                    },
                                ]}
                            >
                                <Ionicons name="location-outline" size={18} color="#EF4444" style={{ marginTop: 2 }} />
                                <Text style={[styles.addressText, { color: theme.text }]}>
                                    {regOfficeText || "No registered office address provided."}
                                </Text>
                            </View>
                        </DetailCard>

                        {company.addresses?.branchOffice && (
                            <DetailCard>
                                <DetailSectionHeader
                                    title="Branch Office"
                                    icon="navigate-outline"
                                    color="#2563EB"
                                />
                                <View
                                    style={[
                                        styles.addressCallout,
                                        {
                                            backgroundColor: isDark
                                                ? "rgba(255,255,255,0.03)"
                                                : "#F8FAFC",
                                            borderColor: theme.border,
                                        },
                                    ]}
                                >
                                    <Ionicons
                                        name="location-outline"
                                        size={18}
                                        color="#2563EB"
                                        style={{ marginTop: 2 }}
                                    />
                                    <Text style={[styles.addressText, { color: theme.text }]}>
                                        {branchOfficeText || "No branch office address provided."}
                                    </Text>
                                </View>
                            </DetailCard>
                        )}
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Employees */}
                <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Employees / Key Contacts"
                                icon="people-outline"
                                color="#2563EB"
                                count={employees.length}
                                rightElement={
                                    <TouchableOpacity
                                        style={styles.headerAddPill}
                                        onPress={() => router.push(`/add-employee?companyId=${id}`)}
                                        activeOpacity={0.75}
                                    >
                                        <Text style={styles.headerAddPillText}>+ Add Employee</Text>
                                    </TouchableOpacity>
                                }
                            />
                            {employees.length === 0 ? (
                                <DetailEmptyBox
                                    icon="people-outline"
                                    message="No employees linked to this company."
                                />
                            ) : (
                                employees.map((emp, idx) => {
                                    const empName =
                                        [emp.name, emp.surname].filter(Boolean).join(" ").trim() ||
                                        lv(emp.fullName, "Any", getLookupValue);
                                    const desig = lv(emp.designation, "Designation", getLookupValue);
                                    const roleFallback =
                                        desig !== "—"
                                            ? desig
                                            : lv(emp.professionSubCategory || emp.professionCategory, "ProfessionSubCategory", getLookupValue);
                                    const roleDisplay = roleFallback !== "—" ? roleFallback : "Employee";

                                    return (
                                        <TouchableOpacity
                                            key={emp._id || idx}
                                            style={[
                                                styles.partyCard,
                                                {
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                            onPress={() => emp._id && router.push(`/contact-detail?id=${emp._id}`)}
                                        >
                                            <View style={styles.matchLeft}>
                                                <View style={[styles.avatarMini, { backgroundColor: "#0B1E3D" }]}>
                                                    <Text style={styles.avatarMiniText}>
                                                        {getInitials(empName !== "—" ? empName : "EMP")}
                                                    </Text>
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.matchUnit, { color: theme.text }]}>
                                                        {empName !== "—" ? empName : "Employee"}
                                                    </Text>
                                                    <Text
                                                        style={[
                                                            styles.matchProject,
                                                            { color: theme.textSecondary },
                                                        ]}
                                                    >
                                                        {roleDisplay}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 4. Deals */}
                <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabContent} error={tabErrors.deals || tabErrors.assets} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Associated Deals"
                                icon="wallet-outline"
                                color="#10B981"
                                count={deals.length}
                            />
                            {deals.length === 0 ? (
                                <DetailEmptyBox
                                    icon="wallet-outline"
                                    message="No deals found for this developer."
                                />
                            ) : (
                                deals.map((d, i) => (
                                    <TouchableOpacity
                                        key={d._id || i}
                                        style={[
                                            styles.listItemCard,
                                            {
                                                backgroundColor: isDark
                                                    ? "rgba(255,255,255,0.03)"
                                                    : "#F8FAFC",
                                                borderColor: theme.border,
                                            },
                                        ]}
                                        onPress={() => router.push(`/deal-detail?id=${d._id}`)}
                                    >
                                        <View style={styles.listItemHeader}>
                                            <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                Deal #{d._id?.substring(d._id.length - 6).toUpperCase()}
                                            </Text>
                                            <View
                                                style={[
                                                    styles.statusPill,
                                                    {
                                                        backgroundColor:
                                                            d.stage === "Closed" ? "#10B98118" : "#2563EB18",
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.statusPillText,
                                                        {
                                                            color:
                                                                d.stage === "Closed" ? "#059669" : "#2563EB",
                                                        },
                                                    ]}
                                                >
                                                    {String(lv(d.stage || "Pending")).toUpperCase()}
                                                </Text>
                                            </View>
                                        </View>
                                        <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                            {d.projectName?.name || lv(d.projectName) || "Project"}
                                        </Text>
                                        <Text style={[styles.listItemPrice, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                            {formatCurrency(d.price)}
                                        </Text>
                                    </TouchableOpacity>
                                ))
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 5. Inventory (Owned & Associated, No Price) */}
                <LazyDetailTab active={shouldRenderTab(5)} width={appWidth} style={styles.tabContent} error={tabErrors.inventory || tabErrors.assets} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Owned Inventory"
                                icon="home-outline"
                                color="#2563EB"
                                count={ownedInventory.length}
                            />
                            {ownedInventory.length === 0 ? (
                                <DetailEmptyBox icon="home-outline" message="No owned inventory recorded." />
                            ) : (
                                ownedInventory.map((inv, i) => {
                                    const statusText = lv(inv.status || "Available", "Status", getLookupValue);
                                    const projText = lv(inv.projectName, "Any", getLookupValue);
                                    const unitTypeText = lv(inv.unitType, "UnitType", getLookupValue);
                                    return (
                                        <TouchableOpacity
                                            key={inv._id || i}
                                            style={[
                                                styles.listItemCard,
                                                {
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                            onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}
                                        >
                                            <View style={styles.listItemHeader}>
                                                <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                    Unit {inv.unitNo || inv.unitNumber || "—"}
                                                </Text>
                                                <View
                                                    style={[
                                                        styles.statusPill,
                                                        {
                                                            backgroundColor:
                                                                statusText === "Available"
                                                                    ? "#10B98118"
                                                                    : "#EF444418",
                                                        },
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.statusPillText,
                                                            {
                                                                color:
                                                                    statusText === "Available"
                                                                        ? "#059669"
                                                                        : "#DC2626",
                                                            },
                                                        ]}
                                                    >
                                                        {statusText.toUpperCase()}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                                {[projText !== "—" ? projText : "", inv.block || "", unitTypeText !== "—" ? unitTypeText : ""]
                                                    .filter(Boolean)
                                                    .join(" • ") || "Property Unit"}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>

                        <DetailCard>
                            <DetailSectionHeader
                                title="Associated Inventory"
                                icon="grid-outline"
                                color="#4F46E5"
                                count={associateInventory.length}
                            />
                            {associateInventory.length === 0 ? (
                                <DetailEmptyBox icon="grid-outline" message="No associated inventory recorded." />
                            ) : (
                                associateInventory.map((inv, i) => {
                                    const statusText = lv(inv.status || "Available", "Status", getLookupValue);
                                    const projText = lv(inv.projectName, "Any", getLookupValue);
                                    const unitTypeText = lv(inv.unitType, "UnitType", getLookupValue);
                                    return (
                                        <TouchableOpacity
                                            key={inv._id || i}
                                            style={[
                                                styles.listItemCard,
                                                {
                                                    backgroundColor: isDark
                                                        ? "rgba(255,255,255,0.03)"
                                                        : "#F8FAFC",
                                                    borderColor: theme.border,
                                                },
                                            ]}
                                            onPress={() => router.push(`/inventory-detail?id=${inv._id}`)}
                                        >
                                            <View style={styles.listItemHeader}>
                                                <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                    Unit {inv.unitNo || inv.unitNumber || "—"}
                                                </Text>
                                                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                                    {inv._companyRelation ? (
                                                        <View style={[styles.statusPill, { backgroundColor: "#4F46E518" }]}>
                                                            <Text style={[styles.statusPillText, { color: "#4F46E5" }]}>
                                                                {String(inv._companyRelation).toUpperCase()}
                                                            </Text>
                                                        </View>
                                                    ) : null}
                                                    <View
                                                        style={[
                                                            styles.statusPill,
                                                            {
                                                                backgroundColor:
                                                                    statusText === "Available"
                                                                        ? "#10B98118"
                                                                        : "#EF444418",
                                                            },
                                                        ]}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.statusPillText,
                                                                {
                                                                    color:
                                                                        statusText === "Available"
                                                                            ? "#059669"
                                                                            : "#DC2626",
                                                                },
                                                            ]}
                                                        >
                                                            {statusText.toUpperCase()}
                                                        </Text>
                                                    </View>
                                                </View>
                                            </View>
                                            <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                                {[projText !== "—" ? projText : "", inv.block || "", unitTypeText !== "—" ? unitTypeText : ""]
                                                    .filter(Boolean)
                                                    .join(" • ") || "Property Unit"}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 6. Projects */}
                <LazyDetailTab active={shouldRenderTab(6)} width={appWidth} style={styles.tabContent} error={tabErrors.projects} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Developer Projects"
                                icon="layers-outline"
                                color="#8B5CF6"
                                count={projects.length}
                            />
                            {projects.length === 0 ? (
                                <DetailEmptyBox icon="layers-outline" message="No projects listed." />
                            ) : (
                                projects.map((p, i) => (
                                    <TouchableOpacity
                                        key={p._id || i}
                                        style={[
                                            styles.listItemCard,
                                            {
                                                backgroundColor: isDark
                                                    ? "rgba(255,255,255,0.03)"
                                                    : "#F8FAFC",
                                                borderColor: theme.border,
                                            },
                                        ]}
                                        onPress={() => router.push(`/project-detail?id=${p._id}`)}
                                    >
                                        <View style={styles.listItemHeader}>
                                            <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                {p.name}
                                            </Text>
                                            <Ionicons
                                                name="chevron-forward"
                                                size={16}
                                                color={theme.textLight}
                                            />
                                        </View>
                                        <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                            {lv(p.category, "Category", getLookupValue)}
                                        </Text>
                                    </TouchableOpacity>
                                ))
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 7. Corporate Rental Portfolio */}
                <LazyDetailTab active={shouldRenderTab(7)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title={`Corporate Rental Portfolio (${rentalSummary?.contactCount ?? 0} Linked Contacts)`}
                                icon="key-outline"
                                color="#0F766E"
                                count={(rentalSummary?.tenancies?.length || 0) + (rentalSummary?.mandates?.length || 0)}
                            />
                            <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
                                <View style={[styles.listItemCard, { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F0FDFA" }]}>
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Mandates</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#0F766E" }}>
                                        {rentalSummary?.mandates?.length || 0}
                                    </Text>
                                </View>
                                <View style={[styles.listItemCard, { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#EFF6FF" }]}>
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Leases</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#1D4ED8" }}>
                                        {rentalSummary?.tenancies?.length || 0}
                                    </Text>
                                </View>
                                <View style={[styles.listItemCard, { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F5F3FF" }]}>
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Statements</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#6D28D9" }}>
                                        {rentalSummary?.statements?.length || 0}
                                    </Text>
                                </View>
                            </View>

                            {(rentalSummary?.tenancies || []).length === 0 && (rentalSummary?.mandates || []).length === 0 ? (
                                <DetailEmptyBox icon="key-outline" message="No corporate rental mandates or leases linked yet." />
                            ) : (
                                <>
                                    {(rentalSummary?.tenancies || []).map((t: any, idx: number) => (
                                        <TouchableOpacity
                                            key={t._id || `ten-${idx}`}
                                            style={[
                                                styles.listItemCard,
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
                                            ]}
                                            onPress={() =>
                                                t.bookingId?._id
                                                    ? router.push(`/booking-detail?id=${t.bookingId._id}` as any)
                                                    : router.push(`/(tabs)/bookings?type=Rental` as any)
                                            }
                                        >
                                            <View style={styles.listItemHeader}>
                                                <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                    {t.tenancyNumber || "Lease"} · {t.propertyId?.projectName || "Property"}{" "}
                                                    {t.propertyId?.unitNo || t.propertyId?.unitNumber || ""}
                                                </Text>
                                                <Text style={{ fontSize: 11, fontWeight: "800", color: "#059669" }}>
                                                    {t.status || "Active"}
                                                </Text>
                                            </View>
                                            <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                                Rent: {formatCurrency(Number(t.monthlyRent || 0))}/mo
                                                {t.tenantContactId?.name ? ` · Tenant: ${t.tenantContactId.name}` : ""}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                    {(rentalSummary?.mandates || []).map((m: any, idx: number) => (
                                        <TouchableOpacity
                                            key={m._id || `mnd-${idx}`}
                                            style={[
                                                styles.listItemCard,
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
                                            ]}
                                            onPress={() =>
                                                m.dealId
                                                    ? router.push(`/deal-detail?id=${m.dealId}` as any)
                                                    : m.propertyId?._id
                                                      ? router.push(`/inventory-detail?id=${m.propertyId._id}` as any)
                                                      : undefined
                                            }
                                        >
                                            <View style={styles.listItemHeader}>
                                                <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                    {m.mandateNumber || "Mandate"} · {m.propertyId?.projectName || "Unit"}{" "}
                                                    {m.propertyId?.unitNo || m.propertyId?.unitNumber || ""}
                                                </Text>
                                                <Text style={{ fontSize: 11, fontWeight: "800", color: "#0F766E" }}>
                                                    {m.status || "Draft"}
                                                </Text>
                                            </View>
                                            <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                                Expected Rent: {formatCurrency(Number(m.expectedMonthlyRent || 0))}/mo
                                                {m.ownerContactId?.name ? ` · Owner: ${m.ownerContactId.name}` : ""}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </>
                            )}
                        </DetailCard>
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
                title="Company Quick Actions"
                options={[
                    {
                        key: "activity",
                        label: "Log Activity",
                        subtitle: "Record a meeting, call, or follow-up",
                        icon: "time-outline",
                        color: "#2563EB",
                        onPress: () => router.push(`/add-activity?id=${id}&type=Company`),
                    },
                    {
                        key: "employee",
                        label: "Add Employee",
                        subtitle: "Link a point of contact to this company",
                        icon: "person-add-outline",
                        color: "#10B981",
                        onPress: () => router.push(`/add-employee?companyId=${id}`),
                    },
                    {
                        key: "edit",
                        label: "Edit Company",
                        subtitle: "Update GST, PAN, offices, or signatory",
                        icon: "create-outline",
                        color: "#8B5CF6",
                        onPress: () => router.push(`/add-company?id=${id}`),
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
    navySnapValue: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },
    navySnapDivider: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.14)" },

    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: { color: "#2563EB", fontSize: 11.5, fontWeight: "700" },

    addressCallout: {
        flexDirection: "row",
        gap: 10,
        alignItems: "flex-start",
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    addressText: { fontSize: 13.5, fontWeight: "500", lineHeight: 21, flex: 1 },

    partyCard: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 8,
    },
    matchLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
    avatarMini: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
    avatarMiniText: { fontSize: 12.5, fontWeight: "800", color: "#FFFFFF" },
    matchUnit: { fontSize: 14.5, fontWeight: "800" },
    matchProject: { fontSize: 12, fontWeight: "600", marginTop: 2 },

    listItemCard: {
        padding: 14,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 10,
    },
    listItemHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 4,
    },
    listItemTitle: { fontSize: 14.5, fontWeight: "800" },
    listItemSub: { fontSize: 12.5, fontWeight: "600", marginBottom: 6 },
    listItemPrice: { fontSize: 15, fontWeight: "800" },
    statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
    statusPillText: { fontSize: 10, fontWeight: "800" },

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
