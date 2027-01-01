import React, { useState, useCallback, useRef, useEffect } from "react";
import {
    View,
    Text,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    Alert,
    Linking,
    DeviceEventEmitter,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useAuthOptional } from "@/context/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import api from "@/services/api";
import { getCompanyWorkspace, type CompanyDocument } from "@/services/companies.service";
import { useCallTracking } from "@/context/CallTrackingContext";
import { getActivities } from "@/services/activities.service";
import {
    getDetailMemoryCache,
    getSeededDetailEntity,
    readDetailSnapshot,
    writeDetailSnapshot,
} from "@/utils/detailCache";
import { SyncEvents } from "@/utils/sync-events";
import DetailHeroHeader, { formatHeroDateTime, HeroActionItem } from "@/components/detail/DetailHeroHeader";
import { useDetailTabSync } from "@/hooks/useDetailTabSync";
import ActivityTimelineTab from "@/components/detail/ActivityTimelineTab";
import QuickAddActionModal from "@/components/detail/QuickAddActionModal";
import { DetailSkeleton } from "@/components/common/ListSkeleton";
import {
    DetailCard,
    DetailEmptyBox,
    DetailSectionHeader,
    DetailTabErrorBanner,
    LazyDetailTab,
} from "@/components/detail/DetailPrimitives";
import { CompanyAddressSections, CompanyOverviewSections } from "@/components/detail/company/CompanyOverviewSections";
import { CompanyCommercialVaultTab, CompanyLeadsAndBookingsTabs } from "@/components/detail/company/CompanyCommercialTabs";
import { formatCurrency, getInitials, lv } from "@/components/detail/company/companyFormatters";
import { useAppWidth } from "@/utils/responsive";

const TABS = [
    "Activities",
    "Overview",
    "Commercial",
    "Address",
    "Employees",
    "Deals",
    "Leads",
    "Bookings",
    "Inventory",
    "Projects",
    "Rental",
];

