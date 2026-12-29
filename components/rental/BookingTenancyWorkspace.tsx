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
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
    acknowledgeMoveInHandover,
    activateRentalTenancy,
    approveRentalOwnerStatement,
    approveRentalSettlement,
    authorizeMaintenanceWork,
    completeMaintenanceWork,
    createMaintenanceRequest,
    createRentalAgreement,
    createRentalSettlement,
    disburseRentalSettlement,
    generateRentalOwnerStatement,
    generateRentObligations,
    getExitSettlements,
    getHandovers,
    getKycCases,
    getMaintenanceRequests,
    getRentalAgreements,
    getRentalOwnerStatements,
    getRentalPoliceVerifications,
    getRentalSettlementEligibility,
    getRentalSettlements,
    getRentalTenancyLedger,
    getRentObligations,
    proposeExitSettlement,
    recordManualRentalPayment,
    reviewRentalKycCaseDecision,
    submitRentalPoliceVerification,
    terminateRentalTenancy,
    transitionRentalAgreement,
} from '@/services/rentalField.service';

const SUB_TABS = [
    { key: 'schedule', label: 'Schedule' },
    { key: 'ledger', label: 'Ledger' },
    { key: 'kyc', label: 'KYC & Police' },
    { key: 'agreements', label: 'Agreements' },
    { key: 'handover', label: 'Handover' },
    { key: 'maintenance', label: 'Maint.' },
    { key: 'payouts', label: 'Payouts' },
] as const;

type SubTabKey = (typeof SUB_TABS)[number]['key'];

