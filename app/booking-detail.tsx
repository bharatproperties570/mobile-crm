import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Animated,
    Linking,
    Platform,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useAppWidth } from "@/utils/responsive";
import { useDetailTabSync } from "@/hooks/useDetailTabSync";
import DetailHeroHeader, { type HeroActionItem } from "@/components/detail/DetailHeroHeader";
import {
    DetailCard,
    DetailInfoRow,
    DetailSectionHeader,
    LazyDetailTab,
} from "@/components/detail/DetailPrimitives";
import { closeBooking, deleteBooking, getBookingById } from "@/services/bookings.service";
import { printBookingDocument, type BookingDocumentType } from "@/utils/bookingPrint";
import PaymentScheduleDrawer from "./(tabs)/bookings/PaymentScheduleDrawer";
import { BookingTenancyWorkspace } from "@/components/rental/BookingTenancyWorkspace";

const TABS = ["Overview", "Parties", "Payments", "Commission", "Documents", "Tenancy"];

const STATUS_COLORS: Record<string, string> = {
    Booked: "#2563EB",
    Agreement: "#8B5CF6",
    Registry: "#10B981",
    Pending: "#F59E0B",
    Cancelled: "#EF4444",
    Closed: "#10B981",
};

const DOC_TYPES: Array<{ type: BookingDocumentType; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap; color: string }> = [
    { type: "Short Agreement", title: "Token (Short Agreement)", subtitle: "Preliminary booking & token memo", icon: "document-text-outline", color: "#6366F1" },
    { type: "Sale Agreement", title: "Detailed Sale Agreement", subtitle: "Full legal agreement for registry", icon: "newspaper-outline", color: "#2563EB" },
    { type: "Token Receipt", title: "Token / Payment Receipt", subtitle: "Acknowledge verified customer payments", icon: "receipt-outline", color: "#10B981" },
    { type: "Demand Letter", title: "Demand Letter", subtitle: "Installment / milestone payment notice", icon: "mail-outline", color: "#F59E0B" },
    { type: "Brokerage Invoice", title: "Brokerage Invoice", subtitle: "Facilitation & commission bill", icon: "wallet-outline", color: "#8B5CF6" },
];

function fmtCurrency(amount: any) {
    const num = Number(amount || 0);
    if (!Number.isFinite(num) || num === 0) return "₹0";
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(num);
}

