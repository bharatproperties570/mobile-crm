import { useEffect, useState, useCallback, useRef } from "react";
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView,
    RefreshControl, ActivityIndicator, Animated, Modal, Pressable, Alert, Linking, Platform
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import ListSkeleton from "@/components/common/ListSkeleton";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import api from "@/services/api";
import { getBookings } from "@/services/bookings.service";
import { shareContent } from "@/utils/share";
import { safeApiCallSingle } from "@/services/api.helpers";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import { printBookingDocument } from "@/utils/bookingPrint";
import { AccountsRentalViews, type AccountsRentalMode } from "@/components/rental/AccountsRentalViews";

function LedgerCard({ item, onMenuPress }: { item: any; onMenuPress: () => void }) {
    const { theme } = useTheme();
    const isCredit = item.type === 'Credit';
    const parsedDate = item.date ? new Date(item.date) : null;
    const dateLabel = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.getFullYear() >= 2000
        ? parsedDate.toLocaleDateString()
        : '—';
    return (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.cardInfo}>
                <Text style={[styles.clientName, { color: theme.text }]}>{item.clientName || "General Payment"}</Text>
                <Text style={[styles.itemName, { color: theme.textLight }]}>{item.reference || "Transaction"}</Text>
                <Text style={[styles.itemDate, { color: theme.textLight }]}>{dateLabel}</Text>
            </View>
            <View style={styles.cardRight}>
                <View style={styles.amountWrap}>
                    <Text style={[styles.amount, { color: isCredit ? '#10B981' : '#EF4444' }]}>
                        {isCredit ? '+' : '-'} ₹{item.amount?.toLocaleString("en-IN")}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: isCredit ? '#10B98115' : '#EF444415' }]}>
                        <Text style={[styles.badgeText, { color: isCredit ? '#10B981' : '#EF4444' }]}>
                            {item.status?.toUpperCase() || "COMPLETED"}
                        </Text>
                    </View>
                </View>
                <TouchableOpacity style={styles.menuTrigger} onPress={onMenuPress}>
                    <Ionicons name="ellipsis-vertical" size={18} color="#94A3B8" />
                </TouchableOpacity>
            </View>
        </View>
    );
}

