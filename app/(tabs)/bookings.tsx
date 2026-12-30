import { useEffect, useState, useCallback, useRef, useMemo, memo } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, Pressable, DeviceEventEmitter,
    TextInput, RefreshControl, ActivityIndicator, Animated, ScrollView, Platform, Modal, KeyboardAvoidingView, Alert, StatusBar
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { useUsers } from "@/context/UserContext";
import { useProjects } from "@/context/ProjectContext";
import api from "@/services/api";
import { closeBooking, getBookings } from "@/services/bookings.service";
import { safeApiCallSingle } from "@/services/api.helpers";
import { usePaginatedSearch, clearPaginatedSearchMemoryCache } from "@/hooks/usePaginatedSearch";
import { SyncEvents } from "@/utils/sync-events";
import ListSkeleton from "@/components/common/ListSkeleton";
import HeroSearchActionControls from "@/components/common/HeroSearchActionControls";
import HeaderAddIcon from "@/components/common/HeaderAddIcon";
import { printBookingDocument } from "@/utils/bookingPrint";
import PaymentScheduleDrawer from "./bookings/PaymentScheduleDrawer";
import BookingFilterModal from "./bookings/BookingFilterModal";
import { AccountsRentalViews, type AccountsRentalMode } from "@/components/rental/AccountsRentalViews";
import { refreshOverdueRentSchedules, expireOverdueReservations, generateRentObligations } from "@/services/rentalField.service";
import { getRentalCommandTelemetry } from "@/services/dashboard.service";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import {
    BOOKING_BUILTIN_VIEWS,
    BOOKING_SORT_OPTIONS,
    BookingFilters,
    BookingSortConfig,
    DEFAULT_BOOKING_FILTERS,
    DEFAULT_BOOKING_SORT,
    applyLocalBookingFilters,
    buildBookingApiParams,
    countActiveBookingFilters,
    getActiveBookingChips,
    removeBookingFilterChip,
    sanitizeBookingFilters,
    sortBookingsLocally,
} from "@/utils/bookingFilterUtils";

const STATUS_COLORS: Record<string, string> = {
    'Booked': '#2563EB',
    'Agreement': '#8B5CF6',
    'Registry': '#10B981',
    'Pending': '#F59E0B',
    'Cancelled': '#EF4444',
    'Hold': '#64748B'
};