function fmtDate(raw: any) {
    if (!raw) return "—";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return "—";
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function resolveLabel(val: any, getLookupValue?: (type: string, id: any) => string, findUser?: (id: string) => any): string {
    if (val === null || val === undefined) return "—";
    if (typeof val === "object") {
        const direct = val.lookup_value || val.fullName || val.name || val.title || val.unitNumber || val.unitNo;
        if (direct) return String(direct);
        if (val._id && getLookupValue) {
            const lk = getLookupValue("", String(val._id));
            if (lk && lk !== String(val._id)) return lk;
        }
        return "—";
    }
    const str = String(val).trim();
    if (!str) return "—";
    if (/^[a-f\d]{24}$/i.test(str)) {
        const u = findUser?.(str);
        if (u) return String(u.fullName || u.name || "Team Member");
        const lk = getLookupValue?.("", str);
        if (lk && lk !== str && lk !== "—") return lk;
        return "—";
    }
    return str;
}

export default function BookingDetailScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id?: string }>();
    const bookingId = String(id || "").trim();

    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const appWidth = useAppWidth();
    const { getLookupValue } = useLookup();
    const { findUser } = useUsers();

    const [booking, setBooking] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [drawerVisible, setDrawerVisible] = useState(false);
    const [closingBusy, setClosingBusy] = useState(false);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const hasRenderedRef = useRef(false);

    const {
        activeTab,
        shouldRenderTab,
        tabScrollViewRef,
        contentScrollViewRef,
        onTabPress,
        scrollProps,
    } = useDetailTabSync({ tabCount: TABS.length, pageWidth: appWidth });

    const loadBooking = useCallback(async (isRefresh = false) => {
        if (!bookingId) {
            setError("Missing booking ID.");
            setLoading(false);
            return;
        }
        const cacheKey = `@cache_booking_detail_${bookingId}`;
        if (!isRefresh && !hasRenderedRef.current) {
            try {
                const cached = await AsyncStorage.getItem(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (parsed?._id) {
                        setBooking(parsed);
                        setLoading(false);
                        hasRenderedRef.current = true;
                        Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
                    }
                }
            } catch {
                // Ignore cache read error
            }
        }
        try {
            if (isRefresh) setRefreshing(true);
            setError(null);
            const res = await getBookingById(bookingId);
            const doc = res?.data || res;
            if (!doc || !doc._id) {
                throw new Error(res?.message || "Booking not found.");
            }
            setBooking(doc);
            if (!hasRenderedRef.current) {
                hasRenderedRef.current = true;
                Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
            }
            AsyncStorage.setItem(cacheKey, JSON.stringify(doc)).catch(() => {});
        } catch (err: any) {
            if (!hasRenderedRef.current) {
                setError(err?.response?.data?.message || err?.message || "Failed to load booking details.");
            }
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [bookingId, fadeAnim]);

    useEffect(() => {
        loadBooking(false);
    }, [loadBooking]);

    useFocusEffect(
        useCallback(() => {
            if (hasRenderedRef.current) loadBooking(false);
        }, [loadBooking])
    );

    const handleCloseBooking = useCallback(() => {
        if (!booking?._id) return;
        const doClose = async () => {
            setClosingBusy(true);
            try {
                await closeBooking(String(booking._id), { closingDate: new Date().toISOString().split("T")[0] });
                Alert.alert("Booking Closed", "Booking has been marked closed cleanly.");
                loadBooking(true);
            } catch (err: any) {
                Alert.alert("Close Failed", err?.response?.data?.message || err?.message || "Could not close booking.");
            } finally {
                setClosingBusy(false);
            }
        };
        if (Platform.OS === "web") {
            if (typeof window !== "undefined" && window.confirm("Mark this booking as Closed after final settlement & handover?")) {
                doClose();
            }
            return;
        }
        Alert.alert(
            "Close Booking",
            "Mark this booking as Closed after final settlement & handover?",
            [
                { text: "Cancel", style: "cancel" },
                { text: "Close Booking", onPress: doClose },
            ]
        );
    }, [booking?._id, loadBooking]);

    const handleDeleteBooking = useCallback(() => {
        if (!booking?._id) return;
        const doDelete = async () => {
            try {
                await deleteBooking(String(booking._id));
                Alert.alert("Deleted", "Booking deleted successfully.");
                router.back();
            } catch (err: any) {
                Alert.alert("Delete Failed", err?.response?.data?.message || err?.message || "Could not delete booking.");
            }
        };
        if (Platform.OS === "web") {
            if (typeof window !== "undefined" && window.confirm("Delete this booking permanently?")) {
                doDelete();
            }
            return;
        }
        Alert.alert("Delete Booking", "Delete this booking permanently?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: doDelete },
        ]);
    }, [booking?._id, router]);

    const buyerName = useMemo(() => {
        if (!booking) return "Valued Buyer";
        const leadFull = [booking.lead?.firstName, booking.lead?.lastName, booking.lead?.name, booking.lead?.surname]
            .filter(Boolean)
            .join(" ")
            .trim();
        return booking.customer?.buyer?.name || leadFull || booking.lead?.fullName || "Valued Buyer";
    }, [booking]);

    const buyerPhone = booking?.customer?.buyer?.mobile || booking?.lead?.mobile || "";
    const buyerEmail = booking?.customer?.buyer?.email || booking?.lead?.email || "";
    const sellerObj = booking?.seller || booking?.property?.owners?.[0]?.contact || booking?.property?.owners?.[0];
    const sellerName = useMemo(() => {
        if (!sellerObj) return "—";
        const full = [sellerObj.name, sellerObj.surname].filter(Boolean).join(" ").trim();
        return full || sellerObj.fullName || "—";
    }, [sellerObj]);

    const dealValue = Number(booking?.financials?.dealValue ?? booking?.totalDealAmount ?? 0);
    const totalPaid = Number(booking?.financials?.totalPaidAmount ?? booking?.totalPaidAmount ?? 0);
    const totalBalance = Number(booking?.financials?.totalBalanceAmount ?? booking?.totalBalanceAmount ?? Math.max(0, dealValue - totalPaid));
    const progressPct = dealValue > 0 ? Math.min(100, Math.round((totalPaid / dealValue) * 100)) : 0;

    const status = String(booking?.status || "Pending");
    const statusColor = STATUS_COLORS[status] || accents.primary;
    const isClosable = status !== "Registry" && status !== "Cancelled" && status !== "Closed" && !booking?.closingDetails?.isClosed;

    const projectName = resolveLabel(booking?.property?.projectId || booking?.project, getLookupValue, findUser);
    const unitNo = booking?.unitNumber || booking?.property?.unitNumber || booking?.property?.unitNo || "—";

    const scheduleRows = useMemo(
        () => (Array.isArray(booking?.paymentSchedule) ? booking.paymentSchedule : []),
        [booking?.paymentSchedule]
    );

    const actions: HeroActionItem[] = useMemo(() => {
        const list: HeroActionItem[] = [];
        if (buyerPhone) {
            list.push({
                key: "call",
                label: "Call Buyer",
                icon: "call-outline",
                color: "#10B981",
                onPress: () => Linking.openURL(`tel:${buyerPhone}`),
            });
        }
        list.push({
            key: "pay",
            label: "Payment / Comm.",
            icon: "cash-outline",
            color: accents.primary,
            onPress: () => setDrawerVisible(true),
        });
        list.push({
            key: "docs",
            label: "Documents",
            icon: "document-text-outline",
            color: "#8B5CF6",
            onPress: () => onTabPress(4),
        });
        if (isClosable) {
            list.push({
                key: "close",
                label: closingBusy ? "Closing..." : "Close Booking",
                icon: "checkmark-done-outline",
                color: "#059669",
                onPress: handleCloseBooking,
            });
        }
        return list;
    }, [buyerPhone, accents.primary, onTabPress, isClosable, closingBusy, handleCloseBooking]);

    if (loading && !booking) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color={accents.primary} />
            </View>
        );
    }

    if (error && !booking) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background, padding: 24 }]}>
                <Ionicons name="alert-circle-outline" size={44} color="#EF4444" />
                <Text style={{ color: theme.text, fontSize: 16, fontWeight: "800", marginTop: 12, textAlign: "center" }}>
                    {error}
                </Text>
                <TouchableOpacity
                    onPress={() => loadBooking(true)}
                    style={{ marginTop: 16, backgroundColor: accents.primary, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 }}
                >
                    <Text style={{ color: "#FFFFFF", fontWeight: "800" }}>Retry</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <DetailHeroHeader
                title="Booking Details"
                onBack={() => router.back()}
                onEdit={() => router.push({ pathname: "/add-booking", params: { id: bookingId } })}
                onDelete={handleDeleteBooking}
                name={buyerName}
                nameTag={booking?.type || "Sale"}
                code={booking?.applicationNo || `#${bookingId.slice(-6).toUpperCase()}`}
                badgeLabel={status.toUpperCase()}
                badgeColor={statusColor}
                stageLabel={unitNo !== "—" ? `${projectName !== "—" ? `${projectName} · ` : ""}${unitNo}` : projectName}
                stageDotColor={statusColor}
                phonesText={buyerPhone || undefined}
                onPhonePress={buyerPhone ? () => Linking.openURL(`tel:${buyerPhone}`) : undefined}
                emailsText={buyerEmail || undefined}
                addressText={booking?.remarks || undefined}
                actions={actions}
                lastActivityText={`Booked: ${fmtDate(booking?.bookingDate || booking?.createdAt)}`}
                tabs={TABS}
                activeTab={activeTab}
                onTabPress={onTabPress}
                tabScrollViewRef={tabScrollViewRef}
            />

            <Animated.View style={[styles.flex, { opacity: fadeAnim }]}>
                <ScrollView
                    ref={contentScrollViewRef}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    {...scrollProps}
                    style={styles.flex}
                >
                    {/* 0. Overview */}
                    <LazyDetailTab active={shouldRenderTab(0)} width={appWidth} style={styles.tabPage}>
                        <ScrollView
                            contentContainerStyle={styles.innerScroll}
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadBooking(true)} tintColor={accents.primary} />}
                        >
                            <DetailCard>
                                <DetailSectionHeader title="Financial Snapshot" icon="cash-outline" color="#10B981" />
                                <DetailInfoRow label="Total Deal Value" value={fmtCurrency(dealValue)} accent />
                                <DetailInfoRow label="Total Paid" value={fmtCurrency(totalPaid)} iconColor="#10B981" />
                                <DetailInfoRow label="Balance Due" value={fmtCurrency(totalBalance)} iconColor="#EF4444" />
                                <DetailInfoRow label="Collection Progress" value={`${progressPct}%`} />
                                <DetailInfoRow label="Token Amount" value={booking?.tokenAmount ? fmtCurrency(booking.tokenAmount) : undefined} />
                                <DetailInfoRow label="Agreement Amount" value={booking?.agreementAmount ? fmtCurrency(booking.agreementAmount) : undefined} />
                                <DetailInfoRow label="Agreement Date" value={fmtDate(booking?.agreementDate)} />
                                <DetailInfoRow label="Final Payment Date" value={fmtDate(booking?.finalPaymentDate)} />
                            </DetailCard>

                            <DetailCard>
                                <DetailSectionHeader title="Property & Application" icon="business-outline" color={accents.primary} />
                                <DetailInfoRow label="Application No." value={booking?.applicationNo || `#${bookingId.slice(-6).toUpperCase()}`} />
                                <DetailInfoRow label="Booking Type" value={booking?.type || "Sale"} />
                                <DetailInfoRow label="Booking Date" value={fmtDate(booking?.bookingDate || booking?.createdAt)} />
                                <DetailInfoRow label="Status" value={status} />
                                <DetailInfoRow label="Project" value={projectName} />
                                <DetailInfoRow label="Unit Number" value={unitNo} />
                                <DetailInfoRow label="Remarks" value={booking?.remarks} />

                                <View style={styles.quickLinkRow}>
                                    {booking?.property?._id && (
                                        <TouchableOpacity
                                            style={[styles.linkPill, { borderColor: theme.border, backgroundColor: isDark ? "#1E293B" : "#F8FAFC" }]}
                                            onPress={() => router.push({ pathname: "/inventory-detail", params: { id: String(booking.property._id) } })}
                                        >
                                            <Ionicons name="home-outline" size={14} color={accents.primary} />
                                            <Text style={[styles.linkText, { color: accents.primary }]}>Open Inventory</Text>
                                        </TouchableOpacity>
                                    )}
                                    {(booking?.dealId?._id || booking?.deal) && (
                                        <TouchableOpacity
                                            style={[styles.linkPill, { borderColor: theme.border, backgroundColor: isDark ? "#1E293B" : "#F8FAFC" }]}
                                            onPress={() => router.push({ pathname: "/deal-detail", params: { id: String(booking.dealId?._id || booking.deal) } })}
                                        >
                                            <Ionicons name="briefcase-outline" size={14} color={accents.primary} />
                                            <Text style={[styles.linkText, { color: accents.primary }]}>Open Deal</Text>
                                        </TouchableOpacity>
                                    )}
                                    {(booking?.rentalBookingMeta?.tenancyId || booking?.tenancyId || ['Rent', 'Lease', 'Rental'].includes(String(booking?.type || ''))) && (
                                        <TouchableOpacity
                                            style={[styles.linkPill, { borderColor: "#0F766E", backgroundColor: isDark ? "rgba(15,118,110,0.18)" : "#F0FDFA" }]}
                                            onPress={() => onTabPress(TABS.indexOf("Tenancy"))}
                                        >
                                            <Ionicons name="key-outline" size={14} color="#0F766E" />
                                            <Text style={[styles.linkText, { color: "#0F766E" }]}>Open Rental Tenancy Workspace</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </DetailCard>
                        </ScrollView>
                    </LazyDetailTab>

                    {/* 1. Parties */}
                    <LazyDetailTab active={shouldRenderTab(1)} width={appWidth} style={styles.tabPage}>
                        <ScrollView contentContainerStyle={styles.innerScroll}>
                            <DetailCard>
                                <DetailSectionHeader title="Buyer / Lead Profile" icon="person-outline" color="#2563EB" />
                                <DetailInfoRow label="Buyer Name" value={buyerName} accent />
                                <DetailInfoRow label="Phone" value={buyerPhone || "—"} />
                                <DetailInfoRow label="Email" value={buyerEmail || "—"} />
                                {booking?.lead?._id && (
                                    <TouchableOpacity
                                        style={[styles.linkPill, { alignSelf: "flex-start", marginTop: 10, borderColor: theme.border }]}
                                        onPress={() => router.push({ pathname: "/lead-detail", params: { id: String(booking.lead._id) } })}
                                    >
                                        <Ionicons name="open-outline" size={14} color={accents.primary} />
                                        <Text style={[styles.linkText, { color: accents.primary }]}>View Lead Record</Text>
                                    </TouchableOpacity>
                                )}
                            </DetailCard>

                            <DetailCard>
                                <DetailSectionHeader title="Seller / Owner Profile" icon="person-circle-outline" color="#10B981" />
                                <DetailInfoRow label="Owner / Seller" value={sellerName} accent />
                                <DetailInfoRow label="Phone" value={sellerObj?.phones?.[0]?.number || sellerObj?.mobile || "—"} />
                                <DetailInfoRow label="Email" value={sellerObj?.emails?.[0]?.address || sellerObj?.email || "—"} />
                                {sellerObj?._id && (
                                    <TouchableOpacity
                                        style={[styles.linkPill, { alignSelf: "flex-start", marginTop: 10, borderColor: theme.border }]}
                                        onPress={() => router.push({ pathname: "/contact-detail", params: { id: String(sellerObj._id) } })}
                                    >
                                        <Ionicons name="open-outline" size={14} color={accents.primary} />
                                        <Text style={[styles.linkText, { color: accents.primary }]}>View Contact Record</Text>
                                    </TouchableOpacity>
                                )}
                            </DetailCard>

                            <DetailCard>
                                <DetailSectionHeader title="Team & Channel Partner" icon="people-outline" color="#8B5CF6" />
                                <DetailInfoRow label="Sales Agent" value={resolveLabel(booking?.salesAgent, getLookupValue, findUser)} />
                                <DetailInfoRow
                                    label="Channel Partner"
                                    value={booking?.isChannelPartnerEnabled ? resolveLabel(booking?.channelPartner, getLookupValue, findUser) : "Direct"}
                                />
                                <DetailInfoRow label="Partner Side" value={booking?.isChannelPartnerEnabled ? booking?.partnerSide : undefined} />
                            </DetailCard>
                        </ScrollView>
                    </LazyDetailTab>

                    {/* 2. Payments */}
                    <LazyDetailTab active={shouldRenderTab(2)} width={appWidth} style={styles.tabPage}>
                        <ScrollView contentContainerStyle={styles.innerScroll}>
                            <TouchableOpacity
                                style={[styles.primaryCta, { backgroundColor: accents.primary }]}
                                onPress={() => setDrawerVisible(true)}
                            >
                                <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
                                <Text style={styles.primaryCtaText}>Record Payment / Edit Schedule</Text>
                            </TouchableOpacity>

                            {scheduleRows.length === 0 ? (
                                <DetailCard>
                                    <DetailSectionHeader title="Payment Schedule" icon="calendar-outline" color="#64748B" />
                                    <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                                        No installment rows configured yet. Tap "Record Payment / Edit Schedule" above to add installments or record payments.
                                    </Text>
                                </DetailCard>
                            ) : (
                                scheduleRows.map((sch: any, idx: number) => {
                                    const dueAmt = Number(sch.dueAmount || 0);
                                    const paidAmt = Number(sch.paidAmount || 0);
                                    const isPaid = sch.status === "Paid" || (dueAmt > 0 && paidAmt >= dueAmt);
                                    const badgeColor = isPaid ? "#10B981" : paidAmt > 0 ? "#F59E0B" : "#EF4444";
                                    return (
                                        <DetailCard key={sch._id || idx}>
                                            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                                                <Text style={{ fontSize: 15, fontWeight: "800", color: theme.text }}>
                                                    {sch.label || sch.paymentPurpose || `Installment #${idx + 1}`}
                                                </Text>
                                                <View style={{ backgroundColor: badgeColor + "18", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                                                    <Text style={{ color: badgeColor, fontSize: 11, fontWeight: "800" }}>
                                                        {(sch.status || (isPaid ? "Paid" : "Pending")).toUpperCase()}
                                                    </Text>
                                                </View>
                                            </View>
                                            <DetailInfoRow label="Due Amount" value={fmtCurrency(dueAmt)} />
                                            <DetailInfoRow label="Paid Amount" value={fmtCurrency(paidAmt)} accent />
                                            <DetailInfoRow label="Due Date" value={fmtDate(sch.dueDate)} />
                                            <DetailInfoRow label="Paid Date" value={fmtDate(sch.paidDate)} />
                                            <DetailInfoRow label="Payment Mode" value={sch.paymentMode} />
                                            <DetailInfoRow label="Reference" value={sch.referenceNo} />
                                        </DetailCard>
                                    );
                                })
                            )}
                        </ScrollView>
                    </LazyDetailTab>

                    {/* 3. Commission & Closing */}
                    <LazyDetailTab active={shouldRenderTab(3)} width={appWidth} style={styles.tabPage}>
                        <ScrollView contentContainerStyle={styles.innerScroll}>
                            <DetailCard>
                                <DetailSectionHeader title="Brokerage & Incentive Split" icon="pie-chart-outline" color="#8B5CF6" />
                                <DetailInfoRow
                                    label="Seller Brokerage"
                                    value={booking?.sellerBrokeragePercent ? `${booking.sellerBrokeragePercent}% (${fmtCurrency(booking?.sellerBrokerageAmount)})` : fmtCurrency(booking?.sellerBrokerageAmount)}
                                />
                                <DetailInfoRow
                                    label="Buyer Brokerage"
                                    value={booking?.buyerBrokeragePercent ? `${booking.buyerBrokeragePercent}% (${fmtCurrency(booking?.buyerBrokerageAmount)})` : fmtCurrency(booking?.buyerBrokerageAmount)}
                                />
                                <DetailInfoRow label="Total Commission" value={fmtCurrency(booking?.totalCommissionAmount ?? booking?.financials?.totalCommission)} accent />
                                <DetailInfoRow
                                    label="Executive Incentive"
                                    value={booking?.executiveIncentivePercent ? `${booking.executiveIncentivePercent}% (${fmtCurrency(booking?.executiveIncentiveAmount)})` : fmtCurrency(booking?.executiveIncentiveAmount)}
                                />
                            </DetailCard>

                            <DetailCard>
                                <DetailSectionHeader title="Closing & Registry Status" icon="checkmark-done-circle-outline" color="#10B981" />
                                <DetailInfoRow label="Current Stage" value={status} />
                                <DetailInfoRow label="Closed" value={booking?.closingDetails?.isClosed ? "Yes" : "No"} />
                                <DetailInfoRow label="Closing Date" value={fmtDate(booking?.closingDetails?.closingDate)} />
                                <DetailInfoRow label="Closing Remarks" value={booking?.closingDetails?.remarks} />
                            </DetailCard>
                        </ScrollView>
                    </LazyDetailTab>

                    {/* 4. Documents */}
                    <LazyDetailTab active={shouldRenderTab(4)} width={appWidth} style={styles.tabPage}>
                        <ScrollView contentContainerStyle={styles.innerScroll}>
                            <DetailCard>
                                <DetailSectionHeader title="Legal & Receipt Documents" icon="documents-outline" color={accents.primary} />
                                {DOC_TYPES.map((doc) => (
                                    <TouchableOpacity
                                        key={doc.type}
                                        style={[
                                            styles.docRow,
                                            {
                                                backgroundColor: isDark ? "rgba(255,255,255,0.03)" : "#F8FAFC",
                                                borderColor: theme.border,
                                            },
                                        ]}
                                        onPress={() => printBookingDocument(bookingId, doc.type)}
                                    >
                                        <View style={[styles.docIcon, { backgroundColor: doc.color + "18" }]}>
                                            <Ionicons name={doc.icon} size={20} color={doc.color} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.text }}>{doc.title}</Text>
                                            <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 2 }}>{doc.subtitle}</Text>
                                        </View>
                                        <Ionicons name="print-outline" size={18} color={accents.primary} />
                                    </TouchableOpacity>
                                ))}
                            </DetailCard>
                        </ScrollView>
                    </LazyDetailTab>

                    {/* 5. Embedded 7-Tab Rental Tenancy Workspace */}
                    <LazyDetailTab active={shouldRenderTab(5)} width={appWidth} style={styles.tabPage}>
                        <ScrollView contentContainerStyle={styles.innerScroll}>
                            <BookingTenancyWorkspace
                                tenancyId={String(booking?.rentalBookingMeta?.tenancyId || booking?.tenancyId || "")}
                                booking={booking}
                                onUpdated={() => loadBooking(true)}
                            />
                        </ScrollView>
                    </LazyDetailTab>
                </ScrollView>
            </Animated.View>

            <PaymentScheduleDrawer
                booking={booking}
                visible={drawerVisible}
                onClose={() => setDrawerVisible(false)}
                onUpdate={() => loadBooking(true)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    flex: { flex: 1 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    tabPage: { flex: 1 },
    innerScroll: { padding: 14, paddingBottom: 90, gap: 12 },
    quickLinkRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
    linkPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
    linkText: { fontSize: 12, fontWeight: "700" },
    primaryCta: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 12 },
    primaryCtaText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
    docRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
    docIcon: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