export default function AccountsScreen() {
    const router = useRouter();
    const themeCtx = useTheme() as any;
    const { theme } = themeCtx;
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;
    const fadeAnim = useRef(new Animated.Value(0)).current;

    // Action Hub State
    const [selectedItem, setSelectedItem] = useState<any>(null);
    const [hubVisible, setHubVisible] = useState(false);
    const slideAnim = useRef(new Animated.Value(350)).current;

    const ALLOWED_ACCOUNT_TABS = ['sale', 'collections', 'statements', 'settlements', 'incentives'] as const;
    const { mode: paramMode } = useLocalSearchParams<{ mode?: string }>();
    const [statsCollectedTotal, setStatsCollectedTotal] = useState<number | null>(null);
    const [accountTab, setAccountTab] = useState<'sale' | AccountsRentalMode>(() =>
        ALLOWED_ACCOUNT_TABS.includes(paramMode as any) ? (paramMode as 'sale' | AccountsRentalMode) : 'sale'
    );

    useEffect(() => {
        if (paramMode && ALLOWED_ACCOUNT_TABS.includes(paramMode as any)) {
            setAccountTab(paramMode as 'sale' | AccountsRentalMode);
        }
    }, [paramMode]);

    const fetchCollectedStats = useCallback(async () => {
        const res = await safeApiCallSingle<any>(() => api.get("/bookings/dashboard/stats"));
        if (!res.error && res.data) {
            const payload: any = res.data?.data || res.data;
            if (typeof payload?.totalPaidValue === 'number') {
                setStatsCollectedTotal(payload.totalPaidValue);
            }
        }
    }, []);

    useEffect(() => {
        fetchCollectedStats();
    }, [fetchCollectedStats]);

    const mapBookingsToLedger = useCallback((bookings: any[]) => {
        return (bookings || []).flatMap((b: any) => {
            const leadFull = [b.lead?.name, b.lead?.surname].filter(Boolean).join(" ").trim();
            const partyName = b.customer?.buyer?.name || leadFull || b.lead?.fullName || "General Client";
            const ref = b.applicationNo || b.id || (b._id ? `#${String(b._id).slice(-6).toUpperCase()}` : "Booking");
            const fallbackDate = b.bookingDate || b.dealDate || b.createdAt;

            const schedule = Array.isArray(b.paymentSchedule) ? b.paymentSchedule : [];
            const scheduleRows = schedule.flatMap((sch: any, sIdx: number) => {
                const nested = Array.isArray(sch.transactions) && sch.transactions.length > 0
                    ? sch.transactions.map((t: any, tIdx: number) => ({
                        _id: `${b._id}_sch_${sch._id || sIdx}_tx_${t._id || tIdx}`,
                        bookingId: b._id,
                        paymentId: t._id || sch._id,
                        receiptUrl: t.receiptUrl || sch.receiptUrl || null,
                        clientName: partyName,
                        reference: `${ref} • ${sch.paymentPurpose || sch.label || 'Installment'} • ${t.paymentMode || sch.paymentMode || 'Paid'}`,
                        date: t.paidDate || t.date || sch.paidDate || fallbackDate,
                        amount: Number(t.amount || 0),
                        type: 'Credit',
                        status: t.status || (Number(sch.paidAmount || 0) >= Number(sch.dueAmount || 0) ? 'Paid' : (t.paymentMode || 'Paid')),
                    }))
                    : (Number(sch.paidAmount || 0) > 0
                        ? [{
                            _id: `${b._id}_sch_${sch._id || sIdx}`,
                            bookingId: b._id,
                            paymentId: sch._id,
                            receiptUrl: sch.receiptUrl || null,
                            clientName: partyName,
                            reference: `${ref} • ${sch.paymentPurpose || sch.label || 'Installment'}`,
                            date: sch.paidDate || fallbackDate,
                            amount: Number(sch.paidAmount || 0),
                            type: 'Credit',
                            status: Number(sch.paidAmount || 0) >= Number(sch.dueAmount || 0) ? 'Paid' : (sch.status || sch.paymentMode || 'Paid'),
                        }]
                        : []);
                return nested;
            });

            if (scheduleRows.length > 0) return scheduleRows;

            if (Array.isArray(b.transactions) && b.transactions.length > 0) {
                return b.transactions.map((t: any, idx: number) => ({
                    _id: `${b._id}_tx_${t._id || idx}`,
                    bookingId: b._id,
                    paymentId: t._id,
                    clientName: partyName,
                    reference: `${ref} • ${t.paymentMode || 'Payment'}`,
                    date: t.paidDate || t.date || fallbackDate,
                    amount: Number(t.amount || 0),
                    type: 'Credit',
                    status: t.status || t.paymentMode || 'Paid',
                }));
            }

            if (Number(b.totalPaidAmount || 0) > 0) {
                return [{
                    _id: `${b._id}_paid`,
                    bookingId: b._id,
                    clientName: partyName,
                    reference: `${ref} • Collected`,
                    date: fallbackDate,
                    amount: Number(b.totalPaidAmount),
                    type: 'Credit',
                    status: 'Paid',
                }];
            }

            return [];
        }).filter((row: any) => row && row.amount > 0);
    }, []);

    const {
        items: transactions,
        search,
        setSearch,
        loading,
        searching,
        refreshing,
        loadingMore,
        loadMore,
        refresh: onRefresh,
    } = usePaginatedSearch<any>({
        limit: 25,
        debounceMs: 350,
        cacheKey: "@cache_accounts_ledger_v2",
        fetcher: (params, opts) => getBookings(params, opts),
        buildParams: ({ search: q, page: pg, limit: lim }) => ({
            page: String(pg),
            limit: String(lim),
            view: "compact",
            includeStats: "false",
            includeFacets: "false",
            ...(q ? { search: q } : {}),
        }),
        extractItems: (res) => {
            const bookings = res?.records || res?.data || (Array.isArray(res) ? res : []);
            return mapBookingsToLedger(bookings);
        },
        onResponse: () => {
            Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: Platform.OS !== 'web' }).start();
        },
    });

    const openHub = (item: any) => {
        setSelectedItem(item);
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
            toValue: 350,
            duration: 200,
            useNativeDriver: true
        }).start(() => {
            setHubVisible(false);
            setSelectedItem(null);
        });
    };

    const pageCollected = transactions.reduce((acc, curr) => acc + (curr.amount || 0), 0);
    const totalIn = statsCollectedTotal !== null ? statsCollectedTotal : pageCollected;

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={[styles.header, { backgroundColor: theme.card }]}>
                <Text style={[styles.title, { color: theme.text }]}>Accounts Ledger</Text>
                <View style={[styles.summaryCard, { backgroundColor: accents.primary }]}>
                    <View>
                        <Text style={styles.sumLabel}>Total Collected</Text>
                        <Text style={styles.sumValue}>₹{totalIn.toLocaleString("en-IN")}</Text>
                    </View>
                    <Ionicons name="wallet-outline" size={32} color="#fff" />
                    <View style={styles.glowEffect} />
                </View>

                <View style={[styles.searchBox, { backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#F8FAFC", borderColor: theme.border }]}>
                    <Ionicons name="search" size={16} color={theme.textLight} />
                    <TextInput
                        style={[styles.searchInput, { color: theme.text }]}
                        placeholder="Search client, booking ID, reference..."
                        placeholderTextColor={theme.textLight}
                        value={search}
                        onChangeText={setSearch}
                    />
                    {searching && <ActivityIndicator size="small" color={accents.primary} style={{ marginRight: 6 }} />}
                    {search.length > 0 && (
                        <TouchableOpacity onPress={() => setSearch("")} accessibilityLabel="Clear search">
                            <Ionicons name="close-circle" size={16} color={theme.textLight} />
                        </TouchableOpacity>
                    )}
                </View>

                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginTop: 12 }}
                >
                    {[
                        ['sale', 'Sale Ledger'],
                        ['collections', 'Rent Collections'],
                        ['statements', 'Owner Statements'],
                        ['settlements', 'Settlements & 2230'],
                        ['incentives', 'Incentives'],
                    ].map(([tabKey, tabLabel]) => {
                        const active = accountTab === tabKey;
                        const activeBg = tabKey === 'sale' ? accents.primary : '#0F766E';
                        return (
                            <TouchableOpacity
                                key={tabKey}
                                onPress={() => setAccountTab(tabKey as any)}
                                style={{
                                    paddingHorizontal: 12,
                                    paddingVertical: 7,
                                    borderRadius: 10,
                                    borderWidth: 1,
                                    borderColor: active ? activeBg : theme.border,
                                    backgroundColor: active ? activeBg : 'transparent',
                                }}
                            >
                                <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#FFFFFF' : theme.textLight }}>
                                    {tabLabel}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>

            {accountTab !== 'sale' ? (
                <AccountsRentalViews mode={accountTab} />
            ) : loading && transactions.length === 0 ? (
                <ListSkeleton count={6} variant="card" />
            ) : (
                <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
                    <FlashList
                        data={transactions}
                        keyExtractor={(item: any) => item._id}
                        renderItem={({ item }: any) => (
                            <LedgerCard
                                item={item}
                                onMenuPress={() => openHub(item)}
                            />
                        )}
                        contentContainerStyle={styles.list}
                        onEndReached={loadMore}
                        onEndReachedThreshold={0.5}
                        ListFooterComponent={loadingMore ? <ActivityIndicator size="small" color={accents.primary} style={{ marginVertical: 16 }} /> : null}
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { onRefresh(); fetchCollectedStats(); }} tintColor={accents.primary} />}
                        ListEmptyComponent={
                            <View style={styles.empty}>
                                <Ionicons name="receipt-outline" size={60} color={theme.border} />
                                <Text style={[styles.emptyText, { color: theme.textLight }]}>No financial records found</Text>
                            </View>
                        }
                    />
                </Animated.View>
            )}

            {/* Action Hub Modal */}
            <Modal transparent visible={hubVisible} animationType="none" onRequestClose={closeHub}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={closeHub}>
                    {(() => {
                        const acctColor = selectedItem?.type === 'Credit' ? '#10B981' : '#EF4444';
                        return (
                        <Animated.View
                            style={[
                                actionSheetStyles.sheetContainer,
                                {
                                    backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                                    borderColor: theme.border,
                                    borderTopWidth: isDark ? 1 : 0,
                                    transform: [{ translateY: slideAnim }],
                                },
                            ]}
                        >
                        <ActionSheetHeader
                            title="Payment Actions"
                            subtitle={selectedItem?.clientName || "General Transaction"}
                            accentColor={acctColor}
                            icon="wallet"
                            onClose={closeHub}
                            accessibilityLabel="Close payment actions"
                        />

                        <View style={actionSheetStyles.sheetBody}>
                            <View style={actionSheetStyles.actionGrid}>
                                <ActionGridTile
                                    icon="document-text"
                                    label="View Receipt"
                                    color="#64748B"
                                    onPress={async () => {
                                        const item = selectedItem;
                                        closeHub();
                                        if (!item?.bookingId) {
                                            Alert.alert("Receipt Unavailable", "No booking linked to this entry.");
                                            return;
                                        }
                                        if (item.receiptUrl && /^https?:\/\//i.test(String(item.receiptUrl))) {
                                            await Linking.openURL(String(item.receiptUrl));
                                            return;
                                        }
                                        const printed = await printBookingDocument(String(item.bookingId), "Token Receipt");
                                        if (!printed) {
                                            router.push({ pathname: "/booking-detail", params: { id: String(item.bookingId) } });
                                        }
                                    }}
                                />
                                <ActionGridTile
                                    icon="share-social"
                                    label="Share"
                                    color="#2563EB"
                                    onPress={() => {
                                        const item = selectedItem;
                                        closeHub();
                                        if (!item) return;
                                        shareContent({
                                            title: "Payment Confirmation",
                                            message: [
                                                `Client: ${item.clientName || "General Client"}`,
                                                `Reference: ${item.reference || "Transaction"}`,
                                                `Amount: ₹${Number(item.amount || 0).toLocaleString("en-IN")}`,
                                                `Status: ${item.status || "Paid"}`,
                                                item.date ? `Date: ${new Date(item.date).toLocaleDateString()}` : null,
                                            ].filter(Boolean).join("\n"),
                                        });
                                    }}
                                />
                                <ActionGridTile
                                    icon="add-circle"
                                    label="Activity"
                                    color="#0EA5E9"
                                    onPress={() => {
                                        const item = selectedItem;
                                        closeHub();
                                        router.push({
                                            pathname: "/add-activity",
                                            params: {
                                                ...(item?.bookingId ? { id: String(item.bookingId), type: "Deal" } : {}),
                                                subject: `Payment Follow-up: ${item?.clientName || "Client"}`,
                                            },
                                        });
                                    }}
                                />
                                <ActionGridTile
                                    icon="create"
                                    label="Edit"
                                    color="#DB2777"
                                    onPress={() => {
                                        const item = selectedItem;
                                        closeHub();
                                        router.push({
                                            pathname: "/(tabs)/bookings",
                                            params: item?.bookingId ? { bookingId: String(item.bookingId) } : undefined,
                                        });
                                    }}
                                />
                            </View>
                        </View>
                        </Animated.View >
                        );
                    })()}
                </Pressable >
            </Modal >
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { padding: 20, paddingTop: 56, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 15, elevation: 5 },
    title: { fontSize: 24, fontWeight: "800", marginBottom: 20 },
    summaryCard: { borderRadius: 24, padding: 24, flexDirection: "row", justifyContent: "space-between", alignItems: "center", position: 'relative', overflow: 'hidden' },
    searchBox: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, height: 42, marginTop: 14 },
    searchInput: { flex: 1, marginLeft: 8, fontSize: 14, fontWeight: "600" },
    sumLabel: { color: "rgba(255,255,255,0.7)", fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    sumValue: { color: "#fff", fontSize: 28, fontWeight: "800", marginTop: 4 },
    glowEffect: { position: 'absolute', top: -50, right: -50, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.1)' },
    list: { padding: 20, paddingBottom: 100 },
    card: { borderRadius: 20, padding: 18, marginBottom: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderWidth: 1, shadowColor: "#000", shadowOpacity: 0.02, shadowRadius: 10, elevation: 2 },
    cardInfo: { flex: 1 },
    clientName: { fontSize: 16, fontWeight: "800" },
    itemName: { fontSize: 13, marginTop: 4, fontWeight: "700" },
    itemDate: { fontSize: 11, marginTop: 6, fontWeight: "600" },
    amountWrap: { alignItems: "flex-end" },
    amount: { fontSize: 18, fontWeight: "800" },
    badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, marginTop: 8 },
    badgeText: { fontSize: 10, fontWeight: "800" },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    empty: { alignItems: "center", marginTop: 100 },
    emptyText: { marginTop: 16, fontSize: 16, fontWeight: "600" },
    cardRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    menuTrigger: { padding: 8, marginRight: -8 },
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
