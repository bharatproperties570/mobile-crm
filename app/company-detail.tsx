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
import api from "@/services/api";
import { useCallTracking } from "@/context/CallTrackingContext";
import { getActivities } from "@/services/activities.service";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import {
    DetailCard,
    DetailEmptyBox,
    DetailInfoRow,
    DetailSectionHeader,
} from "@/components/detail/DetailPrimitives";
import { useAppWidth } from "@/utils/responsive";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const TABS = ["Activities", "Overview", "Address", "Employees", "Deals", "Inventory", "Projects"];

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

function lv(field: unknown): string {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") {
        return "—";
    }

    if (Array.isArray(field)) {
        if (field.length === 0) return "—";
        return field.map((item) => lv(item)).filter((v) => v !== "—").join(", ") || "—";
    }

    if (typeof field === "object" && field !== null) {
        if ("lookup_value" in field && (field as any).lookup_value) return String((field as any).lookup_value);
        if ("fullName" in field && (field as any).fullName) return String((field as any).fullName);
        if ("name" in field && (field as any).name) return String((field as any).name);
    }
    const str = String(field).trim();
    return str && str !== "[object Object]" ? str : "—";
}

function formatOfficeAddress(office: any): string {
    if (!office) return "";
    const streetLine = [office.hNo, office.street, office.area].filter(Boolean).join(", ");
    const cityState = [lv(office.city), lv(office.state)].filter((v) => v && v !== "—").join(", ");
    const pinPart = office.pincode ? ` - ${office.pincode}` : "";
    const countryPart = lv(office.country) !== "—" ? lv(office.country) : "";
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

    const [loading, setLoading] = useState(true);
    const [company, setCompany] = useState<any>(null);
    const [stats, setStats] = useState({ projects: 0, inventory: 0, deals: 0, revenue: 0 });
    const [activeTab, setActiveTab] = useState(0);
    const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

    const [projects, setProjects] = useState<any[]>([]);
    const [inventory, setInventory] = useState<any[]>([]);
    const [deals, setDeals] = useState<any[]>([]);
    const [employees, setEmployees] = useState<any[]>([]);
    const [activities, setActivities] = useState<any[]>([]);

    const tabScrollViewRef = useRef<ScrollView>(null);
    const contentScrollViewRef = useRef<ScrollView>(null);

    const fetchAssociatedData = async (comp: any) => {
        try {
            const compId = comp._id;
            const emps = comp.employees || [];
            setEmployees(emps);

            const empIds = emps.map((e: any) => e._id).filter(Boolean);
            const empIdsString = empIds.join(",");

            const requests: Promise<any>[] = [
                api.get(`/projects`, { params: { developerId: compId } }),
                getActivities({ entityId: compId, limit: 100 }),
            ];

            if (empIdsString) {
                requests.push(api.get(`/deals`, { params: { contactId: empIdsString, limit: "200" } }));
                requests.push(api.get(`/inventory`, { params: { contactId: empIdsString, limit: "200" } }));
            } else {
                requests.push(Promise.resolve({ data: { records: [] } }));
                requests.push(Promise.resolve({ data: { records: [] } }));
            }

            const [projRes, actRes, dRes, iRes] = await Promise.all(requests);

            const projs = projRes.data?.data || [];
            const fetchedDeals = dRes.data?.records || [];
            const fetchedInv = iRes.data?.records || iRes.data?.data || [];

            setProjects(projs);
            setDeals(fetchedDeals);
            setInventory(fetchedInv);
            setActivities(Array.isArray(actRes?.data) ? actRes.data : Array.isArray(actRes) ? actRes : []);

            const rev = fetchedDeals
                .filter((d: any) => d.stage === "Closed")
                .reduce((acc: number, curr: any) => acc + (curr.price || curr.amount || 0), 0);
            setStats({
                projects: projs.length,
                inventory: fetchedInv.length,
                deals: fetchedDeals.length,
                revenue: rev,
            });
        } catch (err) {
            console.error("Aggregation error:", err);
        }
    };

    const fetchData = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        try {
            const res = await api.get(`/companies/${id}`);
            if (res.data?.success) {
                const compData = res.data.data;
                setCompany(compData);
                await fetchAssociatedData(compData);
            } else {
                Alert.alert("Error", "Company details not found");
            }
        } catch (error) {
            console.error("Failed to load company:", error);
            Alert.alert("Error", "Could not load company details from server");
        } finally {
            setLoading(false);
        }
    }, [id]);

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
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
    const companyTypeLabel = lv(company.companyType);
    const industryLabel = lv(company.industry);
    const regOffice = company.addresses?.registeredOffice;
    const regOfficeInline = [
        regOffice?.area,
        lv(regOffice?.city) !== "—" ? lv(regOffice?.city) : "",
        lv(regOffice?.state) !== "—" ? lv(regOffice?.state) : "",
    ]
        .filter(Boolean)
        .join(", ");
    const regOfficeText = formatOfficeAddress(regOffice);
    const branchOfficeText = formatOfficeAddress(company.addresses?.branchOffice);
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
                onMomentumScrollEnd={onScroll}
                style={{ flex: 1 }}
            >
                {/* 0. Activities */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ActivityTimelineTab
                        activities={activities}
                        onCompleteActivity={handleCompleteActivity}
                        onAddActivity={() => router.push(`/add-activity?id=${id}&type=Company`)}
                    />
                </View>

                {/* 1. Overview */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                                value={lv(company.industry)}
                                icon="business-outline"
                                iconColor="#2563EB"
                            />
                            <DetailInfoRow
                                label="Sub-Category"
                                value={lv(company.companySubCategory)}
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
                                value={lv(company.owner)}
                                icon="person-circle-outline"
                                iconColor="#2563EB"
                                accent
                            />
                            <DetailInfoRow
                                label="Team(s)"
                                value={lv(company.teams || company.team)}
                                icon="people-outline"
                                iconColor="#8B5CF6"
                            />
                            <DetailInfoRow
                                label="Source"
                                value={lv(company.source)}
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
                </View>

                {/* 2. Address */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>

                {/* 3. Employees */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                                employees.map((emp, idx) => (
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
                                        onPress={() => router.push(`/contact-detail?id=${emp._id}`)}
                                    >
                                        <View style={styles.matchLeft}>
                                            <View style={[styles.avatarMini, { backgroundColor: "#0B1E3D" }]}>
                                                <Text style={styles.avatarMiniText}>
                                                    {getInitials(emp.name || emp.fullName)}
                                                </Text>
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.matchUnit, { color: theme.text }]}>
                                                    {emp.name || emp.fullName}
                                                </Text>
                                                <Text
                                                    style={[
                                                        styles.matchProject,
                                                        { color: theme.textSecondary },
                                                    ]}
                                                >
                                                    {lv(emp.designation) !== "—"
                                                        ? lv(emp.designation)
                                                        : "Employee"}
                                                </Text>
                                            </View>
                                        </View>
                                        <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
                                    </TouchableOpacity>
                                ))
                            )}
                        </DetailCard>
                    </ScrollView>
                </View>

                {/* 4. Deals */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                </View>

                {/* 5. Inventory */}
                <View style={[styles.tabContent, { width: appWidth }]}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Associated Inventory"
                                icon="grid-outline"
                                color="#2563EB"
                                count={inventory.length}
                            />
                            {inventory.length === 0 ? (
                                <DetailEmptyBox icon="grid-outline" message="No inventory recorded." />
                            ) : (
                                inventory.map((inv, i) => (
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
                                                Unit {inv.unitNo || inv.unitNumber}
                                            </Text>
                                            <View
                                                style={[
                                                    styles.statusPill,
                                                    {
                                                        backgroundColor:
                                                            inv.status === "Available"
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
                                                                inv.status === "Available"
                                                                    ? "#059669"
                                                                    : "#DC2626",
                                                        },
                                                    ]}
                                                >
                                                    {lv(inv.status || "Available").toUpperCase()}
                                                </Text>
                                            </View>
                                        </View>
                                        <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                            {lv(inv.projectName)}
                                        </Text>
                                        <Text style={[styles.listItemPrice, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                            {formatCurrency(inv.price)}
                                        </Text>
                                    </TouchableOpacity>
                                ))
                            )}
                        </DetailCard>
                    </ScrollView>
                </View>

                {/* 6. Projects */}
                <View style={[styles.tabContent, { width: appWidth }]}>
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
                                            {lv(p.category)}
                                        </Text>
                                    </TouchableOpacity>
                                ))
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