function formatCurrency(amount: number) {
    if (!amount) return '₹0';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

// ==========================================
// SEGMENTED CONTROL COMPONENT
// ==========================================
function SegmentedControl({ tabs, activeTab, onTabChange, cardBg, cardBorder, accentBlue, mutedText }: any) {
    return (
        <View style={[styles.segmentedContainer, { backgroundColor: cardBg, borderBottomColor: cardBorder }]}>
            {tabs.map((tab: string) => {
                const isActive = activeTab === tab;
                return (
                    <TouchableOpacity
                        key={tab}
                        style={[styles.segmentTab, isActive && { borderBottomColor: accentBlue, borderBottomWidth: 2.5 }]}
                        onPress={() => onTabChange(tab)}
                        activeOpacity={0.7}
                    >
                        <Text style={[
                            styles.segmentText,
                            { color: isActive ? accentBlue : mutedText },
                            isActive && { fontWeight: '800' }
                        ]}>{tab}</Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

// ==========================================
// KPI CARD COMPONENT
// ==========================================
function KpiCard({ title, value, icon, color, isDark, cardBg, cardBorder, primaryText, mutedText }: any) {
    return (
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={[styles.kpiIconBox, { backgroundColor: color + (isDark ? '22' : '15') }]}>
                <Ionicons name={icon} size={18} color={color} />
            </View>
            <Text style={[styles.kpiValue, { color: primaryText }]}>{value}</Text>
            <Text style={[styles.kpiTitle, { color: mutedText }]}>{title}</Text>
        </View>
    );
}

const BOOKING_HEALTH_META: Record<string, { color: string; icon: any }> = {
    Critical: { color: '#EF4444', icon: 'alert-circle' },
    'At Risk': { color: '#F59E0B', icon: 'warning' },
    Delayed: { color: '#F97316', icon: 'time' },
    'On Track': { color: '#10B981', icon: 'checkmark-circle' },
};

function computeBookingHealth(dateStr?: string) {
    if (!dateStr) return { label: 'On Track', color: '#10B981', icon: 'checkmark-circle' as any };
    const today = new Date();
    const target = new Date(dateStr);
    if (Number.isNaN(target.getTime())) return { label: 'On Track', color: '#10B981', icon: 'checkmark-circle' as any };
    const diffDays = (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays < 0) return { label: 'Critical', color: '#EF4444', icon: 'alert-circle' as any };
    if (diffDays <= 7) return { label: 'At Risk', color: '#F59E0B', icon: 'warning' as any };
    if (diffDays <= 14) return { label: 'Delayed', color: '#F97316', icon: 'time' as any };
    return { label: 'On Track', color: '#10B981', icon: 'checkmark-circle' as any };
}

// ==========================================
// BOOKING CARD COMPONENT
// ==========================================
const BookingCard = memo(({ booking, onPress, onQuickAction, onOpenDocs, isDark, cardBg, cardBorder, subBoxBg, primaryText, mutedText, accentBlue }: { booking: any; onPress: (b: any) => void, onQuickAction: (b: any) => void, onOpenDocs: (b: any) => void, isDark: boolean, cardBg: string, cardBorder: string, subBoxBg: string, primaryText: string, mutedText: string, accentBlue: string }) => {
    const status = booking.status || booking.stage || 'Pending';
    const color = STATUS_COLORS[status] || '#2563EB';

    const fallbackHealth = computeBookingHealth(booking.dealDate || booking.bookingDate);
    const health = booking.health || fallbackHealth.label;
    const healthColor = BOOKING_HEALTH_META[health]?.color || fallbackHealth.color;
    const healthIcon = BOOKING_HEALTH_META[health]?.icon || fallbackHealth.icon;

    const dealValue = booking.financials?.dealValue ?? booking.totalDealAmount ?? 0;
    const paidAmount = booking.financials?.totalPaidAmount ?? booking.totalPaidAmount ?? 0;
    const balanceAmount = booking.financials?.totalBalanceAmount ?? booking.totalBalanceAmount ?? Math.max(0, dealValue - paidAmount);
    const progress = dealValue > 0 ? (paidAmount / dealValue) * 100 : 0;

    const project = booking.resolvedProject || booking.property?.project || booking.property?.projectName || 'General Project';
    const unit = booking.property?.unit || booking.property?.unitNo || booking.property?.unitNumber || '';
    const leadFullName = [booking.lead?.name, booking.lead?.surname].filter(Boolean).join(' ').trim();
    const clientName = booking.customer?.buyer?.name || leadFullName || booking.lead?.fullName || 'Valued Client';
    const appNoLabel = booking.applicationNo || booking.id || (booking._id ? `#${String(booking._id).slice(-6).toUpperCase()}` : "DRAFT");

    return (
        <TouchableOpacity
            style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}
            onPress={() => onPress(booking)}
            activeOpacity={0.82}
        >
            <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={[styles.appNo, { color: primaryText }]}>{appNoLabel}</Text>
                        {unit ? (
                            <View style={[styles.unitBadge, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]}>
                                <Text style={{ color: mutedText, fontSize: 10, fontWeight: '700' }}>{unit}</Text>
                            </View>
                        ) : null}
                    </View>
                    <Text style={[styles.projectName, { color: mutedText }]}>{project}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <View style={[styles.statusBadge, { backgroundColor: color + (isDark ? '22' : '15'), borderColor: color + '35', borderWidth: 1 }]}>
                        <Text style={[styles.statusText, { color }]}>{status.toUpperCase()}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: healthColor + (isDark ? '22' : '15'), paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 }}>
                        <Ionicons name={healthIcon as any} size={10} color={healthColor} />
                        <Text style={{ fontSize: 9, fontWeight: '800', color: healthColor, textTransform: 'uppercase' }}>{health}</Text>
                    </View>
                </View>
            </View>

            <View style={[styles.divider, { backgroundColor: cardBorder }]} />

            <View style={styles.clientRow}>
                <View style={[styles.avatarBox, { backgroundColor: accentBlue + (isDark ? '28' : '15'), borderColor: accentBlue + '40', borderWidth: 1 }]}>
                    <Text style={[styles.avatarText, { color: accentBlue }]}>{clientName.substring(0, 2).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={[styles.clientName, { color: primaryText }]} numberOfLines={1}>{clientName}</Text>
                    <Text style={[styles.dateText, { color: mutedText }]}>Booked on {new Date(booking.dealDate || booking.bookingDate || Date.now()).toLocaleDateString()}</Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity style={[styles.quickActionBtn, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]} onPress={() => onOpenDocs(booking)}>
                        <Ionicons name="document-text" size={14} color={primaryText} />
                        <Text style={{ color: primaryText, fontSize: 11, fontWeight: '700' }}>DOCS</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.quickActionBtn, { backgroundColor: accentBlue }]} onPress={() => onQuickAction(booking)}>
                        <Ionicons name="add" size={14} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>PAY</Text>
                    </TouchableOpacity>
                </View>
            </View>

            <View style={[styles.financeBox, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]}>
                <View style={styles.financeRow}>
                    <View>
                        <Text style={[styles.financeLabel, { color: mutedText }]}>Deal Value</Text>
                        <Text style={[styles.financeVal, { color: primaryText }]}>{formatCurrency(dealValue)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.financeLabel, { color: mutedText }]}>Paid Amount</Text>
                        <Text style={[styles.financeVal, { color: accentBlue }]}>{formatCurrency(paidAmount)}</Text>
                    </View>
                </View>

                <View style={styles.progressContainer}>
                    <View style={[styles.progressTrack, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0' }]}>
                        <View style={[styles.progressFill, { width: `${Math.min(progress, 100)}%`, backgroundColor: color }]} />
                    </View>
                    <Text style={[styles.progressText, { color: mutedText }]}>{progress.toFixed(0)}%</Text>
                </View>

                {balanceAmount > 0 && (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
                        <Text style={[styles.financeLabel, { color: isDark ? '#F87171' : STATUS_COLORS['Cancelled'] }]}>Balance Due</Text>
                        <Text style={[styles.financeVal, { color: isDark ? '#F87171' : STATUS_COLORS['Cancelled'], fontSize: 13 }]}>{formatCurrency(balanceAmount)}</Text>
                    </View>
                )}
            </View>
        </TouchableOpacity>
    );
});

// ==========================================
// FUNNEL BAR COMPONENT (Analytics)
// ==========================================
function FunnelBar({ label, value, max, color, isDark, primaryText }: any) {
    const widthPct = max > 0 ? (value / max) * 100 : 0;
    return (
        <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
                <Text style={{ color: primaryText, fontSize: 13, fontWeight: '700' }}>{label}</Text>
                <Text style={{ color: primaryText, fontSize: 13, fontWeight: '800' }}>{value}</Text>
            </View>
            <View style={{ height: 10, backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : '#E2E8F0', borderRadius: 5, overflow: 'hidden' }}>
                <Animated.View style={{ height: '100%', width: `${widthPct}%`, backgroundColor: color, borderRadius: 5 }} />
            </View>
        </View>
    );
}

// ==========================================
// MAIN SCREEN
// ==========================================
export default function BookingsScreen() {
    const router = useRouter();
    const { bookingId: paramBookingId, type: paramType, view: paramView } = useLocalSearchParams<{ bookingId?: string; type?: string; view?: string }>();
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const { users, teams } = useUsers();
    const { projects } = useProjects();
    const isDark = accents.isDark;
    const pageBg = isDark ? (theme?.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme?.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
    const inputBg = isDark ? (theme?.inputBg || '#282828') : '#F8FAFC';
    const primaryText = isDark ? (theme?.text || '#FFFFFF') : '#0F172A';
    const secondaryText = isDark ? (theme?.textSecondary || '#CBD5E1') : (theme?.textSecondary || '#475569');
    const mutedText = isDark ? (theme?.textMuted || theme?.textLight || '#94A3B8') : (theme?.textLight || theme?.textMuted || '#64748B');
    const accentBlue = accents.primary;

    const normalizeBookingView = (raw?: string): 'Deals' | 'Ledger' | 'Accounts' | 'Analytics' => {
        const lower = String(raw || '').toLowerCase();
        if (lower === 'analytics') return 'Analytics';
        if (lower === 'accounts' || lower === 'cashbook') return 'Accounts';
        if (lower === 'ledger') return 'Ledger';
        return 'Deals';
    };

    const [viewState, setViewState] = useState<'Deals' | 'Ledger' | 'Accounts' | 'Analytics'>(() => normalizeBookingView(paramView));
    const [accountsTab, setAccountsTab] = useState<'sale' | AccountsRentalMode>('sale');
    const [rentalBatchBusy, setRentalBatchBusy] = useState('');
    const [rentalTelemetry, setRentalTelemetry] = useState<any>(null);
    const [stats, setStats] = useState<any>(null);
    const [facets, setFacets] = useState<any>(null);
    const [serverTotalCount, setServerTotalCount] = useState<number | null>(null);

    // Filter & Sort State (aligned with Web CRM Post-Sales Filters)
    const [activeFilters, setActiveFilters] = useState<BookingFilters>(() => ({
        ...DEFAULT_BOOKING_FILTERS,
        type: paramType === 'Rental' || paramType === 'Sale' ? paramType : DEFAULT_BOOKING_FILTERS.type,
    }));

    useEffect(() => {
        if (paramView) {
            setViewState(normalizeBookingView(paramView));
        }
        if (paramType === 'Rental' || paramType === 'Sale') {
            setActiveFilters((prev) => (prev.type === paramType ? prev : { ...prev, type: paramType }));
        }
    }, [paramView, paramType]);

    useEffect(() => {
        if (viewState !== 'Analytics' || typeof getRentalCommandTelemetry !== 'function') return;
        const periodKey = new Date().toISOString().slice(0, 7);
        getRentalCommandTelemetry(periodKey)
            .then((telemetry) => setRentalTelemetry(telemetry))
            .catch(() => {});
    }, [viewState]);
    const [sortConfig, setSortConfig] = useState<BookingSortConfig>({ ...DEFAULT_BOOKING_SORT });
    const [isFilterModalVisible, setFilterModalVisible] = useState(false);
    const [isSortModalVisible, setSortModalVisible] = useState(false);

    // Ledger State
    const [selectedBookingForLedger, setSelectedBookingForLedger] = useState<any>(null);
    const [ledgerData, setLedgerData] = useState<any>(null);
    const [ledgerLoading, setLedgerLoading] = useState(false);

    // Payment Modal State
    const [isPaymentModalVisible, setPaymentModalVisible] = useState(false);
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentMode, setPaymentMode] = useState('Cash');
    const [paymentPurpose, setPaymentPurpose] = useState('Part Payment');
    const [isSubmitting, setIsSubmitting] = useState(false);

    // New Drawer State
    const [isDrawerVisible, setDrawerVisible] = useState(false);
    const [selectedBookingForDrawer, setSelectedBookingForDrawer] = useState<any>(null);

    // Document Modal State
    const [isDocModalVisible, setDocModalVisible] = useState(false);

    const fadeAnim = useRef(new Animated.Value(0)).current;

    const {
        items: bookings,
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
        refresh: onRefreshBookings,
        reload: reloadBookings,
    } = usePaginatedSearch<any, { activeFilters: BookingFilters; sortConfig: BookingSortConfig }>({
        initialFilters: { activeFilters: { ...DEFAULT_BOOKING_FILTERS }, sortConfig: { ...DEFAULT_BOOKING_SORT } },
        limit: 20,
        debounceMs: 200,
        cacheKey: "@cache_bookings_list_default_v2",
        isDefaultFilterFn: (f) =>
            countActiveBookingFilters(f.activeFilters) === 0 &&
            f.sortConfig.sortBy === DEFAULT_BOOKING_SORT.sortBy &&
            f.sortConfig.sortOrder === DEFAULT_BOOKING_SORT.sortOrder,
        fetcher: (params, opts) => getBookings(params, opts),
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => ({
            ...buildBookingApiParams(f.activeFilters, f.sortConfig, q),
            page: String(pg),
            limit: String(lim),
            view: 'compact',
            includeStats: pg === 1 ? 'true' : 'false',
            includeFacets: pg === 1 ? 'true' : 'false',
        }),
        onResponse: (resData, meta) => {
            if (resData?.facets) setFacets(resData.facets);
            if (typeof resData?.totalCount === 'number') setServerTotalCount(resData.totalCount);
            else if (meta.page === 1) setServerTotalCount(null);
            Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();
        },
        onError: (err) => {
            console.error("Failed to fetch bookings data:", err);
        },
    });

    const didMountBookingFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountBookingFiltersRef.current) {
            didMountBookingFiltersRef.current = true;
            return;
        }
        setHookFilters({ activeFilters, sortConfig });
    }, [activeFilters, sortConfig, setHookFilters]);

    const lastStatsFetchRef = useRef<number>(0);

    const fetchBookingStats = useCallback(async (force = false) => {
        const now = Date.now();
        if (!force && lastStatsFetchRef.current > 0 && now - lastStatsFetchRef.current < 60000) {
            return;
        }
        try {
            const statsResult = await safeApiCallSingle<any>(() => api.get("/bookings/dashboard/stats"));
            if (!statsResult.error && statsResult.data) {
                const sData: any = statsResult.data;
                setStats(sData?.data || sData);
                lastStatsFetchRef.current = Date.now();
            }
        } catch (e) {
            console.error("Failed to fetch booking stats:", e);
        }
    }, []);

    useEffect(() => { fetchBookingStats(); }, [fetchBookingStats]);

    const fetchData = useCallback(() => {
        clearPaginatedSearchMemoryCache("@cache_bookings_list_default_v2");
        reloadBookings(1);
        fetchBookingStats(true);
    }, [reloadBookings, fetchBookingStats]);

    const dirtyBookingsRef = useRef(false);
    const lastBookingsFocusRef = useRef(0);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(SyncEvents.BOOKING_UPDATED, () => {
            dirtyBookingsRef.current = true;
            clearPaginatedSearchMemoryCache("@cache_bookings_list_default_v2");
            AsyncStorage?.removeItem?.("@cache_bookings_list_default_v2")?.catch?.(() => {});
            reloadBookings(1);
            fetchBookingStats(true);
        });
        return () => sub.remove();
    }, [reloadBookings, fetchBookingStats]);

    useFocusEffect(
        useCallback(() => {
            const now = Date.now();
            if (dirtyBookingsRef.current || (lastBookingsFocusRef.current > 0 && now - lastBookingsFocusRef.current > 30000)) {
                dirtyBookingsRef.current = false;
                clearPaginatedSearchMemoryCache("@cache_bookings_list_default_v2");
                reloadBookings(1);
                fetchBookingStats(true);
            }
            lastBookingsFocusRef.current = now;
        }, [reloadBookings, fetchBookingStats])
    );

    const fetchLedger = async (bookingId: string) => {
        setLedgerLoading(true);
        setViewState('Ledger');
        try {
            const res = await safeApiCallSingle<any>(() => api.get(`/bookings/${bookingId}`));
            if (!res.error && res.data) {
                const lData: any = res.data;
                setLedgerData(lData?.data || lData);
            }
        } catch (e) {
            console.error("Failed to fetch ledger", e);
        } finally {
            setLedgerLoading(false);
        }
    };

    const handleAddPayment = async () => {
        if (!selectedBookingForLedger || !paymentAmount) return;
        setIsSubmitting(true);
        try {
            const amountNum = parseFloat(paymentAmount);
            const currentPaid = selectedBookingForLedger.financials?.totalPaidAmount || selectedBookingForLedger.totalPaidAmount || 0;
            const payload = {
                bookingId: selectedBookingForLedger._id,
                paymentPurpose,
                paidDate: new Date().toISOString(),
                transactions: [{ amount: amountNum, paymentMode }],
                totalPaidAmount: currentPaid + amountNum
            };

            const idempotencyKey = `pay_${selectedBookingForLedger._id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const res = await safeApiCallSingle<any>(() =>
                api.post(`/bookings/${selectedBookingForLedger._id}/payments`, payload, {
                    headers: { "X-Idempotency-Key": idempotencyKey }
                })
            );
            if (!res.error) {
                setPaymentModalVisible(false);
                setPaymentAmount('');
                fetchData();
                if (viewState === 'Ledger') fetchLedger(selectedBookingForLedger._id);
            } else {
                alert(res.backendMessage || res.error || "Payment Failed");
            }
        } catch (e) {
            alert("Error submitting payment");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleGenerateDoc = async (type: string) => {
        if (!selectedBookingForLedger) return;
        setDocModalVisible(false);
        const bookingId = selectedBookingForLedger._id || selectedBookingForLedger.id;
        await printBookingDocument(String(bookingId || ''), type);
    };

    const filtered = useMemo(
        () => sortBookingsLocally(applyLocalBookingFilters(bookings, activeFilters, ''), sortConfig),
        [bookings, activeFilters, sortConfig]
    );

    const isCustomSort = sortConfig.sortBy !== DEFAULT_BOOKING_SORT.sortBy || sortConfig.sortOrder !== DEFAULT_BOOKING_SORT.sortOrder;

    const saleCashbookRows = useMemo(() => {
        return (bookings || []).flatMap((b: any) => {
            const leadFull = [b.lead?.name, b.lead?.surname].filter(Boolean).join(' ').trim();
            const partyName = b.customer?.buyer?.name || leadFull || b.lead?.fullName || 'General Client';
            const ref = b.applicationNo || b.id || (b._id ? `#${String(b._id).slice(-6).toUpperCase()}` : 'Booking');
            const fallbackDate = b.bookingDate || b.dealDate || b.createdAt;
            const schedule = Array.isArray(b.paymentSchedule) ? b.paymentSchedule : [];
            const scheduleRows = schedule.flatMap((sch: any, sIdx: number) => {
                if (Array.isArray(sch.transactions) && sch.transactions.length > 0) {
                    return sch.transactions.map((t: any, tIdx: number) => ({
                        _id: `${b._id}_sch_${sch._id || sIdx}_tx_${t._id || tIdx}`,
                        bookingId: b._id,
                        booking: b,
                        clientName: partyName,
                        reference: `${ref} • ${sch.paymentPurpose || sch.label || 'Installment'} • ${t.paymentMode || sch.paymentMode || 'Paid'}`,
                        date: t.paidDate || t.date || sch.paidDate || fallbackDate,
                        amount: Number(t.amount || 0),
                        status: t.status || t.paymentMode || 'Paid',
                    }));
                }
                if (Number(sch.paidAmount || 0) > 0) {
                    return [{
                        _id: `${b._id}_sch_${sch._id || sIdx}`,
                        bookingId: b._id,
                        booking: b,
                        clientName: partyName,
                        reference: `${ref} • ${sch.paymentPurpose || sch.label || 'Installment'}`,
                        date: sch.paidDate || fallbackDate,
                        amount: Number(sch.paidAmount || 0),
                        status: sch.status || sch.paymentMode || 'Paid',
                    }];
                }
                return [];
            });
            if (scheduleRows.length > 0) return scheduleRows;
            if (Number(b.totalPaidAmount || 0) > 0) {
                return [{
                    _id: `${b._id}_paid`,
                    bookingId: b._id,
                    booking: b,
                    clientName: partyName,
                    reference: `${ref} • Collected`,
                    date: fallbackDate,
                    amount: Number(b.totalPaidAmount),
                    status: 'Paid',
                }];
            }
            return [];
        }).filter((r: any) => r && r.amount > 0);
    }, [bookings]);

    const activeFilterCount = useMemo(
        () => countActiveBookingFilters(activeFilters),
        [activeFilters]
    );

    const filterDictionaries = useMemo(() => {
        const agentMap: Record<string, string> = {};
        for (const u of users || []) {
            const id = String(u?._id || u?.id || '');
            if (id) agentMap[id] = u.fullName || u.name || 'Team Member';
        }
        const teamMap: Record<string, string> = {};
        for (const t of teams || []) {
            const id = String(t?._id || t?.id || '');
            if (id) teamMap[id] = t.name || 'Team';
        }
        return { agentMap, teamMap };
    }, [users, teams]);

    const activeChips = useMemo(
        () => getActiveBookingChips(activeFilters, filterDictionaries),
        [activeFilters, filterDictionaries]
    );

    const handleResetAllFilters = useCallback(() => {
        setActiveFilters({ ...DEFAULT_BOOKING_FILTERS });
        setSortConfig({ ...DEFAULT_BOOKING_SORT });
        setSearch('');
    }, [setSearch]);

    const maxFunnel = stats ? Math.max(stats.pendingCount || 0, stats.bookedCount || 0, stats.agreementCount || 0, stats.registryCount || 0) : 1;

    useEffect(() => {
        if (paramBookingId && /^[a-f0-9]{24}$/i.test(String(paramBookingId))) {
            fetchLedger(String(paramBookingId));
        }
    }, [paramBookingId]);

    const handleBookingPress = useCallback((item: any) => {
        const targetId = item?._id || item?.id;
        if (targetId && /^[a-f0-9]{24}$/i.test(String(targetId))) {
            router.push({ pathname: "/booking-detail", params: { id: String(targetId) } });
            return;
        }
        setSelectedBookingForLedger(item);
        fetchLedger(targetId);
    }, [router]);

    const handleBookingQuickAction = useCallback((item: any) => {
        setSelectedBookingForDrawer(item);
        setDrawerVisible(true);
    }, []);

    const handleBookingOpenDocs = useCallback((item: any) => {
        setSelectedBookingForLedger(item);
        setDocModalVisible(true);
    }, []);

    return (
        <View style={[styles.container, { backgroundColor: pageBg }]}>
            <StatusBar barStyle="light-content" backgroundColor={accents.heroBg} />

            {/* Deep Navy Hero Header matching Lead Details UI */}
            <View style={[styles.heroWrapper, { backgroundColor: accents.heroBg }]}>
                <SafeAreaView style={[styles.navyHero, { backgroundColor: accents.heroBg }]} edges={['top', 'left', 'right']}>
                    <View style={[styles.heroGlow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

                    <View style={styles.headerTopRow}>
                        <View style={{ flex: 1 }}>
                            <View style={styles.headerTitleLine}>
                                <Text style={styles.title}>Command Centre</Text>
                                <View style={styles.whiteCountBadge}>
                                    <Text style={[styles.whiteCountBadgeText, { color: accents.heroBg }]}>{serverTotalCount ?? filtered.length}</Text>
                                </View>
                            </View>
                            <Text style={styles.subtitle}>Bookings, Collections & Ledger</Text>
                        </View>

                        <View style={styles.headerRightBtns}>
                            <TouchableOpacity
                                style={[styles.heroIconBtn, { backgroundColor: accents.primary }]}
                                onPress={() => router.push("/add-booking" as any)}
                                accessibilityRole="button"
                                accessibilityLabel="Add booking"
                            >
                                <HeaderAddIcon icon="document-text-outline" badgeBgColor={accents.primary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {viewState === 'Deals' && (
                        <View style={styles.heroSearchBar}>
                            <Ionicons name="search" size={16} color="#94A3B8" />
                            <TextInput
                                style={styles.searchInput}
                                placeholder="Search IDs, Names, or Projects..."
                                placeholderTextColor="#94A3B8"
                                value={search}
                                onChangeText={setSearch}
                            />
                            {(searching || filtering || revalidating || (loading && bookings.length > 0)) && (
                                <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 4 }} />
                            )}
                            {search.length > 0 && (
                                <TouchableOpacity onPress={() => setSearch("")} accessibilityLabel="Clear search">
                                    <Ionicons name="close-circle" size={16} color="#94A3B8" />
                                </TouchableOpacity>
                            )}
                            <HeroSearchActionControls
                                onPressSort={() => setSortModalVisible(true)}
                                onPressFilter={() => setFilterModalVisible(true)}
                                sortActive={isCustomSort}
                                filterCount={activeFilterCount}
                                accentColor={accents.primary}
                                badgeTextColor={accents.heroBg}
                                sortAccessibilityLabel="Sort bookings"
                                filterAccessibilityLabel="Open booking filters"
                            />
                        </View>
                    )}
                </SafeAreaView>
            </View>

            {/* Booking Scope Mode Switcher (All / Sale / Rental) + Segmented Tab Strip */}
            <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: cardBg, borderBottomWidth: 1, borderBottomColor: cardBorder }}>
                {(['All', 'Sale', 'Rental'] as const).map((tm) => {
                    const active = (tm === 'All' && !activeFilters.type) || activeFilters.type === tm;
                    const pillColor = tm === 'Rental' ? '#0F766E' : accentBlue;
                    return (
                        <TouchableOpacity
                            key={tm}
                            onPress={() =>
                                setActiveFilters((prev) => ({
                                    ...prev,
                                    type: tm === 'All' ? '' : tm,
                                    status: [],
                                    rentalStatus: [],
                                    view: '',
                                }))
                            }
                            style={{
                                flex: 1,
                                paddingVertical: 6,
                                borderRadius: 8,
                                alignItems: 'center',
                                backgroundColor: active ? pillColor : subBoxBg,
                            }}
                        >
                            <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#FFFFFF' : mutedText }}>
                                {tm === 'Rental' ? 'Rental / Leases' : tm}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {activeFilters.type === 'Rental' && viewState === 'Deals' && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ maxHeight: 46, backgroundColor: isDark ? 'rgba(15,118,110,0.16)' : '#F0FDFA', borderBottomWidth: 1, borderBottomColor: '#99F6E4' }}
                    contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 7, gap: 8, alignItems: 'center' }}
                >
                    <TouchableOpacity
                        disabled={Boolean(rentalBatchBusy)}
                        onPress={async () => {
                            try {
                                setRentalBatchBusy('overdue');
                                const r = await refreshOverdueRentSchedules();
                                Alert.alert('Overdue Refreshed', `${r?.updatedCount ?? r?.overdueCount ?? 0} obligations refreshed.`);
                                onRefreshBookings();
                            } catch (err: any) {
                                Alert.alert('Error', err?.response?.data?.message || 'Refresh overdue failed');
                            } finally {
                                setRentalBatchBusy('');
                            }
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#0F766E' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F766E' }}>
                            {rentalBatchBusy === 'overdue' ? 'Refreshing...' : 'Refresh Overdue Rent'}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        disabled={Boolean(rentalBatchBusy)}
                        onPress={async () => {
                            try {
                                setRentalBatchBusy('expire');
                                const r = await expireOverdueReservations();
                                Alert.alert('Holds Released', `${r?.expiredCount ?? 0} expired reservations released.`);
                                onRefreshBookings();
                            } catch (err: any) {
                                Alert.alert('Error', err?.response?.data?.message || 'Expire holds failed');
                            } finally {
                                setRentalBatchBusy('');
                            }
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#D97706' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#B45309' }}>
                            {rentalBatchBusy === 'expire' ? 'Releasing...' : 'Expire Holds'}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        disabled={Boolean(rentalBatchBusy)}
                        onPress={async () => {
                            try {
                                setRentalBatchBusy('cycle');
                                const r = await generateRentObligations(1);
                                Alert.alert('Cycle Generated', `${r?.createdCount ?? 0} rent obligations created.`);
                                onRefreshBookings();
                            } catch (err: any) {
                                Alert.alert('Error', err?.response?.data?.message || 'Generate rent cycle failed');
                            } finally {
                                setRentalBatchBusy('');
                            }
                        }}
                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#0F766E' }}
                    >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                            {rentalBatchBusy === 'cycle' ? 'Generating...' : '+ Generate Monthly Rent'}
                        </Text>
                    </TouchableOpacity>
                </ScrollView>
            )}

            {/* Underlined Tab Strip matching Lead Details UI */}
            <SegmentedControl
                tabs={['Deals', 'Ledger', 'Accounts', 'Analytics']}
                activeTab={viewState}
                onTabChange={setViewState}
                cardBg={cardBg}
                cardBorder={cardBorder}
                accentBlue={accentBlue}
                mutedText={mutedText}
            />

            {/* Quick Saved Views & Active Filter Chips Strip (Web CRM parity) */}
            {viewState === 'Deals' && (
                <View style={[styles.quickFilterStrip, { backgroundColor: pageBg, borderBottomColor: cardBorder }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickFilterScroll}>
                        {BOOKING_BUILTIN_VIEWS.map((viewObj) => {
                            const isSelected =
                                (viewObj.id === 'all_bookings' && !activeFilters.view && activeFilterCount === 0) ||
                                activeFilters.view === viewObj.id;
                            return (
                                <TouchableOpacity
                                    key={viewObj.id}
                                    onPress={() => {
                                        if (viewObj.id === 'all_bookings') {
                                            setActiveFilters({ ...DEFAULT_BOOKING_FILTERS });
                                        } else {
                                            setActiveFilters(sanitizeBookingFilters({ ...viewObj.filters, view: viewObj.id }));
                                        }
                                    }}
                                    style={[
                                        styles.quickViewPill,
                                        {
                                            backgroundColor: isSelected ? accents.primary : cardBg,
                                            borderColor: isSelected ? accents.primary : cardBorder,
                                        },
                                    ]}
                                >
                                    <Text style={[styles.quickViewPillText, { color: isSelected ? '#FFFFFF' : primaryText }]}>
                                        {viewObj.name}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>

                    {(activeChips.length > 0 || isCustomSort) && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.activeChipsScroll}>
                            {isCustomSort && (
                                <TouchableOpacity
                                    onPress={() => setSortConfig({ ...DEFAULT_BOOKING_SORT })}
                                    style={[
                                        styles.activeChip,
                                        {
                                            backgroundColor: isDark ? 'rgba(139, 92, 246, 0.22)' : '#F5F3FF',
                                            borderColor: isDark ? 'rgba(167, 139, 250, 0.40)' : '#DDD6FE',
                                        },
                                    ]}
                                >
                                    <Ionicons name="swap-vertical" size={11} color={isDark ? '#C4B5FD' : '#7C3AED'} />
                                    <Text style={[styles.activeChipText, { color: isDark ? '#C4B5FD' : '#7C3AED' }]}>
                                        Sort: {sortConfig.label}
                                    </Text>
                                    <Ionicons name="close" size={12} color={isDark ? '#C4B5FD' : '#7C3AED'} />
                                </TouchableOpacity>
                            )}
                            {activeChips.map((chip) => (
                                <TouchableOpacity
                                    key={chip.id}
                                    onPress={() => setActiveFilters((prev) => removeBookingFilterChip(prev, chip.key, chip.value))}
                                    style={[
                                        styles.activeChip,
                                        {
                                            backgroundColor: accents.primaryTint,
                                            borderColor: accents.borderFocus,
                                        },
                                    ]}
                                >
                                    <Text style={[styles.activeChipText, { color: accentBlue }]}>{chip.label}</Text>
                                    <Ionicons name="close" size={12} color={accentBlue} />
                                </TouchableOpacity>
                            ))}
                            <TouchableOpacity onPress={handleResetAllFilters} style={styles.clearAllChip}>
                                <Text style={styles.clearAllChipText}>Clear All</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    )}
                </View>
            )}

            {/* KPI Scroll View */}
            {viewState === 'Deals' && stats && (() => {
                const pipelineVal = Number(stats.totalPipelineValue ?? stats.totalDealValue ?? 0);
                const paidVal = Number(stats.totalPaidValue ?? 0);
                const balanceVal = Number(stats.totalBalanceValue ?? Math.max(0, pipelineVal - paidVal));
                const totalDealsCount = Number(stats.totalBookings ?? stats.totalCount ?? 0);
                return (
                <View style={{ backgroundColor: pageBg, borderBottomWidth: 1, borderBottomColor: cardBorder }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kpiScroll}>
                        <KpiCard title="Total Value" value={formatCurrency(pipelineVal)} icon="briefcase" color={accentBlue} isDark={isDark} cardBg={cardBg} cardBorder={cardBorder} primaryText={primaryText} mutedText={mutedText} />
                        <KpiCard title="Collected" value={formatCurrency(paidVal)} icon="cash" color="#10B981" isDark={isDark} cardBg={cardBg} cardBorder={cardBorder} primaryText={primaryText} mutedText={mutedText} />
                        <KpiCard title="Pending" value={formatCurrency(balanceVal)} icon="alert-circle" color="#F59E0B" isDark={isDark} cardBg={cardBg} cardBorder={cardBorder} primaryText={primaryText} mutedText={mutedText} />
                        <KpiCard title="Total Deals" value={totalDealsCount.toString()} icon="document-text" color="#8B5CF6" isDark={isDark} cardBg={cardBg} cardBorder={cardBorder} primaryText={primaryText} mutedText={mutedText} />
                    </ScrollView>
                </View>
                );
            })()}

            {/* Main Content Area */}
            {(loading || filtering) && bookings.length === 0 ? (
                <ListSkeleton count={5} variant="card" />
            ) : viewState === 'Deals' ? (
                <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
                    <FlashList
                        data={filtered}
                        keyExtractor={(item: any, index: number) => item._id || item.id || index.toString()}
                        renderItem={({ item }) => (
                            <BookingCard
                                booking={item}
                                isDark={isDark}
                                cardBg={cardBg}
                                cardBorder={cardBorder}
                                subBoxBg={subBoxBg}
                                primaryText={primaryText}
                                mutedText={mutedText}
                                accentBlue={accentBlue}
                                onPress={handleBookingPress}
                                onQuickAction={handleBookingQuickAction}
                                onOpenDocs={handleBookingOpenDocs}
                            />
                        )}
                        contentContainerStyle={styles.list}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.5}
                        ListFooterComponent={loadingMore ? <ActivityIndicator color={accentBlue} style={{ marginVertical: 18 }} /> : null}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { onRefreshBookings(); fetchBookingStats(true); }} tintColor={accentBlue} />}
                        ListEmptyComponent={
                            <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                <Ionicons name="document-text-outline" size={48} color={accentBlue} />
                                <Text style={[styles.emptyText, { color: mutedText }]}>No bookings found</Text>
                            </View>
                        }
                    />
                </Animated.View>
            ) : viewState === 'Analytics' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
                    <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                        <Text style={{ fontSize: 17, fontWeight: '800', color: primaryText, marginBottom: 18 }}>Conversion Pipeline</Text>
                        <FunnelBar label="Pending" value={stats?.pendingCount || 0} max={maxFunnel} color="#64748B" isDark={isDark} primaryText={primaryText} />
                        <FunnelBar label="Booked" value={stats?.bookedCount || 0} max={maxFunnel} color={accentBlue} isDark={isDark} primaryText={primaryText} />
                        <FunnelBar label="Agreement" value={stats?.agreementCount || 0} max={maxFunnel} color="#8B5CF6" isDark={isDark} primaryText={primaryText} />
                        <FunnelBar label="Registry" value={stats?.registryCount || 0} max={maxFunnel} color="#10B981" isDark={isDark} primaryText={primaryText} />
                    </View>

                    <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
                        <View style={[styles.card, { flex: 1, backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={{ fontSize: 24, fontWeight: '800', color: primaryText }}>{stats?.totalBookings ?? stats?.totalCount ?? 0}</Text>
                            <Text style={{ fontSize: 12, color: mutedText, marginTop: 4, fontWeight: '600' }}>Total Active Deals</Text>
                        </View>
                        <View style={[styles.card, { flex: 1, backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={{ fontSize: 24, fontWeight: '800', color: '#10B981' }}>
                                {(stats?.totalBookings ?? stats?.totalCount)
                                    ? Math.round(((stats?.registryCount || 0) / (stats.totalBookings ?? stats.totalCount)) * 100)
                                    : 0}%
                            </Text>
                            <Text style={{ fontSize: 12, color: mutedText, marginTop: 4, fontWeight: '600' }}>Registry Rate</Text>
                        </View>
                    </View>

                    {/* Phase 3: Native Rental Portfolio & Ageing Telemetry inside Bookings -> Analytics */}
                    <View style={[styles.card, { backgroundColor: cardBg, borderColor: isDark ? 'rgba(45, 212, 191, 0.3)' : '#99F6E4' }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                            <Text style={{ fontSize: 16, fontWeight: '800', color: primaryText }}>Rental Portfolio &amp; Ageing</Text>
                            <View style={{ backgroundColor: isDark ? 'rgba(15, 118, 110, 0.28)' : '#F0FDFA', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                                <Text style={{ color: isDark ? '#5EEAD4' : '#0F766E', fontSize: 11, fontWeight: '800' }}>LIVE LEDGER</Text>
                            </View>
                        </View>

                        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: subBoxBg, borderWidth: 1, borderColor: cardBorder }}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: mutedText }}>Active Leases</Text>
                                <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F766E', marginTop: 2 }}>
                                    {rentalTelemetry?.dashboard?.kpis?.activeTenanciesCount ?? 0}
                                </Text>
                            </View>
                            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: subBoxBg, borderWidth: 1, borderColor: cardBorder }}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: mutedText }}>Collection Rate</Text>
                                <Text style={{ fontSize: 20, fontWeight: '900', color: '#10B981', marginTop: 2 }}>
                                    {rentalTelemetry?.performance?.monthlyCollectionRatePercent ?? 0}%
                                </Text>
                            </View>
                            <View style={{ flex: 1, padding: 10, borderRadius: 10, backgroundColor: subBoxBg, borderWidth: 1, borderColor: cardBorder }}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: mutedText }}>Occupancy</Text>
                                <Text style={{ fontSize: 20, fontWeight: '900', color: accentBlue, marginTop: 2 }}>
                                    {rentalTelemetry?.performance?.occupancyRatePercent ?? 0}%
                                </Text>
                            </View>
                        </View>

                        <View style={{ gap: 6, marginTop: 4 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 12, color: mutedText }}>Rent Overdue (1-30d)</Text>
                                <Text style={{ fontSize: 12, fontWeight: '800', color: '#D97706' }}>
                                    ₹{Number(rentalTelemetry?.performance?.outstandingRentAgeing?.days1To30 || 0).toLocaleString('en-IN')}
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 12, color: mutedText }}>Rent Overdue (31-60d)</Text>
                                <Text style={{ fontSize: 12, fontWeight: '800', color: '#EA580C' }}>
                                    ₹{Number(rentalTelemetry?.performance?.outstandingRentAgeing?.days31To60 || 0).toLocaleString('en-IN')}
                                </Text>
                            </View>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 12, color: mutedText }}>Rent Overdue (61+d)</Text>
                                <Text style={{ fontSize: 12, fontWeight: '800', color: '#DC2626' }}>
                                    ₹{Number(rentalTelemetry?.performance?.outstandingRentAgeing?.days61Plus || 0).toLocaleString('en-IN')}
                                </Text>
                            </View>
                        </View>
                    </View>
                </ScrollView>
            ) : viewState === 'Accounts' ? (
                <View style={{ flex: 1 }}>
                    <View style={{ backgroundColor: cardBg, borderBottomWidth: 1, borderBottomColor: cardBorder }}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10, gap: 8 }}>
                            {[
                                ['sale', 'Sale Ledger'],
                                ['collections', 'Rent Collections'],
                                ['statements', 'Owner Statements'],
                                ['settlements', 'Settlements & 2230'],
                                ['incentives', 'Incentives'],
                            ].map(([tabKey, tabLabel]) => {
                                const active = accountsTab === tabKey;
                                const pillBg = tabKey === 'sale' ? accents.primary : '#0F766E';
                                return (
                                    <TouchableOpacity
                                        key={tabKey}
                                        onPress={() => setAccountsTab(tabKey as any)}
                                        style={{
                                            paddingHorizontal: 12,
                                            paddingVertical: 7,
                                            borderRadius: 10,
                                            borderWidth: 1,
                                            borderColor: active ? pillBg : cardBorder,
                                            backgroundColor: active ? pillBg : subBoxBg,
                                        }}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#FFFFFF' : secondaryText }}>
                                            {tabLabel}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </View>

                    {accountsTab !== 'sale' ? (
                        <AccountsRentalViews mode={accountsTab} />
                    ) : (
                        <FlashList
                            data={saleCashbookRows}
                            keyExtractor={(item: any) => String(item._id)}
                            contentContainerStyle={styles.list}
                            onEndReached={loadMore}
                            onEndReachedThreshold={0.5}
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { onRefreshBookings(); fetchBookingStats(true); }} tintColor={accentBlue} />}
                            renderItem={({ item }: any) => {
                                const parsedDate = item.date ? new Date(item.date) : null;
                                const dateLabel = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.getFullYear() >= 2000
                                    ? parsedDate.toLocaleDateString()
                                    : '—';
                                return (
                                    <TouchableOpacity
                                        activeOpacity={0.8}
                                        onPress={() => handleBookingPress(item.booking)}
                                        style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
                                    >
                                        <View style={{ flex: 1, paddingRight: 10 }}>
                                            <Text style={{ fontSize: 15, fontWeight: '800', color: primaryText }} numberOfLines={1}>{item.clientName}</Text>
                                            <Text style={{ fontSize: 12, fontWeight: '600', color: secondaryText, marginTop: 3 }} numberOfLines={1}>{item.reference}</Text>
                                            <Text style={{ fontSize: 11, color: mutedText, marginTop: 4 }}>{dateLabel}</Text>
                                        </View>
                                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                                            <Text style={{ fontSize: 16, fontWeight: '900', color: '#10B981' }}>+ ₹{Number(item.amount || 0).toLocaleString('en-IN')}</Text>
                                            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#10B98118' }}>
                                                <Text style={{ fontSize: 10, fontWeight: '800', color: '#10B981' }}>{String(item.status || 'PAID').toUpperCase()}</Text>
                                            </View>
                                        </View>
                                    </TouchableOpacity>
                                );
                            }}
                            ListEmptyComponent={
                                <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                    <Ionicons name="receipt-outline" size={48} color={accentBlue} />
                                    <Text style={[styles.emptyText, { color: mutedText }]}>No collection transactions yet</Text>
                                </View>
                            }
                        />
                    )}
                </View>
            ) : viewState === 'Ledger' ? (
                <View style={{ flex: 1 }}>
                    {!selectedBookingForLedger ? (
                        <View style={[styles.center, { padding: 20 }]}>
                            <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder, marginTop: 0, width: '100%' }]}>
                                <Ionicons name="list-circle-outline" size={50} color={accentBlue} />
                                <Text style={[styles.emptyText, { color: primaryText, marginTop: 12 }]}>Select a Deal to view Ledger</Text>
                                <TouchableOpacity
                                    style={{ marginTop: 18, paddingHorizontal: 18, paddingVertical: 11, backgroundColor: accents.primary, borderRadius: 12 }}
                                    onPress={() => setViewState('Deals')}
                                >
                                    <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Browse Deals</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    ) : ledgerLoading ? (
                        <ListSkeleton count={5} variant="card" />
                    ) : (
                        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
                            <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                                <Text style={{ fontSize: 18, fontWeight: '800', color: primaryText }}>
                                    {selectedBookingForLedger.id || selectedBookingForLedger.applicationNo || "Ledger"}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                    {selectedBookingForLedger.status !== 'Registry' &&
                                     selectedBookingForLedger.status !== 'Cancelled' &&
                                     selectedBookingForLedger.status !== 'Closed' &&
                                     !selectedBookingForLedger.closingDetails?.isClosed && (
                                        <TouchableOpacity
                                            style={[styles.quickActionBtn, { backgroundColor: '#10B981' }]}
                                            onPress={() => {
                                                Alert.alert(
                                                    "Close Booking",
                                                    "Mark this booking as Closed after final settlement & handover?",
                                                    [
                                                        { text: "Cancel", style: "cancel" },
                                                        {
                                                            text: "Close Booking",
                                                            onPress: async () => {
                                                                try {
                                                                    await closeBooking(String(selectedBookingForLedger._id), { closingDate: new Date().toISOString().split('T')[0] });
                                                                    Alert.alert("Closed", "Booking closed successfully.");
                                                                    fetchData();
                                                                } catch (err: any) {
                                                                    Alert.alert("Close Failed", err?.response?.data?.message || "Could not close booking.");
                                                                }
                                                            }
                                                        }
                                                    ]
                                                );
                                            }}
                                        >
                                            <Ionicons name="checkmark-done" size={16} color="#fff" />
                                            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>CLOSE</Text>
                                        </TouchableOpacity>
                                    )}
                                    <TouchableOpacity style={[styles.quickActionBtn, { backgroundColor: subBoxBg, borderColor: cardBorder, borderWidth: 1 }]} onPress={() => setDocModalVisible(true)}>
                                        <Ionicons name="document-text" size={16} color={primaryText} />
                                        <Text style={{ color: primaryText, fontSize: 11, fontWeight: '700' }}>DOCS</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity style={[styles.quickActionBtn, { backgroundColor: accents.primary }]} onPress={() => setPaymentModalVisible(true)}>
                                        <Ionicons name="add" size={16} color="#fff" />
                                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>ADD</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {/* Ledger Timeline */}
                            {(() => {
                                const scheduleRows = Array.isArray(ledgerData?.paymentSchedule) ? ledgerData.paymentSchedule : [];
                                const legacyTx = Array.isArray(ledgerData?.transactions) ? ledgerData.transactions : [];
                                const ledgerEntries = scheduleRows.length > 0
                                    ? scheduleRows.flatMap((sch: any, sIdx: number) => {
                                        const nestedTx = Array.isArray(sch.transactions) && sch.transactions.length > 0
                                            ? sch.transactions.map((t: any, tIdx: number) => ({
                                                key: t._id || `${sch._id || sIdx}_tx_${tIdx}`,
                                                isPaid: true,
                                                title: sch.paymentPurpose || sch.label || sch.title || `Installment #${sIdx + 1}`,
                                                amount: Number(t.amount || 0),
                                                date: t.paidDate || t.date || sch.paidDate || sch.dueDate,
                                                mode: t.paymentMode || sch.paymentMode || 'Paid',
                                                status: sch.status || 'Paid',
                                            }))
                                            : [{
                                                key: sch._id || `sch_${sIdx}`,
                                                isPaid: Number(sch.paidAmount || 0) > 0 || String(sch.status || '').toLowerCase() === 'paid',
                                                title: sch.paymentPurpose || sch.label || sch.title || `Installment #${sIdx + 1}`,
                                                amount: Number(sch.paidAmount || 0) > 0 ? Number(sch.paidAmount) : Number(sch.dueAmount ?? sch.installmentAmount ?? sch.amount ?? 0),
                                                dueAmount: Number(sch.dueAmount ?? sch.installmentAmount ?? sch.amount ?? 0),
                                                date: sch.paidDate || sch.dueDate,
                                                mode: sch.paymentMode,
                                                status: sch.status || 'Pending',
                                            }];
                                        return nestedTx;
                                    })
                                    : legacyTx.map((t: any, idx: number) => ({
                                        key: t._id || `tx_${idx}`,
                                        isPaid: true,
                                        title: t.paymentPurpose || t.label || 'Payment',
                                        amount: Number(t.amount || 0),
                                        date: t.paidDate || t.date,
                                        mode: t.paymentMode || 'Paid',
                                        status: t.status || 'Paid',
                                    }));

                                if (ledgerEntries.length === 0) {
                                    return (
                                        <View style={[styles.empty, { backgroundColor: cardBg, borderColor: cardBorder, marginTop: 10 }]}>
                                            <Text style={{ color: mutedText, fontWeight: '600' }}>No payment history available.</Text>
                                        </View>
                                    );
                                }

                                return (
                                    <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                        {ledgerEntries.map((entry: any) => {
                                            const parsedDate = entry.date ? new Date(entry.date) : null;
                                            const dateStr = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toLocaleDateString() : 'N/A';
                                            return (
                                                <View key={entry.key} style={{ flexDirection: 'row', marginBottom: 18 }}>
                                                    <View style={{ alignItems: 'center', marginRight: 14 }}>
                                                        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: entry.isPaid ? '#10B981' : accentBlue, zIndex: 2, marginTop: 4 }} />
                                                        <View style={{ width: 2, flex: 1, backgroundColor: cardBorder, marginTop: 2 }} />
                                                    </View>
                                                    <View style={{ flex: 1, paddingBottom: 6 }}>
                                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                                                            <Text style={{ fontSize: 15, fontWeight: '700', color: primaryText, flex: 1 }}>{entry.title}</Text>
                                                            <Text style={{ fontSize: 15, fontWeight: '800', color: entry.isPaid ? '#10B981' : primaryText }}>{formatCurrency(entry.amount)}</Text>
                                                        </View>
                                                        <Text style={{ fontSize: 12, color: mutedText, marginTop: 4 }}>
                                                            {entry.isPaid ? `Paid via ${entry.mode || 'Payment'}` : `Scheduled (${entry.status})`} • {dateStr}
                                                        </Text>
                                                    </View>
                                                </View>
                                            );
                                        })}
                                    </View>
                                );
                            })()}
                        </ScrollView>
                    )}
                </View>
            ) : null}

            {/* DOCUMENTS MODAL */}
            <Modal visible={isDocModalVisible} transparent animationType="slide">
                <View style={actionSheetStyles.modalOverlay}>
                    <View style={[actionSheetStyles.sheetContainer, { backgroundColor: cardBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
                        <ActionSheetHeader
                            title="Generate Documents"
                            subtitle={selectedBookingForLedger?.id || selectedBookingForLedger?.applicationNo || "Booking Documents"}
                            accentColor={accents.primary}
                            icon="document-text"
                            onClose={() => setDocModalVisible(false)}
                            accessibilityLabel="Close documents modal"
                        />

                        <View style={{ padding: 18 }}>
                            <TouchableOpacity style={[styles.docBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]} onPress={() => handleGenerateDoc('Short Agreement')}>
                                <View style={[styles.docIcon, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#6366f115' }]}><Ionicons name="document-text" size={20} color="#6366f1" /></View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: primaryText, fontSize: 15, fontWeight: '700' }}>Token (Short Agreement)</Text>
                                    <Text style={{ color: mutedText, fontSize: 12 }}>Print preliminary token agreement</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={mutedText} />
                            </TouchableOpacity>

                            <TouchableOpacity style={[styles.docBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]} onPress={() => handleGenerateDoc('Sale Agreement')}>
                                <View style={[styles.docIcon, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.2)' : '#3b82f615' }]}><Ionicons name="contract" size={20} color="#3b82f6" /></View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: primaryText, fontSize: 15, fontWeight: '700' }}>Detailed Sale Agreement</Text>
                                    <Text style={{ color: mutedText, fontSize: 12 }}>Print the full legal contract</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={mutedText} />
                            </TouchableOpacity>

                            <TouchableOpacity style={[styles.docBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]} onPress={() => handleGenerateDoc('Token Receipt')}>
                                <View style={[styles.docIcon, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#10b98115' }]}><Ionicons name="receipt" size={20} color="#10b981" /></View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: primaryText, fontSize: 15, fontWeight: '700' }}>Token Receipt</Text>
                                    <Text style={{ color: mutedText, fontSize: 12 }}>Acknowledge received payments</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={mutedText} />
                            </TouchableOpacity>

                            <TouchableOpacity style={[styles.docBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]} onPress={() => handleGenerateDoc('Demand Letter')}>
                                <View style={[styles.docIcon, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.2)' : '#f59e0b15' }]}><Ionicons name="mail" size={20} color="#f59e0b" /></View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: primaryText, fontSize: 15, fontWeight: '700' }}>Demand Letter</Text>
                                    <Text style={{ color: mutedText, fontSize: 12 }}>Generate payment demand notice</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={mutedText} />
                            </TouchableOpacity>

                            <TouchableOpacity style={[styles.docBtn, { backgroundColor: subBoxBg, borderColor: cardBorder, marginBottom: 4 }]} onPress={() => handleGenerateDoc('Brokerage Invoice')}>
                                <View style={[styles.docIcon, { backgroundColor: isDark ? 'rgba(139, 92, 246, 0.2)' : '#8b5cf615' }]}><Ionicons name="wallet" size={20} color="#8b5cf6" /></View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ color: primaryText, fontSize: 15, fontWeight: '700' }}>Brokerage Invoice</Text>
                                    <Text style={{ color: mutedText, fontSize: 12 }}>Generate bill for facilitation</Text>
                                </View>
                                <Ionicons name="chevron-forward" size={18} color={mutedText} />
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* ACTION PANEL MODAL */}
            <Modal visible={isPaymentModalVisible} transparent animationType="slide">
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={actionSheetStyles.modalOverlay}>
                    <View style={[actionSheetStyles.sheetContainer, { backgroundColor: cardBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
                        <ActionSheetHeader
                            title="Add Payment"
                            subtitle={selectedBookingForLedger?.id || selectedBookingForLedger?.applicationNo || "Record transaction"}
                            accentColor="#10B981"
                            icon="cash"
                            onClose={() => setPaymentModalVisible(false)}
                            accessibilityLabel="Close payment modal"
                        />

                        <View style={{ padding: 20 }}>
                            <Text style={{ color: mutedText, fontSize: 12, marginBottom: 8, fontWeight: '700' }}>AMOUNT (₹)</Text>
                            <TextInput
                                style={[styles.modalInput, { backgroundColor: inputBg, borderColor: cardBorder, color: primaryText }]}
                                keyboardType="numeric"
                                placeholder="Enter amount..."
                                placeholderTextColor={mutedText}
                                value={paymentAmount}
                                onChangeText={setPaymentAmount}
                            />

                            <Text style={{ color: mutedText, fontSize: 12, marginBottom: 8, marginTop: 16, fontWeight: '700' }}>PURPOSE</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                                {['Token', 'Part Payment', 'Final Payment'].map(p => (
                                    <TouchableOpacity
                                        key={p}
                                        onPress={() => setPaymentPurpose(p)}
                                        style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: paymentPurpose === p ? accents.primary : subBoxBg, borderWidth: 1, borderColor: paymentPurpose === p ? accents.primary : cardBorder }}
                                    >
                                        <Text style={{ color: paymentPurpose === p ? '#fff' : primaryText, fontSize: 13, fontWeight: '700' }}>{p}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <Text style={{ color: mutedText, fontSize: 12, marginBottom: 8, marginTop: 6, fontWeight: '700' }}>PAYMENT MODE</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 22, flexWrap: 'wrap' }}>
                                {['Cash', 'Cheque', 'RTGS', 'UPI'].map(m => (
                                    <TouchableOpacity
                                        key={m}
                                        onPress={() => setPaymentMode(m)}
                                        style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: paymentMode === m ? accents.primary : subBoxBg, borderWidth: 1, borderColor: paymentMode === m ? accents.primary : cardBorder }}
                                    >
                                        <Text style={{ color: paymentMode === m ? '#fff' : primaryText, fontSize: 13, fontWeight: '700' }}>{m}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <TouchableOpacity
                                style={[{ backgroundColor: accents.primary, padding: 15, borderRadius: 14, alignItems: 'center' }, isSubmitting && { opacity: 0.7 }]}
                                onPress={handleAddPayment}
                                disabled={isSubmitting}
                            >
                                {isSubmitting ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>Submit Payment</Text>}
                            </TouchableOpacity>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </Modal>

            <PaymentScheduleDrawer
                booking={selectedBookingForDrawer}
                visible={isDrawerVisible}
                onClose={() => setDrawerVisible(false)}
                onUpdate={fetchData}
            />

            <BookingFilterModal
                visible={isFilterModalVisible}
                onClose={() => setFilterModalVisible(false)}
                filters={activeFilters}
                sortConfig={sortConfig}
                onApply={(nextFilters, nextSort) => {
                    setActiveFilters(nextFilters);
                    setSortConfig(nextSort);
                }}
                onReset={handleResetAllFilters}
                facets={facets}
                projects={projects}
                users={users}
                teams={teams}
            />

            {/* Sort Modal (aligned with Web CRM Booking Sort Options) */}
            <Modal visible={isSortModalVisible} transparent animationType="fade" onRequestClose={() => setSortModalVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortModalVisible(false)}>
                    <Pressable style={[actionSheetStyles.sheetContainer, { backgroundColor: cardBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0, maxHeight: '78%' }]} onPress={() => {}}>
                        <ActionSheetHeader
                            title="Sort Bookings"
                            subtitle="Order by unit sequence, date, deal value, balance & health"
                            accentColor={accents.primary}
                            icon="swap-vertical"
                            onClose={() => setSortModalVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />

                        <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }} showsVerticalScrollIndicator={false}>
                            {BOOKING_SORT_OPTIONS.map((opt) => {
                                const isSelected = sortConfig.sortBy === opt.sortBy && sortConfig.sortOrder === opt.sortOrder;
                                return (
                                    <TouchableOpacity
                                        key={`${opt.sortBy}:${opt.sortOrder}`}
                                        onPress={() => {
                                            setSortConfig(opt);
                                            setSortModalVisible(false);
                                        }}
                                        style={[
                                            styles.sortItem,
                                            {
                                                backgroundColor: isSelected ? accents.primaryTint : subBoxBg,
                                                borderColor: isSelected ? accentBlue : cardBorder,
                                            },
                                        ]}
                                    >
                                        <Ionicons
                                            name={(opt.icon || 'swap-vertical-outline') as any}
                                            size={19}
                                            color={isSelected ? accentBlue : mutedText}
                                        />
                                        <Text style={{ flex: 1, color: isSelected ? accentBlue : primaryText, fontSize: 14, fontWeight: isSelected ? '800' : '600' }}>
                                            {opt.label}
                                        </Text>
                                        {isSelected && <Ionicons name="checkmark-circle" size={20} color={accentBlue} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
    },
    headerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { fontSize: 22, fontWeight: "800", color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    subtitle: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
    heroIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    filterBadgeDot: {
        position: 'absolute',
        top: -4,
        right: -4,
        minWidth: 17,
        height: 17,
        borderRadius: 9,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
        borderWidth: 1.5,
        borderColor: '#0B1E3D',
    },
    filterBadgeDotText: { color: '#0B1E3D', fontSize: 9, fontWeight: '900' },

    quickFilterStrip: { borderBottomWidth: 1, paddingVertical: 8 },
    quickFilterScroll: { paddingHorizontal: 16, gap: 8 },
    quickViewPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
    quickViewPillText: { fontSize: 11, fontWeight: '800' },
    activeChipsScroll: { paddingHorizontal: 16, paddingTop: 8, gap: 8, alignItems: 'center' },
    activeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
    activeChipText: { fontSize: 11, fontWeight: '700' },
    clearAllChip: { paddingHorizontal: 8, paddingVertical: 4 },
    clearAllChipText: { color: '#EF4444', fontSize: 11, fontWeight: '800' },

    heroSearchBar: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderRadius: 12,
        paddingLeft: 12,
        paddingRight: 7,
        height: 42,
        gap: 6,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    searchInput: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "600", color: '#FFFFFF', padding: 0 },

    segmentedContainer: { flexDirection: 'row', borderBottomWidth: 1, paddingHorizontal: 12 },
    segmentTab: { flex: 1, paddingVertical: 12, alignItems: 'center', borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    segmentText: { fontSize: 13, fontWeight: '700' },

    kpiScroll: { paddingHorizontal: 10, paddingVertical: 12, gap: 10 },
    kpiCard: { width: 136, padding: 12, borderRadius: 16, borderWidth: 1 },
    kpiIconBox: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
    kpiValue: { fontSize: 16, fontWeight: '800', marginBottom: 2 },
    kpiTitle: { fontSize: 11, fontWeight: '600' },

    list: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 110 },
    card: {
        padding: 16,
        borderRadius: 16,
        marginBottom: 6,
        borderWidth: 1,
        shadowColor: "#0B1E3D",
        shadowOpacity: 0.05,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12, gap: 8 },
    appNo: { fontSize: 16, fontWeight: "800", letterSpacing: -0.3 },
    unitBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
    projectName: { fontSize: 12, marginTop: 4, fontWeight: "600" },
    statusBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
    statusText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4 },

    divider: { height: 1, marginBottom: 12 },

    clientRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
    avatarBox: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 11 },
    avatarText: { fontSize: 14, fontWeight: '800' },
    clientName: { fontSize: 15, fontWeight: '800' },
    dateText: { fontSize: 11, marginTop: 2, fontWeight: '500' },
    quickActionBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9, gap: 4 },

    financeBox: { padding: 12, borderRadius: 12 },
    financeRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
    financeLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', marginBottom: 2 },
    financeVal: { fontSize: 15, fontWeight: '800' },

    progressContainer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    progressTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: 3 },
    progressText: { fontSize: 11, fontWeight: '700', width: 32, textAlign: 'right' },

    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    empty: { alignItems: "center", marginTop: 32, borderRadius: 16, borderWidth: 1, paddingVertical: 36, paddingHorizontal: 20 },
    emptyText: { marginTop: 12, fontSize: 15, fontWeight: "700" },

    sheetWrap: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: Platform.OS === 'ios' ? 36 : 20, overflow: 'hidden' },
    sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0B1E3D', paddingHorizontal: 20, paddingVertical: 16 },
    sheetTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    modalInput: { padding: 14, borderRadius: 12, borderWidth: 1, fontSize: 17, fontWeight: '700' },

    docBtn: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 10 },
    docIcon: { width: 38, height: 38, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 14, borderWidth: 1 }
});
