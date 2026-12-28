import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Modal,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    activateRentalTenancy,
    createRentalTenancyBooking,
    generateRentObligations,
    getRentObligations,
    getRentalTenancyLedger,
    getRentalTenantLeads,
    getTenancies,
    recordManualRentalPayment,
    searchRentalProperties,
    terminateRentalTenancy,
} from '@/services/rentalField.service';

const TENANCY_FILTERS = ['', 'Reserved', 'Token Paid', 'Active', 'Notice Period', 'Terminated'];

export default function RentalTenanciesScreen() {
    const { theme } = useTheme();
    const router = useRouter();
    const { id: focusId } = useLocalSearchParams<{ id?: string }>();

    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState<'tenancies' | 'obligations'>('tenancies');
    const [statusFilter, setStatusFilter] = useState('');
    const [tenancies, setTenancies] = useState<any[]>([]);
    const [obligations, setObligations] = useState<any[]>([]);

    // Ledger Trial Balance Modal
    const [ledgerModal, setLedgerModal] = useState<any | null>(null);

    // Create Tenancy Booking Modal
    const [createModal, setCreateModal] = useState(false);
    const [liveProps, setLiveProps] = useState<any[]>([]);
    const [leads, setLeads] = useState<any[]>([]);
    const [form, setForm] = useState({ propertyId: '', tenantLeadId: '', monthlyRent: '', securityDepositAmount: '', advanceRentAmount: '' });

    // Record Payment Modal
    const [payModal, setPayModal] = useState<any | null>(null);
    const [payRef, setPayRef] = useState('');
    const [payAmt, setPayAmt] = useState('');

    const loadAll = useCallback(async () => {
        try {
            setLoading(true);
            const [tRes, obRes] = await Promise.all([
                getTenancies(statusFilter ? { status: statusFilter } : {}),
                getRentObligations({ limit: 40 }),
            ]);
            const tArr = Array.isArray(tRes) ? tRes : [];
            setTenancies(focusId ? tArr.sort((a, b) => (String(a._id) === focusId ? -1 : String(b._id) === focusId ? 1 : 0)) : tArr);
            setObligations(Array.isArray(obRes) ? obRes : []);
        } finally {
            setLoading(false);
        }
    }, [statusFilter, focusId]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const openCreateModal = async () => {
        setCreateModal(true);
        const [p, l] = await Promise.all([
            searchRentalProperties({ limit: 30 }).catch(() => []),
            getRentalTenantLeads({ limit: 30 }).catch(() => []),
        ]);
        const pArr = Array.isArray(p) ? p : [];
        const lArr = Array.isArray(l) ? l : [];
        setLiveProps(pArr);
        setLeads(lArr);
        if (pArr[0]) {
            const rent = Number(pArr[0].expectedRent || 0);
            setForm((prev) => ({
                ...prev,
                propertyId: String(pArr[0].propertyId),
                monthlyRent: String(rent),
                securityDepositAmount: String(pArr[0].expectedSecurityDeposit ?? rent * 2),
                advanceRentAmount: String(rent),
            }));
        }
        if (lArr[0]) {
            setForm((prev) => ({ ...prev, tenantLeadId: String(lArr[0]._id) }));
        }
    };

    const handleCreateBooking = async () => {
        if (!form.propertyId || !form.tenantLeadId || !Number(form.monthlyRent)) {
            Alert.alert('Required', 'Property, Tenant Lead, and Monthly Rent are required.');
            return;
        }
        try {
            await createRentalTenancyBooking({
                propertyId: form.propertyId,
                tenantLeadId: form.tenantLeadId,
                monthlyRent: Number(form.monthlyRent),
                securityDepositAmount: Number(form.securityDepositAmount || 0),
                advanceRentAmount: Number(form.advanceRentAmount || 0),
            });
            setCreateModal(false);
            Alert.alert('Reserved', 'Atomic rental booking created cleanly.');
            loadAll();
        } catch (err: any) {
            Alert.alert('Booking Failed', err?.response?.data?.message || 'Unable to create booking');
        }
    };

    const handleActivate = async (t: any) => {
        try {
            await activateRentalTenancy(t._id);
            Alert.alert('Activated', `${t.tenancyNumber} is now Active with generated rent schedule.`);
            loadAll();
        } catch (err: any) {
            Alert.alert('Activation Error', err?.response?.data?.message || 'Activation blocked');
        }
    };

    const handleTerminate = (t: any) => {
        Alert.alert('Close / Release Tenancy?', `Close ${t.tenancyNumber} and release unit status back to Live?`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Release Unit',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await terminateRentalTenancy(t._id, { reason: 'Closed via Mobile CRM', releaseToLive: true });
                        loadAll();
                    } catch (err: any) {
                        Alert.alert('Failed', err?.response?.data?.message || 'Could not terminate');
                    }
                },
            },
        ]);
    };

    const openLedger = async (t: any) => {
        try {
            const data = await getRentalTenancyLedger(t._id);
            setLedgerModal({ tenancy: t, ledger: data });
        } catch (err: any) {
            Alert.alert('Ledger Unavailable', err?.response?.data?.message || 'Could not load double-entry trial balance');
        }
    };

    const handleRecordReceipt = async () => {
        if (!payModal || !payRef.trim() || !Number(payAmt)) {
            Alert.alert('Required', 'Receipt UTR/Reference and positive amount are required.');
            return;
        }
        try {
            await recordManualRentalPayment({
                tenancyId: String(payModal.tenancyId?._id || payModal.tenancyId),
                obligationId: payModal._id,
                expectedAmount: Number(payAmt),
                paymentMode: 'NEFT',
                receiptReference: payRef.trim(),
                evidenceRef: payRef.trim(),
                remarks: 'Recorded from Mobile Tenancies Desk',
            });
            setPayModal(null);
            setPayRef('');
            Alert.alert('Recorded', 'Manual rent receipt submitted for Checker approval.');
            loadAll();
        } catch (err: any) {
            Alert.alert('Failed', err?.response?.data?.message || 'Unable to record receipt');
        }
    };

    return (
        <RentalAccessGuard capability="tenancies" featureTitle="Tenancies & Rent">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Bookings, Tenancies & Ledger"
                    subtitle="Reservations, Rent Cycles & Trial Balances"
                    rightBadge={`${tenancies.length} LEASES`}
                    onRefresh={loadAll}
                />

                <View style={[styles.toolbar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                        {(['tenancies', 'obligations'] as const).map((t) => {
                            const active = tab === t;
                            return (
                                <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.modePill, { borderColor: active ? '#0F766E' : theme.border, backgroundColor: active ? '#0F766E18' : theme.background }]}>
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#0F766E' : theme.textMuted }}>
                                        {t === 'tenancies' ? `Tenancies (${tenancies.length})` : `Rent Dues (${obligations.length})`}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {tab === 'tenancies' ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
                                {TENANCY_FILTERS.map((s) => {
                                    const active = statusFilter === s;
                                    return (
                                        <TouchableOpacity key={s || 'ALL'} onPress={() => setStatusFilter(s)} style={[styles.chip, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#2563EB' : theme.textMuted }}>{s || 'All'}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            <TouchableOpacity onPress={openCreateModal} style={styles.addBtn}>
                                <Ionicons name="add" size={16} color="#fff" />
                                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Reserve</Text>
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <TouchableOpacity
                            onPress={async () => {
                                try {
                                    const res = await generateRentObligations(1);
                                    Alert.alert('Billing Cycle Run', `Created ${res?.createdCount || 0} obligations`);
                                    loadAll();
                                } catch (err: any) {
                                    Alert.alert('Failed', err?.response?.data?.message || 'Unable to generate rent cycle');
                                }
                            }}
                            style={[styles.addBtn, { alignSelf: 'flex-start', backgroundColor: '#2563EB' }]}
                        >
                            <Ionicons name="refresh" size={14} color="#fff" />
                            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>Generate Rent Cycle</Text>
                        </TouchableOpacity>
                    )}
                </View>

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#0F766E" style={{ marginTop: 40 }} />
                    ) : tab === 'tenancies' ? (
                        tenancies.map((t: any) => {
                            const fin = t.financialSummary || {};
                            return (
                                <View key={t._id} style={[styles.card, { backgroundColor: theme.card, borderColor: focusId === String(t._id) ? '#2563EB' : theme.border }]}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <Text style={{ fontSize: 15, fontWeight: '900', color: theme.text }}>{t.tenancyNumber}</Text>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: t.status === 'Active' ? '#059669' : '#D97706' }}>{t.status}</Text>
                                    </View>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text, marginTop: 4 }}>
                                        {t.propertyId?.projectName || 'Property'} #{t.propertyId?.unitNo || ''} • {t.tenantLeadId?.firstName || 'Tenant'}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                        Rent: ₹{Number(t.monthlyRent || 0).toLocaleString('en-IN')}/mo • Deposit Held (2100): ₹{Number(fin.depositLiabilityHeld || 0).toLocaleString('en-IN')} • Owner Payable (2200/2210): ₹{Number(fin.ownerRentPayableHeld || 0).toLocaleString('en-IN')}
                                    </Text>
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                                        {['Reserved', 'Token Paid'].includes(t.status) && (
                                            <TouchableOpacity onPress={() => handleActivate(t)} style={[styles.smallBtn, { backgroundColor: '#16A34A' }]}>
                                                <Text style={styles.smallBtnText}>Activate Lease</Text>
                                            </TouchableOpacity>
                                        )}
                                        <TouchableOpacity onPress={() => openLedger(t)} style={[styles.smallBtn, { backgroundColor: '#0F172A' }]}>
                                            <Text style={styles.smallBtnText}>Trial Balance</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity onPress={() => router.push({ pathname: '/rental/settlements' as any, params: { tenancyId: String(t._id) } })} style={[styles.smallBtn, { backgroundColor: '#2563EB' }]}>
                                            <Text style={styles.smallBtnText}>Settlements</Text>
                                        </TouchableOpacity>
                                        {['Reserved', 'Token Paid', 'Active'].includes(t.status) && (
                                            <TouchableOpacity onPress={() => handleTerminate(t)} style={[styles.smallBtn, { backgroundColor: '#DC2626' }]}>
                                                <Text style={styles.smallBtnText}>Release</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                            );
                        })
                    ) : (
                        obligations.map((ob: any) => (
                            <View key={ob._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontWeight: '800', color: theme.text }}>{ob.obligationNumber} • {ob.periodKey}</Text>
                                    <Text style={{ fontWeight: '800', fontSize: 11, color: ob.status === 'Paid' ? '#059669' : '#DC2626' }}>{ob.status}</Text>
                                </View>
                                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                    Due: ₹{Number(ob.totalDueAmount || 0).toLocaleString('en-IN')} • Paid: ₹{Number(ob.paidAmount || 0).toLocaleString('en-IN')} • Bal: ₹{Number(ob.balanceAmount || 0).toLocaleString('en-IN')}
                                </Text>
                                {Number(ob.balanceAmount || 0) > 0 && (
                                    <TouchableOpacity
                                        onPress={() => {
                                            setPayModal(ob);
                                            setPayAmt(String(ob.balanceAmount));
                                            setPayRef(`UTR-${Date.now()}`);
                                        }}
                                        style={[styles.smallBtn, { backgroundColor: '#059669', alignSelf: 'flex-start', marginTop: 8 }]}
                                    >
                                        <Text style={styles.smallBtnText}>Record Manual Receipt</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        ))
                    )}
                </ScrollView>

                {/* Double-Entry Ledger Modal */}
                <Modal visible={Boolean(ledgerModal)} transparent animationType="slide" onRequestClose={() => setLedgerModal(null)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                                <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text }}>
                                    Trial Balance — {ledgerModal?.tenancy?.tenancyNumber}
                                </Text>
                                <TouchableOpacity onPress={() => setLedgerModal(null)}><Ionicons name="close" size={22} color={theme.textMuted} /></TouchableOpacity>
                            </View>
                            <Text style={{ fontSize: 12, color: '#059669', fontWeight: '800', marginBottom: 8 }}>
                                Balanced: {ledgerModal?.ledger?.isBalanced ? 'YES (Debits === Credits)' : 'CHECK'} • Model: {ledgerModal?.ledger?.agencyModel}
                            </Text>
                            <Text style={{ fontSize: 12, color: theme.text, marginBottom: 10 }}>
                                Deposit (2100): ₹{Number(ledgerModal?.ledger?.securityDepositLiability || 0).toLocaleString('en-IN')} • Owner Payable (2200/2210): ₹{Number(ledgerModal?.ledger?.availableOwnerRentPayable || 0).toLocaleString('en-IN')} • Vendor (2230): ₹{Number(ledgerModal?.ledger?.maintenanceVendorPayable || 0).toLocaleString('en-IN')}
                            </Text>
                            <ScrollView>
                                {(ledgerModal?.ledger?.entries || []).map((e: any) => (
                                    <View key={e._id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.border }}>
                                        <Text style={{ fontWeight: '800', fontSize: 12, color: theme.text }}>{e.journalNumber} • {e.entryType}</Text>
                                        <Text style={{ fontSize: 11, color: theme.textMuted }}>{e.narration}</Text>
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>Dr ₹{e.totalDebit} = Cr ₹{e.totalCredit}</Text>
                                    </View>
                                ))}
                            </ScrollView>
                        </View>
                    </View>
                </Modal>

                {/* Create Tenancy Modal */}
                <Modal visible={createModal} transparent animationType="slide" onRequestClose={() => setCreateModal(false)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                                <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text }}>Reserve Live Rental Unit</Text>
                                <TouchableOpacity onPress={() => setCreateModal(false)}><Ionicons name="close" size={22} color={theme.textMuted} /></TouchableOpacity>
                            </View>
                            <Text style={[styles.label, { color: theme.text }]}>Live Property</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginBottom: 10 }}>
                                {liveProps.map((p: any) => {
                                    const active = String(p.propertyId) === form.propertyId;
                                    return (
                                        <TouchableOpacity key={String(p.propertyId)} onPress={() => setForm((f) => ({ ...f, propertyId: String(p.propertyId), monthlyRent: String(p.expectedRent || f.monthlyRent) }))} style={[styles.chip, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#2563EB' : theme.text }}>{p.projectName} #{p.unitNo}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            <Text style={[styles.label, { color: theme.text }]}>Tenant Lead</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginBottom: 10 }}>
                                {leads.map((l: any) => {
                                    const active = String(l._id) === form.tenantLeadId;
                                    return (
                                        <TouchableOpacity key={l._id} onPress={() => setForm((f) => ({ ...f, tenantLeadId: String(l._id) }))} style={[styles.chip, { borderColor: active ? '#0F766E' : theme.border, backgroundColor: active ? '#0F766E18' : theme.background }]}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#0F766E' : theme.text }}>{l.firstName} {l.lastName || ''}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            <Text style={[styles.label, { color: theme.text }]}>Monthly Rent (₹)</Text>
                            <TextInput keyboardType="numeric" value={form.monthlyRent} onChangeText={(v) => setForm((f) => ({ ...f, monthlyRent: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <Text style={[styles.label, { color: theme.text }]}>Security Deposit (₹)</Text>
                            <TextInput keyboardType="numeric" value={form.securityDepositAmount} onChangeText={(v) => setForm((f) => ({ ...f, securityDepositAmount: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <TouchableOpacity onPress={handleCreateBooking} style={[styles.smallBtn, { backgroundColor: '#2563EB', paddingVertical: 12 }]}>
                                <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Create Atomic Reservation</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </Modal>

                {/* Manual Receipt Modal */}
                <Modal visible={Boolean(payModal)} transparent animationType="slide" onRequestClose={() => setPayModal(null)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text, marginBottom: 10 }}>Record Manual Rent Receipt</Text>
                            <Text style={[styles.label, { color: theme.text }]}>Amount (₹)</Text>
                            <TextInput keyboardType="numeric" value={payAmt} onChangeText={setPayAmt} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <Text style={[styles.label, { color: theme.text }]}>Bank UTR / Receipt Reference</Text>
                            <TextInput value={payRef} onChangeText={setPayRef} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TouchableOpacity onPress={() => setPayModal(null)} style={[styles.smallBtn, { backgroundColor: '#64748B', flex: 1, paddingVertical: 11 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={handleRecordReceipt} style={[styles.smallBtn, { backgroundColor: '#059669', flex: 1, paddingVertical: 11 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Submit</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>
            </SafeAreaView>
        </RentalAccessGuard>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    toolbar: { padding: 14, borderBottomWidth: 1 },
    scroll: { flex: 1, padding: 14 },
    modePill: { flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
    chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, marginRight: 6, justifyContent: 'center' },
    addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#2563EB', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
    card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 10 },
    smallBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8 },
    smallBtnText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, maxHeight: '85%' },
    label: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
});