export function BookingTenancyWorkspace({
    tenancyId,
    booking,
    onUpdated,
}: {
    tenancyId: string;
    booking?: any;
    onUpdated?: () => void;
}) {
    const router = useRouter();
    const { theme } = useTheme();
    const { isAdmin, can } = usePermissions();
    const canApprove = isAdmin || can('rentals', 'approve');

    const [subTab, setSubTab] = useState<SubTabKey>('schedule');
    const [loading, setLoading] = useState(true);
    const [obligations, setObligations] = useState<any[]>([]);
    const [ledger, setLedger] = useState<any>(null);
    const [kycCases, setKycCases] = useState<any[]>([]);
    const [policeCases, setPoliceCases] = useState<any[]>([]);
    const [agreements, setAgreements] = useState<any[]>([]);
    const [handovers, setHandovers] = useState<any[]>([]);
    const [exits, setExits] = useState<any[]>([]);
    const [maintenance, setMaintenance] = useState<any[]>([]);
    const [statements, setStatements] = useState<any[]>([]);
    const [settlements, setSettlements] = useState<any[]>([]);
    const [utrInput, setUtrInput] = useState('');
    const [maintTitle, setMaintTitle] = useState('');

    const loadAll = useCallback(async () => {
        if (!tenancyId) return;
        try {
            setLoading(true);
            const [ob, led, kyc, pol, agr, hnd, ext, mnt, stm, stl] = await Promise.all([
                Promise.resolve(getRentObligations({ tenancyId })).catch(() => []),
                Promise.resolve(getRentalTenancyLedger(tenancyId)).catch(() => null),
                Promise.resolve(getKycCases({ tenancyId })).catch(() => []),
                Promise.resolve(getRentalPoliceVerifications({ tenancyId })).catch(() => []),
                Promise.resolve(getRentalAgreements({ tenancyId })).catch(() => []),
                Promise.resolve(getHandovers({ tenancyId })).catch(() => []),
                Promise.resolve(getExitSettlements({ tenancyId })).catch(() => []),
                Promise.resolve(getMaintenanceRequests({ tenancyId })).catch(() => []),
                Promise.resolve(getRentalOwnerStatements({ tenancyId })).catch(() => []),
                Promise.resolve(getRentalSettlements({ tenancyId })).catch(() => []),
            ]);
            setObligations(Array.isArray(ob) ? ob : []);
            setLedger(led);
            setKycCases(Array.isArray(kyc) ? kyc : []);
            setPoliceCases(Array.isArray(pol) ? pol : []);
            setAgreements(Array.isArray(agr) ? agr : []);
            setHandovers(Array.isArray(hnd) ? hnd : []);
            setExits(Array.isArray(ext) ? ext : []);
            setMaintenance(Array.isArray(mnt) ? mnt : []);
            setStatements(Array.isArray(stm) ? stm : []);
            setSettlements(Array.isArray(stl) ? stl : []);
        } finally {
            setLoading(false);
        }
    }, [tenancyId]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const runAction = async (fn: () => Promise<any>, successMsg: string) => {
        try {
            await fn();
            Alert.alert('Done', successMsg);
            await loadAll();
            onUpdated?.();
        } catch (err: any) {
            Alert.alert('Action Failed', err?.response?.data?.message || err?.message || 'Operation failed');
        }
    };

    if (!tenancyId) {
        return (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={{ color: theme.textLight, fontSize: 12 }}>Tenancy record is not yet attached to this booking.</Text>
            </View>
        );
    }

    return (
        <View style={[styles.wrapper, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.title, { color: '#0F766E' }]}>
                7-Tab Tenancy Lifecycle Workspace ({booking?.rentalBookingMeta?.tenancyNumber || tenancyId.slice(-6)})
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {SUB_TABS.map((t) => {
                    const active = subTab === t.key;
                    return (
                        <TouchableOpacity
                            key={t.key}
                            onPress={() => setSubTab(t.key)}
                            style={[
                                styles.tabPill,
                                { backgroundColor: active ? '#0F766E' : 'transparent', borderColor: active ? '#0F766E' : theme.border },
                            ]}
                        >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: active ? '#fff' : theme.textLight }}>
                                {t.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>

            {loading ? (
                <ActivityIndicator color="#0F766E" style={{ marginVertical: 20 }} />
            ) : (
                <View style={{ marginTop: 10, gap: 8 }}>
                    {subTab === 'schedule' && (
                        <>
                            <View style={styles.btnRow}>
                                <TouchableOpacity onPress={() => runAction(() => activateRentalTenancy(tenancyId), 'Tenancy Activated')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                    <Text style={styles.btnText}>Activate Lease</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => runAction(() => generateRentObligations(1), 'Rent obligations generated')} style={[styles.btn, { backgroundColor: '#2563EB' }]}>
                                    <Text style={styles.btnText}>+ Generate Cycle</Text>
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => runAction(() => terminateRentalTenancy(tenancyId, { reason: 'Notice Period / Exit' }), 'Tenancy terminated')} style={[styles.btn, { backgroundColor: '#DC2626' }]}>
                                    <Text style={styles.btnText}>Terminate</Text>
                                </TouchableOpacity>
                            </View>
                            {obligations.length === 0 ? (
                                <Text style={[styles.empty, { color: theme.textLight }]}>No rent obligations scheduled yet.</Text>
                            ) : (
                                obligations.map((ob: any) => (
                                    <View key={ob._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.itemTitle, { color: theme.text }]}>{ob.periodKey} · {ob.obligationType || 'Rent'}</Text>
                                            <Text style={{ fontSize: 11, color: theme.textLight }}>
                                                ₹{Number(ob.dueAmount || 0).toLocaleString('en-IN')} · Paid ₹{Number(ob.paidAmount || 0).toLocaleString('en-IN')} · {ob.status}
                                            </Text>
                                        </View>
                                        {ob.status !== 'Paid' && (
                                            <TouchableOpacity
                                                onPress={() =>
                                                    runAction(
                                                        () =>
                                                            recordManualRentalPayment({
                                                                tenancyId,
                                                                obligationId: ob._id,
                                                                amount: Number(ob.dueAmount || 0) - Number(ob.paidAmount || 0),
                                                                paymentMode: 'UPI',
                                                                receiptReference: utrInput.trim() || `MOB-${Date.now()}`,
                                                                evidenceRef: utrInput.trim() || `MOB-EVID-${ob._id}`,
                                                            }),
                                                        'Rent payment recorded'
                                                    )
                                                }
                                                style={[styles.btn, { backgroundColor: '#0F766E' }]}
                                            >
                                                <Text style={styles.btnText}>Record Pay</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                ))
                            )}
                        </>
                    )}

                    {subTab === 'ledger' && (
                        <View style={{ gap: 6 }}>
                            <Text style={[styles.itemTitle, { color: theme.text }]}>
                                Double-Entry Trial Balance: {ledger?.isBalanced !== false ? 'Balanced ✅' : 'Check Needed'}
                            </Text>
                            <Text style={{ fontSize: 12, color: theme.textLight }}>
                                Debits: ₹{Number(ledger?.totalDebit || 0).toLocaleString('en-IN')} · Credits: ₹{Number(ledger?.totalCredit || 0).toLocaleString('en-IN')}
                            </Text>
                            {(ledger?.entries || ledger?.data || []).slice(0, 12).map((e: any, idx: number) => (
                                <View key={e._id || idx} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <Text style={{ fontSize: 12, color: theme.text, flex: 1 }}>{e.accountName || e.accountCode} · {e.narration || e.entryType}</Text>
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: e.debit ? '#DC2626' : '#16A34A' }}>
                                        {e.debit ? `Dr ₹${e.debit}` : `Cr ₹${e.credit}`}
                                    </Text>
                                </View>
                            ))}
                        </View>
                    )}

                    {subTab === 'kyc' && (
                        <View style={{ gap: 8 }}>
                            {kycCases.map((k: any) => (
                                <View key={k._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemTitle, { color: theme.text }]}>{k.kycNumber || 'KYC'} · {k.overallStatus}</Text>
                                    </View>
                                    {canApprove && !['Verified', 'Approved'].includes(k.overallStatus) && (
                                        <TouchableOpacity onPress={() => runAction(() => reviewRentalKycCaseDecision(k._id, 'Verified', 'Verified via Booking'), 'KYC Verified')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.btnText}>Verify KYC</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                            {policeCases.map((p: any) => (
                                <View key={p._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemTitle, { color: theme.text }]}>HarSamay Police · {p.status}</Text>
                                        <Text style={{ fontSize: 11, color: theme.textLight }}>{p.policeStationName || 'Police Station'}</Text>
                                    </View>
                                    {p.status === 'Pending' && (
                                        <TouchableOpacity onPress={() => runAction(() => submitRentalPoliceVerification(p._id, { haryanaPoliceRefNo: `HRY-${Date.now()}` }), 'Submitted to HarSamay')} style={[styles.btn, { backgroundColor: '#2563EB' }]}>
                                            <Text style={styles.btnText}>Submit</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                            {kycCases.length === 0 && policeCases.length === 0 && (
                                <Text style={[styles.empty, { color: theme.textLight }]}>No KYC or Police verification records yet.</Text>
                            )}
                        </View>
                    )}

                    {subTab === 'agreements' && (
                        <View style={{ gap: 8 }}>
                            <TouchableOpacity onPress={() => runAction(() => createRentalAgreement({ tenancyId, agreementType: 'Residential' }), 'Draft agreement created')} style={[styles.btn, { backgroundColor: '#0F766E', alignSelf: 'flex-start' }]}>
                                <Text style={styles.btnText}>+ New Agreement Draft</Text>
                            </TouchableOpacity>
                            {agreements.map((a: any) => (
                                <View key={a._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemTitle, { color: theme.text }]}>{a.agreementNumber || 'Agreement'} · {a.status}</Text>
                                    </View>
                                    {canApprove && a.status === 'Draft' && (
                                        <TouchableOpacity onPress={() => runAction(() => transitionRentalAgreement(a._id, 'approve', {}), 'Approved')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.btnText}>Approve</Text>
                                        </TouchableOpacity>
                                    )}
                                    {a.status === 'Approved' && (
                                        <TouchableOpacity onPress={() => runAction(() => transitionRentalAgreement(a._id, 'send-for-signature', {}), 'Sent for e-sign')} style={[styles.btn, { backgroundColor: '#2563EB' }]}>
                                            <Text style={styles.btnText}>Send E-Sign</Text>
                                        </TouchableOpacity>
                                    )}
                                    {canApprove && a.status === 'Signed' && (
                                        <TouchableOpacity onPress={() => runAction(() => transitionRentalAgreement(a._id, 'execute', {}), 'Executed')} style={[styles.btn, { backgroundColor: '#7C3AED' }]}>
                                            <Text style={styles.btnText}>Execute</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                        </View>
                    )}

                    {subTab === 'handover' && (
                        <View style={{ gap: 8 }}>
                            <TouchableOpacity onPress={() => router.push('/rental/handover' as any)} style={[styles.btn, { backgroundColor: '#0F766E', alignSelf: 'flex-start' }]}>
                                <Text style={styles.btnText}>Open Room-by-Room Handover Form</Text>
                            </TouchableOpacity>
                            {handovers.map((h: any) => (
                                <View key={h._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <Text style={[styles.itemTitle, { color: theme.text, flex: 1 }]}>Handover · {h.status}</Text>
                                    <TouchableOpacity onPress={() => runAction(() => acknowledgeMoveInHandover(h._id, { party: 'Tenant' }), 'Tenant acknowledged')} style={[styles.btn, { backgroundColor: '#2563EB' }]}>
                                        <Text style={styles.btnText}>Ack Tenant</Text>
                                    </TouchableOpacity>
                                </View>
                            ))}
                            <TouchableOpacity onPress={() => runAction(() => proposeExitSettlement({ tenancyId, deductions: [] }), 'Exit settlement proposed')} style={[styles.btn, { backgroundColor: '#D97706', alignSelf: 'flex-start' }]}>
                                <Text style={styles.btnText}>+ Propose Deposit Exit ({exits.length})</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {subTab === 'maintenance' && (
                        <View style={{ gap: 8 }}>
                            <View style={styles.btnRow}>
                                <TextInput
                                    placeholder="Maintenance issue title..."
                                    placeholderTextColor={theme.textLight}
                                    value={maintTitle}
                                    onChangeText={setMaintTitle}
                                    style={[styles.input, { color: theme.text, borderColor: theme.border, flex: 1 }]}
                                />
                                <TouchableOpacity
                                    onPress={() => {
                                        if (!maintTitle.trim()) return;
                                        runAction(
                                            () => createMaintenanceRequest({ tenancyId, title: maintTitle.trim(), category: 'Plumbing', estimatedCost: 1500 }),
                                            'Maintenance request logged'
                                        ).then(() => setMaintTitle(''));
                                    }}
                                    style={[styles.btn, { backgroundColor: '#0F766E' }]}
                                >
                                    <Text style={styles.btnText}>+ Ticket</Text>
                                </TouchableOpacity>
                            </View>
                            {maintenance.map((m: any) => (
                                <View key={m._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemTitle, { color: theme.text }]}>{m.title} · {m.status}</Text>
                                        <Text style={{ fontSize: 11, color: theme.textLight }}>Est. ₹{Number(m.estimatedCost || 0).toLocaleString('en-IN')}</Text>
                                    </View>
                                    {m.status === 'Reported' && (
                                        <TouchableOpacity onPress={() => runAction(() => authorizeMaintenanceWork(m._id, {}), 'Authorized')} style={[styles.btn, { backgroundColor: '#2563EB' }]}>
                                            <Text style={styles.btnText}>Authorize</Text>
                                        </TouchableOpacity>
                                    )}
                                    {m.status === 'In Progress' && (
                                        <TouchableOpacity onPress={() => runAction(() => completeMaintenanceWork(m._id, { actualCost: m.estimatedCost || 1000 }), 'Completed')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.btnText}>Complete</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                        </View>
                    )}

                    {subTab === 'payouts' && (
                        <View style={{ gap: 8 }}>
                            <View style={styles.btnRow}>
                                <TouchableOpacity onPress={() => runAction(() => generateRentalOwnerStatement(tenancyId, new Date().toISOString().slice(0, 7)), 'Owner statement generated')} style={[styles.btn, { backgroundColor: '#0F766E' }]}>
                                    <Text style={styles.btnText}>+ Statement</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={async () => {
                                        const elig = await getRentalSettlementEligibility(tenancyId).catch(() => null);
                                        const amt = Number(elig?.maxEligibleGrossPayable || booking?.rentalBookingMeta?.monthlyRent || 0);
                                        if (amt <= 0) {
                                            Alert.alert('Not Eligible Yet', 'Collect rent into owner escrow first.');
                                            return;
                                        }
                                        await runAction(() => createRentalSettlement({ tenancyId, grossRentPayableAllocated: amt }), 'Maker settlement initiated');
                                    }}
                                    style={[styles.btn, { backgroundColor: '#2563EB' }]}
                                >
                                    <Text style={styles.btnText}>+ Initiate Payout</Text>
                                </TouchableOpacity>
                            </View>
                            {statements.map((st: any) => (
                                <View key={st._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <Text style={[styles.itemTitle, { color: theme.text, flex: 1 }]}>{st.statementNumber} · {st.approvalStatus}</Text>
                                    {canApprove && st.approvalStatus !== 'Approved' && (
                                        <TouchableOpacity onPress={() => runAction(() => approveRentalOwnerStatement(st._id), 'Statement approved')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.btnText}>Approve</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                            {settlements.map((stl: any) => (
                                <View key={stl._id} style={[styles.itemCard, { borderColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemTitle, { color: theme.text }]}>{stl.settlementNumber} · ₹{Number(stl.netPayableToOwner || 0).toLocaleString('en-IN')}</Text>
                                        <Text style={{ fontSize: 11, color: theme.textLight }}>{stl.status}</Text>
                                    </View>
                                    {canApprove && ['Initiated', 'Pending Approval'].includes(stl.status) && (
                                        <TouchableOpacity onPress={() => runAction(() => approveRentalSettlement(stl._id), 'Checker Approved')} style={[styles.btn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.btnText}>Approve</Text>
                                        </TouchableOpacity>
                                    )}
                                    {canApprove && stl.status === 'Approved' && (
                                        <TouchableOpacity onPress={() => runAction(() => disburseRentalSettlement(stl._id, utrInput || `UTR-${Date.now()}`), 'Disbursed')} style={[styles.btn, { backgroundColor: '#7C3AED' }]}>
                                            <Text style={styles.btnText}>Disburse</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            ))}
                        </View>
                    )}
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 12 },
    card: { borderWidth: 1, borderRadius: 14, padding: 12 },
    title: { fontSize: 14, fontWeight: '800', marginBottom: 8 },
    tabRow: { flexDirection: 'row', gap: 6, paddingBottom: 4 },
    tabPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
    btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    btn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8 },
    btnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    itemCard: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, padding: 10 },
    itemTitle: { fontSize: 12, fontWeight: '800' },
    empty: { fontSize: 12, textAlign: 'center', paddingVertical: 10 },
    input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 12 },
});
