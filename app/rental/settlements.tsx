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
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    approveRentalOwnerStatement,
    approveRentalSettlement,
    createRentalSettlement,
    disburseRentalSettlement,
    generateRentalOwnerStatement,
    getRentalOwnerStatements,
    getRentalSettlementEligibility,
    getRentalSettlements,
    getTenancies,
    rejectRentalSettlement,
    settleMaintenanceVendorPayable,
} from '@/services/rentalField.service';

export default function RentalSettlementsScreen() {
    const { theme } = useTheme();
    const { isAdmin, can } = usePermissions();
    const { tenancyId: focusTenancyId } = useLocalSearchParams<{ tenancyId?: string }>();

    const canApprove = isAdmin || can('rentals', 'approve');

    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState<'settlements' | 'statements'>('settlements');
    const [settlements, setSettlements] = useState<any[]>([]);
    const [statements, setStatements] = useState<any[]>([]);
    const [tenancies, setTenancies] = useState<any[]>([]);

    // Create Settlement Modal
    const [createModal, setCreateModal] = useState(false);
    const [eligData, setEligData] = useState<any>(null);
    const [form, setForm] = useState({
        tenancyId: focusTenancyId || '',
        grossRentPayableAllocated: '',
        brokerageDeducted: '0',
        tdsDeducted: '0',
        beneficiaryName: '',
        maskedAccountLast4: 'XXXX1234',
        ifscCode: 'HDFC0001234',
    });

    // Action Prompt Modal (Disburse UTR / Reject Reason / Vendor 2230 Payout)
    const [promptModal, setPromptModal] = useState<{
        title: string;
        fieldLabel: string;
        defaultVal: string;
        onSubmit: (val: string) => Promise<void>;
    } | null>(null);
    const [promptInput, setPromptInput] = useState('');

    // Vendor Payable 2230 Modal
    const [vendorModal, setVendorModal] = useState(false);
    const [vendorForm, setVendorForm] = useState({ tenancyId: focusTenancyId || '', amount: '', vendorName: '', bankTransferRef: '' });

    const loadAll = useCallback(async () => {
        try {
            setLoading(true);
            const [setRes, stRes, tenRes] = await Promise.all([
                getRentalSettlements(),
                getRentalOwnerStatements(),
                getTenancies({ limit: 50 }),
            ]);
            setSettlements(Array.isArray(setRes) ? setRes : []);
            setStatements(Array.isArray(stRes) ? stRes : []);
            setTenancies(Array.isArray(tenRes) ? tenRes : []);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const handleSelectTenancyForSettlement = async (tid: string) => {
        setForm((f) => ({ ...f, tenancyId: tid }));
        const elig = await getRentalSettlementEligibility(tid).catch(() => null);
        setEligData(elig);
        if (elig?.availableOwnerRentPayable) {
            setForm((f) => ({ ...f, grossRentPayableAllocated: String(elig.availableOwnerRentPayable) }));
        }
    };

    const handleInitiate = async () => {
        if (!form.tenancyId || !Number(form.grossRentPayableAllocated) || !form.beneficiaryName.trim()) {
            Alert.alert('Required', 'Tenancy, Gross Amount, and Beneficiary Name are required.');
            return;
        }
        try {
            await createRentalSettlement({
                tenancyId: form.tenancyId,
                grossRentPayableAllocated: Number(form.grossRentPayableAllocated),
                brokerageDeducted: Number(form.brokerageDeducted || 0),
                tdsDeducted: Number(form.tdsDeducted || 0),
                payoutDestination: {
                    channel: 'NEFT',
                    beneficiaryName: form.beneficiaryName.trim(),
                    maskedAccountLast4: form.maskedAccountLast4.trim(),
                    ifscCode: form.ifscCode.trim(),
                },
                makerRemarks: 'Initiated via Mobile CRM',
            });
            setCreateModal(false);
            Alert.alert('Queued', 'Settlement initiated and queued for Checker approval.');
            loadAll();
        } catch (err: any) {
            Alert.alert('Initiation Failed', err?.response?.data?.message || 'Unable to initiate settlement');
        }
    };

    const handleGenerateStatement = async () => {
        const tid = form.tenancyId || tenancies[0]?._id;
        if (!tid) {
            Alert.alert('No Tenancy', 'Create an active tenancy first.');
            return;
        }
        const periodKey = new Date().toISOString().slice(0, 7);
        try {
            await generateRentalOwnerStatement(String(tid), periodKey);
            Alert.alert('Generated', `Owner Monthly Statement generated for ${periodKey}`);
            loadAll();
        } catch (err: any) {
            Alert.alert('Failed', err?.response?.data?.message || 'Statement generation failed');
        }
    };

    return (
        <RentalAccessGuard capability="settlements" featureTitle="Settlements & Statements">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Owner Settlements & Statements"
                    subtitle="Maker-Checker Payouts, 2230 Vendor & Ledger Statements"
                    rightBadge={`${settlements.length} PAYOUTS`}
                    onRefresh={loadAll}
                />

                <View style={[styles.toolbar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                        {(['settlements', 'statements'] as const).map((t) => {
                            const active = tab === t;
                            return (
                                <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.modePill, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}>
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#2563EB' : theme.textMuted }}>
                                        {t === 'settlements' ? `Payouts (${settlements.length})` : `Statements (${statements.length})`}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {tab === 'settlements' ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity onPress={() => setCreateModal(true)} style={[styles.smallBtn, { backgroundColor: '#2563EB', flex: 1 }]}>
                                <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>+ Initiate Owner Settlement</Text>
                            </TouchableOpacity>
                            {canApprove && (
                                <TouchableOpacity onPress={() => setVendorModal(true)} style={[styles.smallBtn, { backgroundColor: '#7C3AED', flex: 1 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Settle Vendor (2230)</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ) : (
                        <TouchableOpacity onPress={handleGenerateStatement} style={[styles.smallBtn, { backgroundColor: '#0F766E', alignSelf: 'flex-start' }]}>
                            <Text style={styles.smallBtnText}>+ Generate Current Month Statement</Text>
                        </TouchableOpacity>
                    )}
                </View>

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 40 }} />
                    ) : tab === 'settlements' ? (
                        settlements.map((s: any) => (
                            <View key={s._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontWeight: '900', color: theme.text }}>{s.settlementNumber}</Text>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: s.status === 'Disbursed' ? '#059669' : s.status === 'Rejected' ? '#DC2626' : '#D97706' }}>{s.status}</Text>
                                </View>
                                <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text, marginTop: 4 }}>
                                    Net: ₹{Number(s.netPayableToOwner || 0).toLocaleString('en-IN')} • {s.payoutDestination?.beneficiaryName || 'Owner'} ({s.payoutDestination?.maskedAccountLast4 || 'NEFT'})
                                </Text>
                                <Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
                                    Gross ₹{Number(s.grossRentPayableAllocated || 0).toLocaleString('en-IN')} − Brk ₹{Number(s.brokerageDeducted || 0).toLocaleString('en-IN')} − TDS ₹{Number(s.tdsDeducted || 0).toLocaleString('en-IN')}
                                </Text>
                                {canApprove && (
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                                        {s.status === 'Pending Approval' && (
                                            <TouchableOpacity
                                                onPress={async () => {
                                                    try {
                                                        await approveRentalSettlement(s._id);
                                                        Alert.alert('Approved', 'Checker approval recorded.');
                                                        loadAll();
                                                    } catch (err: any) {
                                                        Alert.alert('Checker Denied', err?.response?.data?.message || 'Approval failed');
                                                    }
                                                }}
                                                style={[styles.smallBtn, { backgroundColor: '#16A34A' }]}
                                            >
                                                <Text style={styles.smallBtnText}>Checker Approve</Text>
                                            </TouchableOpacity>
                                        )}
                                        {['Pending Approval', 'Approved'].includes(s.status) && (
                                            <TouchableOpacity
                                                onPress={() => {
                                                    setPromptInput('Balance mismatch');
                                                    setPromptModal({
                                                        title: `Reject ${s.settlementNumber}`,
                                                        fieldLabel: 'Rejection Reason',
                                                        defaultVal: 'Balance mismatch',
                                                        onSubmit: async (reason) => {
                                                            await rejectRentalSettlement(s._id, reason);
                                                            loadAll();
                                                        },
                                                    });
                                                }}
                                                style={[styles.smallBtn, { backgroundColor: '#DC2626' }]}
                                            >
                                                <Text style={styles.smallBtnText}>Reject</Text>
                                            </TouchableOpacity>
                                        )}
                                        {s.status === 'Approved' && (
                                            <TouchableOpacity
                                                onPress={() => {
                                                    const def = `UTR-${Date.now()}`;
                                                    setPromptInput(def);
                                                    setPromptModal({
                                                        title: `Disburse ${s.settlementNumber}`,
                                                        fieldLabel: 'Bank UTR Reference',
                                                        defaultVal: def,
                                                        onSubmit: async (ref) => {
                                                            await disburseRentalSettlement(s._id, ref);
                                                            loadAll();
                                                        },
                                                    });
                                                }}
                                                style={[styles.smallBtn, { backgroundColor: '#2563EB' }]}
                                            >
                                                <Text style={styles.smallBtnText}>Confirm Disbursement</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                )}
                            </View>
                        ))
                    ) : (
                        statements.map((st: any) => (
                            <View key={st._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontWeight: '900', color: theme.text }}>{st.statementNumber} • {st.periodKey}</Text>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: st.statementApproval?.status === 'Approved' ? '#059669' : '#D97706' }}>
                                        {st.statementApproval?.status || 'Draft'}
                                    </Text>
                                </View>
                                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                    Collected: ₹{Number(st.rentCollected || 0).toLocaleString('en-IN')} • Deductions: ₹{Number(st.approvedMaintenanceDeductions || 0).toLocaleString('en-IN')} • Closing Bal: ₹{Number(st.closingBalance || 0).toLocaleString('en-IN')}
                                </Text>
                                {canApprove && st.statementApproval?.status !== 'Approved' && (
                                    <TouchableOpacity
                                        onPress={async () => {
                                            try {
                                                await approveRentalOwnerStatement(st._id);
                                                Alert.alert('Approved', 'Owner statement approved.');
                                                loadAll();
                                            } catch (err: any) {
                                                Alert.alert('Failed', err?.response?.data?.message || 'Approval failed');
                                            }
                                        }}
                                        style={[styles.smallBtn, { backgroundColor: '#16A34A', alignSelf: 'flex-start', marginTop: 8 }]}
                                    >
                                        <Text style={styles.smallBtnText}>Approve Statement</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        ))
                    )}
                </ScrollView>

                {/* Initiate Settlement Modal */}
                <Modal visible={createModal} transparent animationType="slide" onRequestClose={() => setCreateModal(false)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                                <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text }}>Initiate Settlement (Maker)</Text>
                                <TouchableOpacity onPress={() => setCreateModal(false)}><Ionicons name="close" size={22} color={theme.textMuted} /></TouchableOpacity>
                            </View>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginBottom: 8 }}>
                                {tenancies.map((t: any) => {
                                    const active = String(t._id) === form.tenancyId;
                                    return (
                                        <TouchableOpacity key={t._id} onPress={() => handleSelectTenancyForSettlement(String(t._id))} style={[styles.chip, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#2563EB' : theme.text }}>{t.tenancyNumber}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            {eligData && (
                                <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700', marginBottom: 8 }}>
                                    Available Owner Rent Payable: ₹{Number(eligData.availableOwnerRentPayable || 0).toLocaleString('en-IN')}
                                </Text>
                            )}
                            <Text style={[styles.label, { color: theme.text }]}>Gross Rent Payable (₹)</Text>
                            <TextInput keyboardType="numeric" value={form.grossRentPayableAllocated} onChangeText={(v) => setForm((f) => ({ ...f, grossRentPayableAllocated: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <Text style={[styles.label, { color: theme.text }]}>Beneficiary Name</Text>
                            <TextInput value={form.beneficiaryName} onChangeText={(v) => setForm((f) => ({ ...f, beneficiaryName: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <Text style={[styles.label, { color: theme.text }]}>Masked Account (XXXX1234)</Text>
                            <TextInput value={form.maskedAccountLast4} onChangeText={(v) => setForm((f) => ({ ...f, maskedAccountLast4: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <TouchableOpacity onPress={handleInitiate} style={[styles.smallBtn, { backgroundColor: '#2563EB', paddingVertical: 12 }]}>
                                <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Submit to Checker</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </Modal>

                {/* Vendor 2230 Payable Modal */}
                <Modal visible={vendorModal} transparent animationType="slide" onRequestClose={() => setVendorModal(false)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text, marginBottom: 10 }}>Settle Vendor Payable (2230)</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40, marginBottom: 8 }}>
                                {tenancies.map((t: any) => {
                                    const active = String(t._id) === vendorForm.tenancyId;
                                    return (
                                        <TouchableOpacity key={t._id} onPress={() => setVendorForm((f) => ({ ...f, tenancyId: String(t._id) }))} style={[styles.chip, { borderColor: active ? '#7C3AED' : theme.border, backgroundColor: active ? '#7C3AED18' : theme.background }]}>
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#7C3AED' : theme.text }}>{t.tenancyNumber}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            <TextInput placeholder="Vendor Name" placeholderTextColor={theme.textMuted} value={vendorForm.vendorName} onChangeText={(v) => setVendorForm((f) => ({ ...f, vendorName: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <TextInput placeholder="Amount (₹)" placeholderTextColor={theme.textMuted} keyboardType="numeric" value={vendorForm.amount} onChangeText={(v) => setVendorForm((f) => ({ ...f, amount: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 8 }]} />
                            <TextInput placeholder="Bank Transfer UTR Ref" placeholderTextColor={theme.textMuted} value={vendorForm.bankTransferRef} onChangeText={(v) => setVendorForm((f) => ({ ...f, bankTransferRef: v }))} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TouchableOpacity onPress={() => setVendorModal(false)} style={[styles.smallBtn, { backgroundColor: '#64748B', flex: 1, paddingVertical: 11 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await settleMaintenanceVendorPayable({
                                                tenancyId: vendorForm.tenancyId,
                                                amount: Number(vendorForm.amount),
                                                vendorName: vendorForm.vendorName || 'Approved Vendor',
                                                bankTransferRef: vendorForm.bankTransferRef,
                                            });
                                            setVendorModal(false);
                                            Alert.alert('Settled', 'Maintenance vendor payable cleared (Dr 2230 / Cr 1200).');
                                            loadAll();
                                        } catch (err: any) {
                                            Alert.alert('Failed', err?.response?.data?.message || 'Vendor payout failed');
                                        }
                                    }}
                                    style={[styles.smallBtn, { backgroundColor: '#7C3AED', flex: 1, paddingVertical: 11 }]}
                                >
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Confirm</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>

                {/* Reusable Text Prompt Modal */}
                <Modal visible={Boolean(promptModal)} transparent animationType="fade" onRequestClose={() => setPromptModal(null)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text, marginBottom: 10 }}>{promptModal?.title}</Text>
                            <Text style={[styles.label, { color: theme.text }]}>{promptModal?.fieldLabel}</Text>
                            <TextInput value={promptInput} onChangeText={setPromptInput} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TouchableOpacity onPress={() => setPromptModal(null)} style={[styles.smallBtn, { backgroundColor: '#64748B', flex: 1, paddingVertical: 11 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={async () => {
                                        if (!promptInput.trim() || !promptModal) return;
                                        try {
                                            await promptModal.onSubmit(promptInput.trim());
                                            setPromptModal(null);
                                        } catch (err: any) {
                                            Alert.alert('Failed', err?.response?.data?.message || 'Operation failed');
                                        }
                                    }}
                                    style={[styles.smallBtn, { backgroundColor: '#2563EB', flex: 1, paddingVertical: 11 }]}
                                >
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Confirm</Text>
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
    chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, marginRight: 6 },
    card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 10 },
    smallBtn: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8 },
    smallBtnText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, maxHeight: '85%' },
    label: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
});