export default function CompanyDetailScreen() {
    const params = useLocalSearchParams<{ id: string }>();
    const id = params.id;
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const appWidth = useAppWidth();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";
    const { trackCall } = useCallTracking();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const getLookupValueRef = useRef(getLookupValue);
    getLookupValueRef.current = getLookupValue;
    const { findUser, findTeam } = useUsers();
    const authCtx = typeof useAuthOptional === "function" ? useAuthOptional() : null;
    const permissions = usePermissions();

    const hasSessionUser = Boolean(authCtx?.user);
    const canViewCompany = hasSessionUser ? permissions.canView("companies") : true;
    const canEditCompany = hasSessionUser ? permissions.canEdit("companies") : true;
    const canCreateActivity = hasSessionUser ? permissions.canCreate("activities") : true;

    const initialCached = id ? getDetailMemoryCache<any>("company", String(id))?.data : null;
    const initialSeeded = !initialCached && id ? getSeededDetailEntity<any>("company", String(id)) : null;

    const [loading, setLoading] = useState(!Boolean(initialCached?.company || initialSeeded));
    const [accessDenied, setAccessDenied] = useState(hasSessionUser && !canViewCompany);
    const [notFound, setNotFound] = useState(false);

    const [company, setCompany] = useState<any>(() => initialCached?.company || initialSeeded || null);
    const [stats, setStats] = useState<any>(() => initialCached?.stats || { projects: 0, inventory: 0, deals: 0, revenue: 0, leads: 0, bookings: 0 });
    const [commercial, setCommercial] = useState<any>(() => initialCached?.commercial || null);
    const [documents, setDocuments] = useState<CompanyDocument[]>(() => initialCached?.documents || initialSeeded?.documents || []);
    const [workspacePerms, setWorkspacePerms] = useState<Record<string, boolean> | null>(null);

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
    const [leads, setLeads] = useState<any[]>(() => initialCached?.leads || []);
    const [bookings, setBookings] = useState<any[]>(() => initialCached?.bookings || []);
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

    const hydrateLegacyAssociatedData = useCallback(
        async (comp: any) => {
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

                const invMap = new Map<string, any>();
                [...(iRes?.data?.records || iRes?.data?.data || []), ...assetProps, ...projInv].forEach((item: any) => {
                    if (item?._id) invMap.set(String(item._id), item);
                });
                const allInv = Array.from(invMap.values());

                const dealMap = new Map<string, any>();
                [...(dRes?.data?.records || []), ...assetDeals].forEach((d: any) => {
                    if (!d?._id) return;
                    const invObj = d.inventoryId && typeof d.inventoryId === "object"
                        ? d.inventoryId
                        : invMap.get(String(d.inventoryId || ""));
                    const enrichedUnitNo =
                        d.unitNo ||
                        d.unitNumber ||
                        d.propertyNo ||
                        invObj?.unitNo ||
                        invObj?.unitNumber ||
                        invObj?.unitName ||
                        invObj?.flatNo ||
                        invObj?.plotNo ||
                        "";
                    const enrichedBlock = d.block || invObj?.block || invObj?.tower || "";
                    dealMap.set(String(d._id), {
                        ...d,
                        ...(invObj ? { inventoryId: invObj } : {}),
                        ...(enrichedUnitNo ? { unitNo: enrichedUnitNo } : {}),
                        ...(enrichedBlock ? { block: enrichedBlock } : {}),
                    });
                });
                const fetchedDeals = Array.from(dealMap.values());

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
                        assocList.push({ ...inv, _companyRelation: matchedAssoc.relationship || "Associate" });
                    } else {
                        assocList.push({ ...inv, _companyRelation: "Associated" });
                    }
                });

                const nextActs = Array.isArray(actRes?.data) ? actRes.data : Array.isArray(actRes) ? actRes : [];
                setProjects(projs);
                setDeals(fetchedDeals);
                setOwnedInventory(ownedList);
                setAssociateInventory(assocList);
                setActivities(nextActs);
                setDocuments(Array.isArray(comp.documents) ? comp.documents : []);

                const rev = fetchedDeals
                    .filter((d: any) => {
                        const s = lv(d.stage, "Stage", getLookupValueRef.current).toLowerCase();
                        return s === "closed" || s === "closed won" || s === "won" || (s.includes("closed") && !s.includes("lost"));
                    })
                    .reduce((acc: number, curr: any) => acc + (Number(curr.price) || Number(curr.amount) || 0), 0);
                const nextStats = {
                    projects: projs.length,
                    inventory: allInv.length,
                    deals: fetchedDeals.length,
                    revenue: rev,
                    leads: 0,
                    bookings: 0,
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
                    documents: Array.isArray(comp.documents) ? comp.documents : [],
                    rentalSummary: fetchedRental,
                    timestamp: Date.now(),
                }).catch(() => {});
            } catch (err) {
                console.error("Aggregation error:", err);
            }
        },
        []
    );

    const fetchData = useCallback(
        async (isRefresh = false) => {
            if (!id) return;
            if (hasSessionUser && !canViewCompany) {
                setAccessDenied(true);
                setLoading(false);
                return;
            }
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
                    if (snap.commercial) setCommercial(snap.commercial);
                    if (snap.projects) setProjects(snap.projects);
                    if (snap.ownedInventory) setOwnedInventory(snap.ownedInventory);
                    if (snap.associateInventory) setAssociateInventory(snap.associateInventory);
                    if (snap.deals) setDeals(snap.deals);
                    if (snap.leads) setLeads(snap.leads);
                    if (snap.bookings) setBookings(snap.bookings);
                    if (snap.employees) setEmployees(snap.employees);
                    if (snap.activities) setActivities(snap.activities);
                    if (snap.documents) setDocuments(snap.documents);
                    if (snap.rentalSummary) setRentalSummary(snap.rentalSummary);
                    hasRenderedRef.current = true;
                    setLoading(false);
                } else {
                    setLoading(true);
                }
            }

            try {
                setAccessDenied(false);
                setNotFound(false);

                // Phase 1+3 single-call enterprise workspace hydration
                const wsRes = await getCompanyWorkspace(idStr);
                if (wsRes?.success && wsRes?.data?.company) {
                    const ws: any = wsRes.data;
                    const compData = ws.company;
                    const empMap = new Map<string, any>();
                    [...(Array.isArray(compData.employees) ? compData.employees : []), ...(Array.isArray(ws.contacts) ? ws.contacts : [])].forEach((emp: any) => {
                        const key = String(emp?._id || emp || "").trim();
                        if (key && !empMap.has(key)) empMap.set(key, emp);
                    });
                    const emps = Array.from(empMap.values());
                    const empIdSet = new Set(emps.map((e: any) => String(e?._id || e || "")).filter(Boolean));

                    let ownedList: any[] = [];
                    let assocList: any[] = [];
                    if (Array.isArray(ws.inventory)) {
                        ws.inventory.forEach((inv: any) => {
                            const ownersArr = Array.isArray(inv.owners) ? inv.owners : [];
                            const isOwned = inv._companyRelation === "Owner" || ownersArr.some((o: any) => empIdSet.has(String(o?._id || o)));
                            if (isOwned) ownedList.push(inv);
                            else assocList.push(inv);
                        });
                    } else if (ws.inventory && typeof ws.inventory === "object") {
                        ownedList = Array.isArray(ws.inventory.owned) ? ws.inventory.owned : [];
                        assocList = Array.isArray(ws.inventory.associated) ? ws.inventory.associated : [];
                    }

                    const nextProjects = Array.isArray(ws.projects) ? ws.projects : [];
                    const nextDeals = Array.isArray(ws.deals) ? ws.deals : [];
                    const nextLeads = Array.isArray(ws.leads) ? ws.leads : [];
                    const nextBookings = Array.isArray(ws.bookings) ? ws.bookings : [];
                    const nextActs = Array.isArray(ws.activities) ? ws.activities : [];
                    const nextDocs = Array.isArray(ws.documents) ? ws.documents : (Array.isArray(compData.documents) ? compData.documents : []);

                    const normalizedStats = {
                        projects: ws.stats?.totalProjects ?? ws.stats?.projects ?? nextProjects.length,
                        inventory: ws.stats?.totalInventory ?? ws.stats?.inventory ?? (ownedList.length + assocList.length),
                        deals: ws.stats?.totalDeals ?? ws.stats?.deals ?? nextDeals.length,
                        revenue: ws.stats?.closedRevenue ?? ws.stats?.revenue ?? 0,
                        leads: ws.stats?.totalLeads ?? ws.stats?.leads ?? nextLeads.length,
                        bookings: ws.stats?.totalBookings ?? ws.stats?.bookings ?? nextBookings.length,
                    };

                    const rawAlert = ws.commercial?.agreementAlert || ws.agreementAlert;
                    const normalizedAlert = rawAlert
                        ? {
                              status:
                                  rawAlert.status ||
                                  (rawAlert.isExpired ? "expired" : rawAlert.expiresSoon ? "expiringSoon" : rawAlert.validUntil ? "active" : "none"),
                              daysRemaining: rawAlert.daysRemaining ?? null,
                              endDate: rawAlert.endDate || rawAlert.validUntil || null,
                          }
                        : undefined;

                    const normalizedCommercial = {
                        ...(ws.commercial || {}),
                        partnerScore: ws.commercial?.partnerScore ?? compData.partnerScore ?? 50,
                        commissionAgreementStatus: ws.commercial?.commissionAgreementStatus ?? compData.commissionAgreementStatus,
                        creditLimit: ws.commercial?.creditLimit ?? ws.creditUtilization?.creditLimit ?? compData.creditLimit ?? 0,
                        outstandingAmount: ws.commercial?.outstandingAmount ?? ws.creditUtilization?.outstandingAmount ?? compData.outstandingAmount ?? 0,
                        creditUtilizationPct: ws.commercial?.creditUtilizationPct ?? ws.creditUtilization?.utilizationPercent ?? 0,
                        agreementAlert: normalizedAlert,
                        agreementDetails: ws.commercial?.agreementDetails || compData.agreementDetails,
                    };

                    setCompany(compData);
                    setStats(normalizedStats);
                    setCommercial(normalizedCommercial);
                    setProjects(nextProjects);
                    setOwnedInventory(ownedList);
                    setAssociateInventory(assocList);
                    setDeals(nextDeals);
                    setLeads(nextLeads);
                    setBookings(nextBookings);
                    setEmployees(emps);
                    setActivities(nextActs);
                    setDocuments(nextDocs);
                    if (ws.rentalSummary !== undefined) {
                        setRentalSummary(ws.rentalSummary || null);
                    } else if (!hasSessionUser || permissions.hasRentalCapability("view")) {
                        api.get(`/rental/companies/${idStr}/summary`)
                            .then((rRes) => setRentalSummary(rRes?.data?.data || null))
                            .catch(() => {});
                    }
                    setWorkspacePerms(ws.meta?.permissions || ws.permissions || null);
                    setTabErrors({});

                    hasRenderedRef.current = true;
                    lastFetchedIdRef.current = idStr;
                    lastFetchRef.current = Date.now();
                    setLoading(false);

                    writeDetailSnapshot("company", idStr, {
                        company: compData,
                        stats: normalizedStats,
                        commercial: normalizedCommercial,
                        projects: nextProjects,
                        ownedInventory: ownedList,
                        associateInventory: assocList,
                        deals: nextDeals,
                        leads: nextLeads,
                        bookings: nextBookings,
                        employees: emps,
                        activities: nextActs,
                        documents: nextDocs,
                        rentalSummary: ws.rentalSummary || null,
                        timestamp: Date.now(),
                    }).catch(() => {});
                    return;
                }

                // Only if /workspace returned an unmocked empty stub in legacy tests (no HTTP error), run legacy aggregation
                const res = await api.get(`/companies/${idStr}`);
                if (res.data?.success && res.data?.data) {
                    const compData = res.data.data;
                    setCompany(compData);
                    hasRenderedRef.current = true;
                    setLoading(false);
                    lastFetchedIdRef.current = idStr;
                    lastFetchRef.current = Date.now();
                    void hydrateLegacyAssociatedData(compData);
                } else if (!hasRenderedRef.current) {
                    setNotFound(true);
                }
            } catch (error: any) {
                const status = error?.response?.status;
                if (status === 403) {
                    setAccessDenied(true);
                    setLoading(false);
                    return;
                }
                if (status === 404) {
                    setNotFound(true);
                    setLoading(false);
                    return;
                }
                console.error("Failed to load company:", error);
                if (!hasRenderedRef.current) {
                    Alert.alert("Error", error?.response?.data?.error || "Could not load company details from server");
                }
            } finally {
                setLoading(false);
            }
        },
        [id, hasSessionUser, canViewCompany, hydrateLegacyAssociatedData]
    );

    useFocusEffect(
        useCallback(() => {
            fetchData();
        }, [fetchData])
    );

    useEffect(() => {
        const subCompany = DeviceEventEmitter.addListener(SyncEvents.COMPANY_UPDATED, (detail: any) => {
            if (!detail?.id || String(detail.id) === String(id)) {
                fetchData(true);
            }
        });
        const subAct = DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, () => {
            fetchData(true);
        });
        return () => {
            subCompany.remove();
            subAct.remove();
        };
    }, [id, fetchData]);

    if (loading) {
        return (
            <View style={[styles.container, { backgroundColor: theme.background }]}>
                <DetailSkeleton />
            </View>
        );
    }

    if (accessDenied) {
        return (
            <View style={[styles.stateCenter, { backgroundColor: theme.background }]}>
                <View style={[styles.stateBadge, { backgroundColor: "#EF444415" }]}>
                    <Ionicons name="lock-closed-outline" size={30} color="#EF4444" />
                </View>
                <Text style={[styles.stateTitle, { color: theme.text }]}>Access Denied (403)</Text>
                <Text style={[styles.stateSubtitle, { color: theme.textSecondary }]}>
                    Your role or team scope does not permit viewing this company profile.
                </Text>
                <TouchableOpacity
                    style={styles.stateBtn}
                    onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/companies"))}
                >
                    <Text style={styles.stateBtnText}>Back to Companies</Text>
                </TouchableOpacity>
            </View>
        );
    }

    if (notFound || !company) {
        return (
            <View style={[styles.stateCenter, { backgroundColor: theme.background }]}>
                <View style={[styles.stateBadge, { backgroundColor: "#64748B18" }]}>
                    <Ionicons name="business-outline" size={30} color={theme.textLight} />
                </View>
                <Text style={[styles.stateTitle, { color: theme.text }]}>Company not found</Text>
                <Text style={[styles.stateSubtitle, { color: theme.textSecondary }]}>
                    This company record may have been removed or merged.
                </Text>
                <TouchableOpacity
                    style={styles.stateBtn}
                    onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/companies"))}
                >
                    <Text style={styles.stateBtnText}>Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    const effectiveCanEdit = workspacePerms && typeof workspacePerms.canEdit === "boolean" ? workspacePerms.canEdit : canEditCompany;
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
        ...(canCreateActivity
            ? [
                  {
                      key: "activity",
                      label: "Activity",
                      icon: "calendar-outline" as const,
                      color: "#A78BFA",
                      onPress: () => router.push(`/add-activity?id=${id}&type=Company`),
                  },
              ]
            : []),
    ];

    const quickAddOptions = [
        ...(canCreateActivity
            ? [
                  {
                      key: "activity",
                      label: "Log Activity",
                      subtitle: "Record a meeting, call, or follow-up",
                      icon: "time-outline" as const,
                      color: "#2563EB",
                      onPress: () => router.push(`/add-activity?id=${id}&type=Company`),
                  },
              ]
            : []),
        ...(effectiveCanEdit
            ? [
                  {
                      key: "employee",
                      label: "Add Employee",
                      subtitle: "Link a point of contact to this company",
                      icon: "person-add-outline" as const,
                      color: "#10B981",
                      onPress: () => router.push(`/add-employee?companyId=${id}`),
                  },
                  {
                      key: "edit",
                      label: "Edit Company",
                      subtitle: "Update GST, PAN, offices, partner terms, or signatory",
                      icon: "create-outline" as const,
                      color: "#8B5CF6",
                      onPress: () => router.push(`/add-company?id=${id}`),
                  },
              ]
            : []),
    ];

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Company Details"
                onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/companies"))}
                onEdit={effectiveCanEdit ? () => router.push(`/add-company?id=${id}`) : undefined}
                name={company.name}
                code={
                    company.gstNumber
                        ? `GST: ${company.gstNumber}`
                        : company.panNumber
                        ? `PAN: ${company.panNumber}`
                        : `#${String(id).slice(-6).toUpperCase()}`
                }
                badgeLabel={companyTypeLabel !== "—" ? companyTypeLabel : company.relationshipType || undefined}
                badgeColor="#2563EB"
                scoreValue={typeof company.partnerScore === "number" ? company.partnerScore : undefined}
                scoreColor={company.partnerScore >= 75 ? "#10B981" : company.partnerScore >= 45 ? "#F59E0B" : "#EF4444"}
                stageLabel={
                    [
                        industryLabel !== "—" ? industryLabel : "",
                        company.isPreferredPartner ? "Preferred Partner" : "",
                        company.isVerifiedBroker ? "Verified" : "",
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
                        onAddActivity={canCreateActivity ? () => router.push(`/add-activity?id=${id}&type=Company`) : undefined}
                    />
                </View>

                {/* 1. Overview */}
                <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <CompanyOverviewSections
                            company={company}
                            stats={stats}
                            commercial={commercial}
                            getLookupValue={getLookupValue}
                            findUser={findUser}
                            findTeam={findTeam}
                            onCallPhone={(phone) => trackCall(phone, String(id), "Company", company.name)}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 2. Commercial & KYC Vault */}
                <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <CompanyCommercialVaultTab
                            company={company}
                            commercial={commercial}
                            documents={documents}
                            canEdit={effectiveCanEdit}
                            onEditAgreement={() => router.push(`/add-company?id=${id}`)}
                            onDocumentsChanged={(nextDocs) => {
                                setDocuments(nextDocs);
                                setCompany((prev: any) => (prev ? { ...prev, documents: nextDocs } : prev));
                            }}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 3. Multi-Office Addresses */}
                <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <CompanyAddressSections company={company} getLookupValue={getLookupValue} />
                    </ScrollView>
                </LazyDetailTab>

                {/* 4. Employees */}
                <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title="Employees / Key Contacts"
                                icon="people-outline"
                                color="#2563EB"
                                count={employees.length}
                                rightElement={
                                    effectiveCanEdit ? (
                                        <TouchableOpacity
                                            style={styles.headerAddPill}
                                            onPress={() => router.push(`/add-employee?companyId=${id}`)}
                                            activeOpacity={0.75}
                                        >
                                            <Text style={styles.headerAddPillText}>+ Add Employee</Text>
                                        </TouchableOpacity>
                                    ) : undefined
                                }
                            />
                            {employees.length === 0 ? (
                                <DetailEmptyBox icon="people-outline" message="No employees linked to this company." />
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
                                                    backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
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
                                                    <Text style={[styles.matchProject, { color: theme.textSecondary }]}>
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

                {/* 5. Deals */}
                <LazyDetailTab
                    active={shouldRenderTab(5)}
                    width={appWidth}
                    style={styles.tabContent}
                    error={tabErrors.deals || tabErrors.assets}
                    onRetry={() => fetchData(true)}
                >
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader title="Associated Deals" icon="wallet-outline" color="#10B981" count={deals.length} />
                            {deals.length === 0 ? (
                                <DetailEmptyBox icon="wallet-outline" message="No deals found for this company." />
                            ) : (
                                deals.map((d, i) => {
                                    const partyName =
                                        d.owner?.fullName ||
                                        [d.owner?.name, d.owner?.surname].filter(Boolean).join(" ").trim() ||
                                        d.ownerName ||
                                        d.associatedContact?.fullName ||
                                        d.associatedContact?.name ||
                                        d.associateName ||
                                        "";
                                    const invObj = d.inventoryId && typeof d.inventoryId === "object" ? d.inventoryId : null;
                                    const unitNoVal = String(
                                        d.unitNo ||
                                            d.unitNumber ||
                                            d.propertyNo ||
                                            invObj?.unitNo ||
                                            invObj?.unitNumber ||
                                            invObj?.unitName ||
                                            invObj?.flatNo ||
                                            invObj?.plotNo ||
                                            ""
                                    ).trim();
                                    const blockVal = String(d.block || invObj?.block || invObj?.tower || "").trim();
                                    const unitDisplay = unitNoVal
                                        ? blockVal
                                            ? `${blockVal} • Unit ${unitNoVal}`
                                            : `Unit ${unitNoVal}`
                                        : "";
                                    const projTitle = d.projectId?.name || d.projectName?.name || lv(d.projectName) || invObj?.projectName || "Project";
                                    const dealPrice = d.closingDetails?.closingPrice ?? d.price ?? d.quotePrice ?? d.amount ?? 0;
                                    const dealStageStr = String(lv(d.stage || "Pending"));
                                    return (
                                        <TouchableOpacity
                                            key={d._id || i}
                                            style={[
                                                styles.listItemCard,
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
                                            ]}
                                            onPress={() => router.push(`/deal-detail?id=${d._id}`)}
                                        >
                                            <View style={styles.listItemHeader}>
                                                <Text style={[styles.listItemTitle, { color: theme.text }]}>
                                                    {d.dealId || `Deal #${d._id?.substring(d._id.length - 6).toUpperCase()}`}
                                                </Text>
                                                <View
                                                    style={[
                                                        styles.statusPill,
                                                        { backgroundColor: /closed/i.test(dealStageStr) ? "#10B98118" : "#2563EB18" },
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.statusPillText,
                                                            { color: /closed/i.test(dealStageStr) ? "#059669" : "#2563EB" },
                                                        ]}
                                                    >
                                                        {dealStageStr.toUpperCase()}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.listItemSub, { color: theme.textSecondary }]}>
                                                {[projTitle !== "—" ? projTitle : "Project", unitDisplay, partyName]
                                                    .filter(Boolean)
                                                    .join(" · ")}
                                            </Text>
                                            <Text style={[styles.listItemPrice, { color: isDark ? "#60A5FA" : "#0B1E3D" }]}>
                                                {formatCurrency(dealPrice)}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </DetailCard>
                    </ScrollView>
                </LazyDetailTab>

                {/* 6. Leads */}
                <LazyDetailTab active={shouldRenderTab(6)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <CompanyLeadsAndBookingsTabs
                            mode="leads"
                            items={leads}
                            getLookupValue={getLookupValue}
                            onOpenLead={(leadId) => router.push(`/lead-detail?id=${leadId}` as any)}
                            onOpenBooking={() => {}}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 7. Bookings */}
                <LazyDetailTab active={shouldRenderTab(7)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <CompanyLeadsAndBookingsTabs
                            mode="bookings"
                            items={bookings}
                            getLookupValue={getLookupValue}
                            onOpenLead={() => {}}
                            onOpenBooking={(bookingId) => router.push(`/booking-detail?id=${bookingId}` as any)}
                        />
                    </ScrollView>
                </LazyDetailTab>

                {/* 8. Inventory (Owned & Associated, No Price) */}
                <LazyDetailTab
                    active={shouldRenderTab(8)}
                    width={appWidth}
                    style={styles.tabContent}
                    error={tabErrors.inventory || tabErrors.assets}
                    onRetry={() => fetchData(true)}
                >
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader title="Owned Inventory" icon="home-outline" color="#2563EB" count={ownedInventory.length} />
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
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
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
                                                        { backgroundColor: statusText === "Available" ? "#10B98118" : "#EF444418" },
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.statusPillText,
                                                            { color: statusText === "Available" ? "#059669" : "#DC2626" },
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
                            <DetailSectionHeader title="Associated Inventory" icon="grid-outline" color="#4F46E5" count={associateInventory.length} />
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
                                                { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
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
                                                            { backgroundColor: statusText === "Available" ? "#10B98118" : "#EF444418" },
                                                        ]}
                                                    >
                                                        <Text
                                                            style={[
                                                                styles.statusPillText,
                                                                { color: statusText === "Available" ? "#059669" : "#DC2626" },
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

                {/* 9. Projects */}
                <LazyDetailTab active={shouldRenderTab(9)} width={appWidth} style={styles.tabContent} error={tabErrors.projects} onRetry={() => fetchData(true)}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader title="Developer Projects" icon="layers-outline" color="#8B5CF6" count={projects.length} />
                            {projects.length === 0 ? (
                                <DetailEmptyBox icon="layers-outline" message="No projects listed." />
                            ) : (
                                projects.map((p, i) => (
                                    <TouchableOpacity
                                        key={p._id || i}
                                        style={[
                                            styles.listItemCard,
                                            { backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC", borderColor: theme.border },
                                        ]}
                                        onPress={() => router.push(`/project-detail?id=${p._id}`)}
                                    >
                                        <View style={styles.listItemHeader}>
                                            <Text style={[styles.listItemTitle, { color: theme.text }]}>{p.name}</Text>
                                            <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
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

                {/* 10. Corporate Rental Portfolio */}
                <LazyDetailTab active={shouldRenderTab(10)} width={appWidth} style={styles.tabContent}>
                    <ScrollView contentContainerStyle={styles.innerScroll} showsVerticalScrollIndicator={false}>
                        <DetailCard>
                            <DetailSectionHeader
                                title={`Corporate Rental Portfolio (${rentalSummary?.contactCount ?? 0} Linked Contacts)`}
                                icon="key-outline"
                                color="#0F766E"
                                count={(rentalSummary?.tenancies?.length || 0) + (rentalSummary?.mandates?.length || 0)}
                            />
                            <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
                                <View
                                    style={[
                                        styles.listItemCard,
                                        { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F0FDFA" },
                                    ]}
                                >
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Mandates</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#0F766E" }}>{rentalSummary?.mandates?.length || 0}</Text>
                                </View>
                                <View
                                    style={[
                                        styles.listItemCard,
                                        { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#EFF6FF" },
                                    ]}
                                >
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Leases</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#1D4ED8" }}>{rentalSummary?.tenancies?.length || 0}</Text>
                                </View>
                                <View
                                    style={[
                                        styles.listItemCard,
                                        { flex: 1, marginBottom: 0, borderColor: theme.border, backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F5F3FF" },
                                    ]}
                                >
                                    <Text style={{ fontSize: 11, color: theme.textLight, fontWeight: "700" }}>Statements</Text>
                                    <Text style={{ fontSize: 18, fontWeight: "900", color: "#6D28D9" }}>{rentalSummary?.statements?.length || 0}</Text>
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
                                                <Text style={{ fontSize: 11, fontWeight: "800", color: "#059669" }}>{t.status || "Active"}</Text>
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
                                                <Text style={{ fontSize: 11, fontWeight: "800", color: "#0F766E" }}>{m.status || "Draft"}</Text>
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

            {quickAddOptions.length > 0 && (
                <TouchableOpacity
                    style={[styles.fab, { backgroundColor: "#5B5CE6", shadowColor: "#5B5CE6" }]}
                    onPress={() => setIsQuickAddOpen(true)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Quick add action"
                >
                    <Ionicons name="add" size={28} color="#fff" />
                </TouchableOpacity>
            )}

            <QuickAddActionModal
                visible={isQuickAddOpen}
                onClose={() => setIsQuickAddOpen(false)}
                title="Company Quick Actions"
                options={quickAddOptions}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    stateCenter: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 28, gap: 10 },
    stateBadge: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 4 },
    stateTitle: { fontSize: 18, fontWeight: "800", textAlign: "center" },
    stateSubtitle: { fontSize: 13.5, textAlign: "center", lineHeight: 20, marginBottom: 8 },
    stateBtn: { backgroundColor: "#2563EB", paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12 },
    stateBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
    tabContent: { flex: 1 },
    innerScroll: { paddingHorizontal: 10, paddingTop: 12, paddingBottom: 100 },

    headerAddPill: {
        backgroundColor: "#2563EB15",
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    headerAddPillText: { color: "#2563EB", fontSize: 11.5, fontWeight: "700" },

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
