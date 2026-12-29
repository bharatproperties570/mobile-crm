import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
    approveRentalOwnerStatement,
    approveRentalSettlement,
    disburseRentalSettlement,
    generateRentalOwnerStatement,
    getMyIncentives,
    getRentalOwnerStatements,
    getRentalSettlements,
    getRentObligations,
    getTenancies,
    recordManualRentalPayment,
    settleMaintenanceVendorPayable,
} from '@/services/rentalField.service';

export type AccountsRentalMode = 'collections' | 'statements' | 'settlements' | 'incentives';

export function AccountsRentalViews({ mode }: { mode: AccountsRentalMode }) {
    const { theme } = useTheme();
    const { isAdmin, can } = usePermissions();
    const canApprove = isAdmin || can('rentals', 'approve');

    const [loading, setLoading] = useState(true);
    const [obligations, setObligations] = useState<any[]>([]);
    const [statements, setStatements] = useState<any[]>([]);
    const [settlements, setSettlements] = useState<any[]>([]);
    const [tenancies, setTenancies] = useState<any[]>([]);
    const [incentives, setIncentives] = useState<any[]>([]);
    const [utrRef, setUtrRef] = useState('');
    const [vendorAmt, setVendorAmt] = useState('');
    const [vendorName, setVendorName] = useState('');

    const loadModeData = useCallback(async () => {
        try {
            setLoading(true);
            if (mode === 'collections') {
                setObligations((await getRentObligations({ limit: 40 })) || []);
            } else if (mode === 'statements') {
                const [sRes, tRes] = await Promise.all([
                    getRentalOwnerStatements({ limit: 40 }),
                    getTenancies({ limit: 30 }).catch(() => []),
                ]);
                setStatements(Array.isArray(sRes) ? sRes : []);
                setTenancies(Array.isArray(tRes) ? tRes : []);
            } else if (mode === 'settlements') {
                const [stlRes, tRes] = await Promise.all([
                    getRentalSettlements({ limit: 40 }),
                    getTenancies({ limit: 30 }).catch(() => []),
                ]);
                setSettlements(Array.isArray(stlRes) ? stlRes : []);
                setTenancies(Array.isArray(tRes) ? tRes : []);
            } else if (mode === 'incentives') {
                const incRes = await getMyIncentives();
                setIncentives(Array.isArray(incRes?.items) ? incRes.items : []);
            }
        } finally {
            setLoading(false);
        }
    }, [mode]);

    useEffect(() => {
        loadModeData();
    }, [loadModeData]);

    if (loading) {
        return <ActivityIndicator color="#0F766E" style={{ marginTop: 32 }} />;
    }

    return (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {mode === 'collections' && (
                <>
                    <Text style={[styles.sectionTitle, { color: '#0F766E' }]}>
                        Monthly Rent Collections ({obligations.length})
                    </Text>
                    {obligations.map((ob: any) => {
                        const bal = Math.max(0, Number(ob.dueAmount || 0) - Number(ob.paidAmount || 0));
                        return (
                            <View key={ob._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.title, { color: theme.text }]}>
                                        {ob.periodKey} · {ob.tenancyId?.tenancyNumber || 'Lease'}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: theme.textLight }}>
                                        Due ₹{Number(ob.dueAmount || 0).toLocaleString('en-IN')} · Paid ₹
                                        {Number(ob.paidAmount || 0).toLocaleString('en-IN')} · {ob.status}
                                    </Text>
                                </View>
                                {bal > 0 && (
                                    <TouchableOpacity
                                        onPress={async () => {
                                            try {
                                                await recordManualRentalPayment({
                                                    tenancyId: String(ob.tenancyId?._id || ob.tenancyId),
                                                    obligationId: ob._id,
                                                    amount: bal,
                                                    paymentMode: 'UPI',
                                                    receiptReference: utrRef.trim() || `UPI-${Date.now()}`,
                                                    evidenceRef: utrRef.trim() || `MOBILE-RCPT-${ob._id}`,
                                                });
                                                Alert.alert('Recorded', 'Rent collection recorded.');
                                                loadModeData();
                                            } catch (err: any) {
                                                Alert.alert('Error', err?.response?.data?.message || 'Collection failed');
                                            }
                                        }}
                                        style={[styles.btn, { backgroundColor: '#0F766E' }]}
                                    >
                                        <Text style={styles.btnText}>Collect ₹{bal.toLocaleString('en-IN')}</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        );
                    })}
                </>
            )}

            {mode === 'statements' && (
                <>
                    <View style={styles.headerRow}>
                        <Text style={[styles.sectionTitle, { color: '#0F766E' }]}>
                            Owner Monthly Statements ({statements.length})
                        </Text>
                        {tenancies[0]?._id && (
                            <TouchableOpacity
                                onPress={async () => {
                                    try {
                                        await generateRentalOwnerStatement(tenancies[0]._id, new Date().toISOString().slice(0, 7));
                                        Alert.alert('Generated', 'Statement created cleanly.');
                                        loadModeData();
                                    } catch (err: any) {
                                        Alert.alert('Error', err?.response?.data?.message || 'Generation failed');
                                    }
                                }}
                                style={[styles.btn, { backgroundColor: '#0F766E' }]}
                            >
                                <Text style={styles.btnText}>+ Generate Statement</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    {statements.map((st: any) => (
                        <View key={st._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.title, { color: theme.text }]}>{st.statementNumber} · {st.periodKey}</Text>
                                <Text style={{ fontSize: 12, color: theme.textLight }}>
                                    Net Payable ₹{Number(st.closingBalance ?? st.netPayable ?? 0).toLocaleString('en-IN')} · {st.approvalStatus || 'Draft'}
                                </Text>
                            </View>
                            {canApprove && st.approvalStatus !== 'Approved' && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await approveRentalOwnerStatement(st._id);
                                            Alert.alert('Approved', `${st.statementNumber} approved.`);
                                            loadModeData();
                                        } catch (err: any) {
                                            Alert.alert('Error', err?.response?.data?.message || 'Approve failed');
                                        }
                                    }}
                                    style={[styles.btn, { backgroundColor: '#16A34A' }]}
                                >
                                    <Text style={styles.btnText}>Approve</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ))}
                </>
            )}

            {mode === 'settlements' && (
                <>
                    <Text style={[styles.sectionTitle, { color: '#0F766E' }]}>
                        Maker-Checker Payouts &amp; 2230 Vendor Payables ({settlements.length})
                    </Text>
                    <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <Text style={[styles.title, { color: theme.text }]}>Settle 2230 Vendor Payable</Text>
                        <TextInput
                            placeholder="Bank UTR Reference"
                            placeholderTextColor={theme.textLight}
                            value={utrRef}
                            onChangeText={setUtrRef}
                            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TextInput
                                placeholder="Vendor Name"
                                placeholderTextColor={theme.textLight}
                                value={vendorName}
                                onChangeText={setVendorName}
                                style={[styles.input, { color: theme.text, borderColor: theme.border, flex: 1 }]}
                            />
                            <TextInput
                                placeholder="Amount ₹"
                                placeholderTextColor={theme.textLight}
                                value={vendorAmt}
                                keyboardType="numeric"
                                onChangeText={setVendorAmt}
                                style={[styles.input, { color: theme.text, borderColor: theme.border, width: 100 }]}
                            />
                        </View>
                        {canApprove && tenancies[0]?._id && (
                            <TouchableOpacity
                                onPress={async () => {
                                    const amt = Number(vendorAmt || 0);
                                    if (!amt) return Alert.alert('Invalid Amount', 'Enter vendor settlement amount.');
                                    try {
                                        await settleMaintenanceVendorPayable({
                                            tenancyId: tenancies[0]._id,
                                            amount: amt,
                                            vendorName: vendorName || 'Maintenance Vendor',
                                            bankTransferRef: utrRef || `V2230-${Date.now()}`,
                                        });
                                        Alert.alert('2230 Cleared', `Vendor payable of ₹${amt} settled.`);
                                        setVendorAmt('');
                                        loadModeData();
                                    } catch (err: any) {
                                        Alert.alert('Error', err?.response?.data?.message || 'Vendor payout failed');
                                    }
                                }}
                                style={[styles.btn, { backgroundColor: '#4F46E5', alignSelf: 'flex-start' }]}
                            >
                                <Text style={styles.btnText}>Settle 2230 Vendor</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    {settlements.map((s: any) => (
                        <View key={s._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.title, { color: theme.text }]}>
                                    {s.settlementNumber} · ₹{Number(s.netPayableToOwner || 0).toLocaleString('en-IN')}
                                </Text>
                                <Text style={{ fontSize: 12, color: theme.textLight }}>{s.status}</Text>
                            </View>
                            {canApprove && ['Initiated', 'Pending Approval'].includes(s.status) && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        await approveRentalSettlement(s._id);
                                        loadModeData();
                                    }}
                                    style={[styles.btn, { backgroundColor: '#16A34A' }]}
                                >
                                    <Text style={styles.btnText}>Approve</Text>
                                </TouchableOpacity>
                            )}
                            {canApprove && s.status === 'Approved' && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        await disburseRentalSettlement(s._id, utrRef || `UTR-${Date.now()}`);
                                        loadModeData();
                                    }}
                                    style={[styles.btn, { backgroundColor: '#7C3AED' }]}
                                >
                                    <Text style={styles.btnText}>Disburse</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ))}
                </>
            )}

            {mode === 'incentives' && (
                <>
                    <Text style={[styles.sectionTitle, { color: '#0F766E' }]}>
                        Commission &amp; Field Incentives ({incentives.length})
                    </Text>
                    {incentives.map((inc: any) => (
                        <View key={inc._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.title, { color: theme.text }]}>{inc.milestoneType || 'Milestone'}</Text>
                                <Text style={{ fontSize: 12, color: theme.textLight }}>
                                    ₹{Number(inc.amount || 0).toLocaleString('en-IN')} · {inc.status}
                                </Text>
                            </View>
                        </View>
                    ))}
                </>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scroll: { padding: 16, paddingBottom: 110, gap: 10 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sectionTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
    box: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
    title: { fontSize: 13, fontWeight: '800' },
    btn: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 9 },
    btnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    input: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7, fontSize: 12 },
});
