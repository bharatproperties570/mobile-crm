import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
    approveRentalOwnerStatement,
    generateRentalOwnerStatement,
    revealMaskedContact,
    reviewRentalKycCaseDecision,
    sendRentalPortalInvite,
    upsertOwnerBankProfile,
    verifyOwnerBankProfile,
} from '@/services/rentalField.service';

interface ContactRentalTabProps {
    contactId: string;
    rentalSummary: any;
    onRefresh: () => void;
}

export function ContactRentalTab({ contactId, rentalSummary, onRefresh }: ContactRentalTabProps) {
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const { isAdmin, can, hasRentalCapability } = usePermissions();
    const canApprove = isAdmin || can('rentals', 'approve');
    const canReveal = hasRentalCapability('contactReveal');

    const mandates: any[] = rentalSummary?.mandates || [];
    const tenancies: any[] = rentalSummary?.tenancies || [];
    const statements: any[] = rentalSummary?.statements || [];
    const kycCases: any[] = rentalSummary?.kycCases || [];
    const bankProfile = rentalSummary?.bankProfile || null;
    const effectiveId = rentalSummary?.effectiveContactId || contactId;

    const [editingBank, setEditingBank] = useState(false);
    const [savingBank, setSavingBank] = useState(false);
    const [busyId, setBusyId] = useState('');
    const [revealedPhone, setRevealedPhone] = useState('');
    const [bankForm, setBankForm] = useState({
        beneficiaryName: bankProfile?.beneficiaryName || '',
        bankName: bankProfile?.bankName || '',
        ifscCode: bankProfile?.ifscCode || '',
        maskedAccountLast4: bankProfile?.maskedAccountLast4 || '',
        gatewayFundAccountRef: bankProfile?.gatewayFundAccountRef || '',
    });

    useEffect(() => {
        if (bankProfile) {
            setBankForm({
                beneficiaryName: bankProfile.beneficiaryName || '',
                bankName: bankProfile.bankName || '',
                ifscCode: bankProfile.ifscCode || '',
                maskedAccountLast4: bankProfile.maskedAccountLast4 || '',
                gatewayFundAccountRef: bankProfile.gatewayFundAccountRef || '',
            });
        }
    }, [bankProfile]);

    const handleRevealContact = async () => {
        try {
            const res = await revealMaskedContact(effectiveId, { entityType: 'contact', entityId: contactId });
            const phone = res?.mobile || res?.phones?.[0]?.number || '';
            setRevealedPhone(phone || 'Revealed');
            if (phone) {
                Alert.alert('Audited Contact Reveal', phone, [
                    { text: 'Call', onPress: () => Linking.openURL(`tel:${phone}`).catch(() => {}) },
                    { text: 'OK' },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Blocked', err?.response?.data?.message || 'Permission denied for contact reveal');
        }
    };

    const handlePortalInvite = async (role: 'owner' | 'tenant') => {
        try {
            setBusyId(`invite_${role}`);
            await sendRentalPortalInvite(effectiveId, role);
            Alert.alert('Portal Invite Sent', `OTP invite triggered for ${role} portal access.`);
        } catch (err: any) {
            Alert.alert('Invite Failed', err?.response?.data?.message || 'Could not dispatch portal invite');
        } finally {
            setBusyId('');
        }
    };

    const handleSaveBank = async () => {
        try {
            setSavingBank(true);
            await upsertOwnerBankProfile(effectiveId, bankForm);
            setEditingBank(false);
            Alert.alert('Bank Saved', 'Owner bank profile updated (24h cooling period active).');
            onRefresh();
        } catch (err: any) {
            Alert.alert('Save Failed', err?.response?.data?.message || 'Could not update bank profile');
        } finally {
            setSavingBank(false);
        }
    };

    const handleVerifyBank = async (decision: 'Verified' | 'Rejected', waiveCooling = false) => {
        try {
            setBusyId(`bank_${decision}_${waiveCooling}`);
            await verifyOwnerBankProfile(effectiveId, decision, waiveCooling);
            Alert.alert('Bank Updated', decision === 'Rejected' ? 'Rejected' : waiveCooling ? 'Verified & cooling waived' : 'Verified');
            onRefresh();
        } catch (err: any) {
            Alert.alert('Verification Failed', err?.response?.data?.message || 'Requires approver rights');
        } finally {
            setBusyId('');
        }
    };

    return (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {/* Portal Actions & Audited Contact Reveal */}
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Rental Portal &amp; Contact Controls</Text>
                <View style={styles.btnRow}>
                    <TouchableOpacity
                        onPress={() => handlePortalInvite('owner')}
                        style={[styles.pillBtn, { backgroundColor: '#1E40AF' }]}
                    >
                        <Text style={styles.pillWhite}>Owner Portal Invite</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => handlePortalInvite('tenant')}
                        style={[styles.pillBtn, { backgroundColor: '#0F766E' }]}
                    >
                        <Text style={styles.pillWhite}>Tenant Portal Invite</Text>
                    </TouchableOpacity>
                    {canReveal && (
                        <TouchableOpacity
                            onPress={handleRevealContact}
                            style={[styles.pillBtn, { backgroundColor: isDarkMode ? 'rgba(124,58,237,0.2)' : '#F5F3FF', borderWidth: 1, borderColor: '#7C3AED' }]}
                        >
                            <Text style={{ color: '#7C3AED', fontSize: 12, fontWeight: '800' }}>
                                {revealedPhone ? `📞 ${revealedPhone}` : 'Audited Phone Reveal'}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* Mandates -> Deal */}
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Owner Mandates ({mandates.length})</Text>
                {mandates.length === 0 ? (
                    <Text style={{ color: theme.textLight, fontSize: 12 }}>No rental mandates linked.</Text>
                ) : (
                    mandates.map((m) => {
                        const dealId = m.dealId?._id || m.dealId;
                        return (
                            <TouchableOpacity
                                key={m._id}
                                disabled={!dealId}
                                onPress={() => dealId && router.push({ pathname: '/deal-detail', params: { id: String(dealId) } } as any)}
                                style={[styles.rowCard, { borderColor: theme.border }]}
                            >
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                                        {m.propertyId?.projectName || 'Property'} {m.propertyId?.unitNo || ''}
                                    </Text>
                                    <Text style={[styles.rowMeta, { color: theme.textLight }]}>
                                        {m.mandateType} · {m.status} · ₹{Number(m.expectedRent || 0).toLocaleString('en-IN')}/mo
                                    </Text>
                                </View>
                                {dealId ? (
                                    <View style={styles.linkBadge}>
                                        <Text style={{ color: '#2563EB', fontSize: 11, fontWeight: '800' }}>Open Deal →</Text>
                                    </View>
                                ) : null}
                            </TouchableOpacity>
                        );
                    })
                )}
            </View>

            {/* Tenancies -> Booking Detail */}
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Tenancies &amp; Leases ({tenancies.length})</Text>
                {tenancies.length === 0 ? (
                    <Text style={{ color: theme.textLight, fontSize: 12 }}>No rental tenancies for this contact.</Text>
                ) : (
                    tenancies.map((t) => (
                        <TouchableOpacity
                            key={t._id}
                            onPress={() =>
                                router.push(
                                    t.bookingId
                                        ? ({ pathname: '/booking-detail', params: { id: String(t.bookingId) } } as any)
                                        : ({ pathname: '/rental/tenancies', params: { id: String(t._id) } } as any)
                                )
                            }
                            style={[styles.rowCard, { borderColor: theme.border }]}
                        >
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.rowTitle, { color: theme.text }]}>{t.tenancyNumber}</Text>
                                <Text style={[styles.rowMeta, { color: theme.textLight }]}>
                                    {t.status} · ₹{Number(t.monthlyRent || 0).toLocaleString('en-IN')}/mo
                                </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
                        </TouchableOpacity>
                    ))
                )}
            </View>

            {/* Owner Bank Profile & Verification */}
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={styles.spaceBetween}>
                    <Text style={[styles.sectionTitle, { color: theme.text, marginBottom: 0 }]}>Owner Bank Profile</Text>
                    <TouchableOpacity onPress={() => setEditingBank((v) => !v)}>
                        <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>
                            {editingBank ? 'Cancel' : bankProfile ? 'Edit Bank' : '+ Add Bank'}
                        </Text>
                    </TouchableOpacity>
                </View>

                {editingBank ? (
                    <View style={{ gap: 8, marginTop: 10 }}>
                        <TextInput
                            placeholder="Beneficiary Name"
                            value={bankForm.beneficiaryName}
                            onChangeText={(v) => setBankForm((p) => ({ ...p, beneficiaryName: v }))}
                            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                        />
                        <TextInput
                            placeholder="Bank Name"
                            value={bankForm.bankName}
                            onChangeText={(v) => setBankForm((p) => ({ ...p, bankName: v }))}
                            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                        />
                        <TextInput
                            placeholder="IFSC Code"
                            value={bankForm.ifscCode}
                            onChangeText={(v) => setBankForm((p) => ({ ...p, ifscCode: v }))}
                            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                        />
                        <TextInput
                            placeholder="Masked Last 4 (e.g. XXXX1234)"
                            value={bankForm.maskedAccountLast4}
                            onChangeText={(v) => setBankForm((p) => ({ ...p, maskedAccountLast4: v }))}
                            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                        />
                        <TouchableOpacity
                            disabled={savingBank}
                            onPress={handleSaveBank}
                            style={[styles.pillBtn, { backgroundColor: '#2563EB', alignItems: 'center' }]}
                        >
                            <Text style={styles.pillWhite}>{savingBank ? 'Saving...' : 'Save Bank Profile'}</Text>
                        </TouchableOpacity>
                    </View>
                ) : bankProfile ? (
                    <View style={{ marginTop: 10 }}>
                        <Text style={[styles.rowTitle, { color: theme.text }]}>
                            {bankProfile.beneficiaryName} · {bankProfile.bankName || 'Bank'}
                        </Text>
                        <Text style={[styles.rowMeta, { color: theme.textLight }]}>
                            {bankProfile.maskedAccountLast4} ({bankProfile.ifscCode}) · Status: {bankProfile.verificationStatus}
                        </Text>
                        {canApprove && (
                            <View style={[styles.btnRow, { marginTop: 8 }]}>
                                {bankProfile.verificationStatus !== 'Verified' && (
                                    <>
                                        <TouchableOpacity onPress={() => handleVerifyBank('Verified', false)} style={[styles.pillBtn, { backgroundColor: '#16A34A' }]}>
                                            <Text style={styles.pillWhite}>Verify Bank</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity onPress={() => handleVerifyBank('Verified', true)} style={[styles.pillBtn, { backgroundColor: '#0F766E' }]}>
                                            <Text style={styles.pillWhite}>Verify &amp; Waive Cooling</Text>
                                        </TouchableOpacity>
                                    </>
                                )}
                                <TouchableOpacity onPress={() => handleVerifyBank('Rejected', false)} style={[styles.pillBtn, { backgroundColor: '#DC2626' }]}>
                                    <Text style={styles.pillWhite}>Reject</Text>
                                </TouchableOpacity>
                            </View>
                        )}
                    </View>
                ) : (
                    <Text style={{ color: theme.textLight, fontSize: 12, marginTop: 8 }}>No bank profile added yet.</Text>
                )}
            </View>

            {/* Owner Statements Generate & Approve */}
            {(statements.length > 0 || tenancies.length > 0) && (
                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.spaceBetween}>
                        <Text style={[styles.sectionTitle, { color: theme.text, marginBottom: 0 }]}>Owner Statements ({statements.length})</Text>
                        {tenancies[0]?._id && (
                            <TouchableOpacity
                                onPress={async () => {
                                    try {
                                        setBusyId('gen_stmt');
                                        await generateRentalOwnerStatement(tenancies[0]._id, new Date().toISOString().slice(0, 7));
                                        Alert.alert('Generated', 'Owner statement generated.');
                                        onRefresh();
                                    } catch (err: any) {
                                        Alert.alert('Error', err?.response?.data?.message || 'Could not generate statement');
                                    } finally {
                                        setBusyId('');
                                    }
                                }}
                            >
                                <Text style={{ color: '#0F766E', fontWeight: '800', fontSize: 12 }}>
                                    {busyId === 'gen_stmt' ? 'Generating...' : '+ Generate'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    {statements.map((st) => (
                        <View key={st._id} style={[styles.rowCard, { borderColor: theme.border, marginTop: 8 }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.rowTitle, { color: theme.text }]}>{st.statementNumber} · {st.periodKey}</Text>
                                <Text style={[styles.rowMeta, { color: theme.textLight }]}>
                                    ₹{Number(st.closingBalance ?? st.netPayable ?? 0).toLocaleString('en-IN')} · {st.approvalStatus || 'Draft'}
                                </Text>
                            </View>
                            {canApprove && st.approvalStatus !== 'Approved' && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await approveRentalOwnerStatement(st._id);
                                            Alert.alert('Approved', `${st.statementNumber} approved.`);
                                            onRefresh();
                                        } catch (err: any) {
                                            Alert.alert('Error', err?.response?.data?.message || 'Approval failed');
                                        }
                                    }}
                                    style={[styles.pillBtn, { backgroundColor: '#16A34A' }]}
                                >
                                    <Text style={styles.pillWhite}>Approve</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ))}
                </View>
            )}

            {/* KYC Cases */}
            {kycCases.length > 0 && (
                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Compliance &amp; KYC ({kycCases.length})</Text>
                    {kycCases.map((k) => (
                        <View key={k._id} style={[styles.rowCard, { borderColor: theme.border }]}>
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.rowTitle, { color: theme.text }]}>{k.kycNumber || 'KYC Case'}</Text>
                                <Text style={[styles.rowMeta, { color: theme.textLight }]}>{k.overallStatus}</Text>
                            </View>
                            {canApprove && !['Verified', 'Approved'].includes(k.overallStatus) && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await reviewRentalKycCaseDecision(k._id, 'Verified', 'Verified from Contact Detail');
                                            onRefresh();
                                        } catch (err: any) {
                                            Alert.alert('Error', err?.response?.data?.message || 'Could not verify KYC');
                                        }
                                    }}
                                    style={[styles.pillBtn, { backgroundColor: '#0F766E' }]}
                                >
                                    <Text style={styles.pillWhite}>Verify KYC</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ))}
                </View>
            )}
            {Boolean(busyId) && <ActivityIndicator color="#0F766E" style={{ marginTop: 8 }} />}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scroll: { padding: 16, paddingBottom: 110, gap: 12 },
    card: { borderWidth: 1, borderRadius: 16, padding: 14 },
    sectionTitle: { fontSize: 14, fontWeight: '800', marginBottom: 10 },
    spaceBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    pillBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    pillWhite: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    rowCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 8 },
    rowTitle: { fontSize: 13, fontWeight: '800' },
    rowMeta: { fontSize: 11, marginTop: 2 },
    linkBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: '#EFF6FF' },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
});
