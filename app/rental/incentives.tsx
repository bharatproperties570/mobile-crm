import React, { useState, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    SafeAreaView, ActivityIndicator
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import { getMyIncentives } from '@/services/rentalField.service';

export default function RentalIncentivesScreen() {
    const { theme } = useTheme();
    const [loading, setLoading] = useState(true);
    const [scope, setScope] = useState<'me' | 'team'>('me');
    const [items, setItems] = useState<any[]>([]);
    const [summary, setSummary] = useState<any[]>([]);

    const loadIncentives = useCallback(async () => {
        try {
            setLoading(true);
            const res = await getMyIncentives(scope === 'team' ? { scope: 'team' } : {});
            setItems(Array.isArray(res.items) ? res.items : []);
            setSummary(Array.isArray(res.summary) ? res.summary : []);
        } catch {
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [scope]);

    useEffect(() => {
        loadIncentives();
    }, [loadIncentives]);

    const totals = items.reduce(
        (acc, row) => {
            const amt = Number(row.netPayableAmount || 0);
            if (row.status === 'Accrued') acc.accrued += amt;
            if (row.status === 'Eligible') acc.eligible += amt;
            if (row.status === 'Released' || row.status === 'Paid') acc.released += amt;
            if (row.status === 'Fraud Hold') acc.fraudHold += amt;
            return acc;
        },
        { accrued: 0, eligible: 0, released: 0, fraudHold: 0 }
    );

    const statusBadgeColor = (status: string) => {
        if (status === 'Eligible' || status === 'Paid' || status === 'Released') return { bg: '#D1FAE5', text: '#065F46' };
        if (status === 'Fraud Hold' || status === 'Clawed Back') return { bg: '#FEE2E2', text: '#991B1B' };
        return { bg: '#FEF3C7', text: '#92400E' };
    };

    return (
        <RentalAccessGuard capability="incentives" featureTitle="Incentives Wallet">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="My Incentives Wallet"
                    subtitle="Accrued, Release Gates & Payouts"
                    rightBadge={`${items.length} ENTRIES`}
                    onRefresh={loadIncentives}
                />

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                        {(['me', 'team'] as const).map((mode) => {
                            const active = scope === mode;
                            return (
                                <TouchableOpacity
                                    key={mode}
                                    onPress={() => setScope(mode)}
                                    style={{
                                        flex: 1,
                                        paddingVertical: 8,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        borderColor: active ? '#059669' : theme.border,
                                        backgroundColor: active ? '#05966918' : theme.card,
                                        alignItems: 'center',
                                    }}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#059669' : theme.textMuted }}>
                                        {mode === 'me' ? 'My Wallet' : 'Team Rollup'}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    {loading ? (
                        <ActivityIndicator size="large" color="#059669" style={{ marginTop: 40 }} />
                    ) : (
                        <>
                            <View style={styles.walletGrid}>
                                {[
                                    { label: 'Eligible Now', val: totals.eligible, color: '#059669' },
                                    { label: 'Accrued (Pending Gate)', val: totals.accrued, color: '#D97706' },
                                    { label: 'Released / Paid', val: totals.released, color: '#2563EB' },
                                    { label: 'Fraud Hold', val: totals.fraudHold, color: '#DC2626' },
                                ].map((box) => (
                                    <View key={box.label} style={[styles.walletBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted }}>{box.label}</Text>
                                        <Text style={{ fontSize: 19, fontWeight: '900', color: box.color, marginTop: 4 }}>
                                            ₹{box.val.toLocaleString('en-IN')}
                                        </Text>
                                    </View>
                                ))}
                            </View>

                            {summary.length > 1 ? (
                                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.text, marginBottom: 8 }}>Team Rollup</Text>
                                    {summary.map((row) => (
                                        <View key={row.employeeId} style={[styles.rollupRow, { borderTopColor: theme.border }]}>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{row.fullName}</Text>
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#059669' }}>
                                                ₹{Number(row.eligiblePayable || 0).toLocaleString('en-IN')} eligible
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            ) : null}

                            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>MILESTONE LEDGER</Text>
                            {items.length === 0 ? (
                                <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                    <Ionicons name="wallet-outline" size={32} color="#059669" />
                                    <Text style={{ fontSize: 14, fontWeight: '800', color: theme.text, marginTop: 8 }}>No Incentive Entries Yet</Text>
                                    <Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center', marginTop: 4 }}>
                                        Mandate activation, tenancy execution, and verified handover closures accrue incentives automatically.
                                    </Text>
                                </View>
                            ) : (
                                items.map((item) => {
                                    const pill = statusBadgeColor(item.status);
                                    return (
                                        <View key={item._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                            <View style={styles.rowBetween}>
                                                <Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>
                                                    {item.milestoneType || item.incentiveCode}
                                                </Text>
                                                <View style={[styles.pill, { backgroundColor: pill.bg }]}>
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: pill.text }}>{item.status}</Text>
                                                </View>
                                            </View>
                                            <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 3 }}>
                                                {item.propertyId?.projectName || ''} {item.propertyId?.unitNo || ''} • Net Payable: ₹{Number(item.netPayableAmount || 0).toLocaleString('en-IN')}
                                            </Text>
                                            {!item.releaseGateSatisfied && item.releaseGateNotes ? (
                                                <Text style={{ fontSize: 11, color: '#B45309', marginTop: 6, fontWeight: '600' }}>
                                                    Release Gate Blocker: {item.releaseGateNotes}
                                                </Text>
                                            ) : null}
                                            {item.fraudHold?.isHeld && item.fraudHold?.reason ? (
                                                <Text style={{ fontSize: 11, color: '#DC2626', marginTop: 6, fontWeight: '700' }}>
                                                    Hold Reason: {item.fraudHold.reason}
                                                </Text>
                                            ) : null}
                                        </View>
                                    );
                                })
                            )}
                        </>
                    )}
                </ScrollView>
            </SafeAreaView>
        </RentalAccessGuard>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    scroll: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },
    walletGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
    walletBox: { width: '48%', padding: 14, borderRadius: 16, borderWidth: 1 },
    sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 8 },
    card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 10 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    rollupRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1 },
    emptyCard: { borderRadius: 18, borderWidth: 1, padding: 26, alignItems: 'center' },
});
