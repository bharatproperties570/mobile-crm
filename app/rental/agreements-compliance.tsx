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
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    createRentalAgreement,
    createRentalPoliceVerification,
    decideRentalPoliceVerification,
    getKycCases,
    getRentalAgreements,
    getRentalPoliceVerifications,
    getTenancies,
    reviewRentalKycCaseDecision,
    submitRentalPoliceVerification,
    transitionRentalAgreement,
    uploadRentalKycDocument,
} from '@/services/rentalField.service';

export default function RentalAgreementsComplianceScreen() {
    const { theme } = useTheme();
    const { isAdmin, can } = usePermissions();
    const canApprove = isAdmin || can('rentals', 'approve');

    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState<'agreements' | 'kyc' | 'police'>('agreements');
    const [agreements, setAgreements] = useState<any[]>([]);
    const [kycCases, setKycCases] = useState<any[]>([]);
    const [policeCases, setPoliceCases] = useState<any[]>([]);
    const [tenancies, setTenancies] = useState<any[]>([]);

    const [policeRefModal, setPoliceRefModal] = useState<any | null>(null);
    const [policeRefNo, setPoliceRefNo] = useState('');

    const loadAll = useCallback(async () => {
        try {
            setLoading(true);
            const [aRes, kRes, pRes, tRes] = await Promise.all([
                getRentalAgreements(),
                getKycCases(),
                getRentalPoliceVerifications(),
                getTenancies({ limit: 40 }),
            ]);
            setAgreements(Array.isArray(aRes) ? aRes : []);
            setKycCases(Array.isArray(kRes) ? kRes : []);
            setPoliceCases(Array.isArray(pRes) ? pRes : []);
            setTenancies(Array.isArray(tRes) ? tRes : []);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const handleAgreementStep = async (
        agr: any,
        action: 'approve' | 'send-for-signature' | 'sign' | 'execute',
        body: Record<string, any> = {},
        label = 'Updated'
    ) => {
        try {
            await transitionRentalAgreement(agr._id, action, body);
            Alert.alert('Agreement Updated', label);
            loadAll();
        } catch (err: any) {
            Alert.alert('Action Blocked', err?.response?.data?.message || 'Could not advance agreement stage');
        }
    };

    const handleCaptureKycDoc = async (kycId: string) => {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
            Alert.alert('Permission Required', 'Gallery access is required to attach KYC proof.');
            return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
        if (res.canceled || !res.assets?.[0]) return;
        const asset = res.assets[0];
        try {
            await uploadRentalKycDocument(
                kycId,
                asset.uri,
                asset.fileName || `kyc_${Date.now()}.jpg`,
                asset.mimeType || 'image/jpeg',
                { partyRole: 'Tenant', docCategory: 'Identity', title: 'Mobile Captured ID' }
            );
            Alert.alert('Uploaded', 'KYC document securely encrypted & saved to Vault.');
            loadAll();
        } catch (err: any) {
            Alert.alert('Upload Failed', err?.response?.data?.message || 'KYC upload failed');
        }
    };

    return (
        <RentalAccessGuard capability="agreementsCompliance" featureTitle="Agreements & Compliance">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Agreements, KYC & Police"
                    subtitle="7-Stage E-Sign, Vault Compliance & HarSamay"
                    rightBadge={`${agreements.length} DOCS`}
                    onRefresh={loadAll}
                />

                <View style={[styles.toolbar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                        {([
                            ['agreements', `Agreements (${agreements.length})`],
                            ['kyc', `KYC (${kycCases.length})`],
                            ['police', `Police (${policeCases.length})`],
                        ] as const).map(([key, label]) => {
                            const active = tab === key;
                            return (
                                <TouchableOpacity key={key} onPress={() => setTab(key)} style={[styles.modePill, { borderColor: active ? '#4F46E5' : theme.border, backgroundColor: active ? '#4F46E518' : theme.background }]}>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: active ? '#4F46E5' : theme.textMuted }}>{label}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
                    ) : tab === 'agreements' ? (
                        <>
                            {tenancies[0] && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await createRentalAgreement({ tenancyId: tenancies[0]._id, agreementType: 'Residential', registrationRequirement: 'Not Required' });
                                            Alert.alert('Drafted', `Agreement drafted for ${tenancies[0].tenancyNumber}`);
                                            loadAll();
                                        } catch (err: any) {
                                            Alert.alert('Failed', err?.response?.data?.message || 'Could not draft agreement');
                                        }
                                    }}
                                    style={[styles.smallBtn, { backgroundColor: '#4F46E5', alignSelf: 'flex-start', marginBottom: 12 }]}
                                >
                                    <Text style={styles.smallBtnText}>+ Draft Agreement ({tenancies[0].tenancyNumber})</Text>
                                </TouchableOpacity>
                            )}
                            {agreements.map((agr: any) => (
                                <View key={agr._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                        <Text style={{ fontWeight: '900', color: theme.text }}>{agr.agreementNumber} (v{agr.currentVersion || 1})</Text>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#4F46E5' }}>{agr.lifecycleStage || 'Drafted'}</Text>
                                    </View>
                                    <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                        {agr.agreementType} • Rent: ₹{Number(agr.commercialTerms?.monthlyRent || 0).toLocaleString('en-IN')}/mo • Reg: {agr.registrationRequirement}
                                    </Text>
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                                        {!agr.approved?.status && canApprove && (
                                            <TouchableOpacity onPress={() => handleAgreementStep(agr, 'approve', {}, 'Agreement approved & locked')} style={[styles.smallBtn, { backgroundColor: '#16A34A' }]}>
                                                <Text style={styles.smallBtnText}>Approve Draft</Text>
                                            </TouchableOpacity>
                                        )}
                                        {agr.approved?.status && !agr.sentForSignature?.status && (
                                            <TouchableOpacity onPress={() => handleAgreementStep(agr, 'send-for-signature', {}, 'Sent for party E-Sign')} style={[styles.smallBtn, { backgroundColor: '#2563EB' }]}>
                                                <Text style={styles.smallBtnText}>Send E-Sign</Text>
                                            </TouchableOpacity>
                                        )}
                                        {agr.sentForSignature?.status && !agr.partiesSigned?.allSigned && (
                                            <TouchableOpacity onPress={() => handleAgreementStep(agr, 'sign', { party: 'Tenant' }, 'Party signature recorded')} style={[styles.smallBtn, { backgroundColor: '#7C3AED' }]}>
                                                <Text style={styles.smallBtnText}>Mark Signed</Text>
                                            </TouchableOpacity>
                                        )}
                                        {agr.partiesSigned?.allSigned && !agr.executed?.status && canApprove && (
                                            <TouchableOpacity onPress={() => handleAgreementStep(agr, 'execute', {}, 'Agreement executed')} style={[styles.smallBtn, { backgroundColor: '#0F172A' }]}>
                                                <Text style={styles.smallBtnText}>Execute Agreement</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                            ))}
                        </>
                    ) : tab === 'kyc' ? (
                        kycCases.map((k: any) => (
                            <View key={k._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontWeight: '900', color: theme.text }}>{k.kycNumber}</Text>
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: k.overallStatus === 'Verified' ? '#059669' : '#D97706' }}>{k.overallStatus}</Text>
                                </View>
                                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                    Docs: {(k.documents || []).length} • Tenant: {k.tenantIdentityStatus} • Owner: {k.ownerIdentityStatus}
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                    <TouchableOpacity onPress={() => handleCaptureKycDoc(k._id)} style={[styles.smallBtn, { backgroundColor: '#2563EB' }]}>
                                        <Text style={styles.smallBtnText}>Upload KYC Doc</Text>
                                    </TouchableOpacity>
                                    {canApprove && k.overallStatus !== 'Verified' && (
                                        <TouchableOpacity
                                            onPress={async () => {
                                                await reviewRentalKycCaseDecision(k._id, 'Verified', 'Verified via Mobile Compliance');
                                                loadAll();
                                            }}
                                            style={[styles.smallBtn, { backgroundColor: '#16A34A' }]}
                                        >
                                            <Text style={styles.smallBtnText}>Verify Case</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        ))
                    ) : (
                        <>
                            {tenancies[0] && (
                                <TouchableOpacity
                                    onPress={async () => {
                                        try {
                                            await createRentalPoliceVerification({ tenancyId: tenancies[0]._id, district: 'Gurugram', policeStationName: 'Sector 50 Police Station' });
                                            Alert.alert('Created', 'Haryana Police case created.');
                                            loadAll();
                                        } catch (err: any) {
                                            Alert.alert('Notice', err?.response?.data?.message || 'Already exists or blocked');
                                        }
                                    }}
                                    style={[styles.smallBtn, { backgroundColor: '#2563EB', alignSelf: 'flex-start', marginBottom: 12 }]}
                                >
                                    <Text style={styles.smallBtnText}>+ Create HarSamay Case</Text>
                                </TouchableOpacity>
                            )}
                            {policeCases.map((pv: any) => (
                                <View key={pv._id} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                        <Text style={{ fontWeight: '900', color: theme.text }}>{pv.caseNumber}</Text>
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: pv.status === 'Verified' ? '#059669' : '#D97706' }}>{pv.status}</Text>
                                    </View>
                                    <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                                        Thana: {pv.policeStationName || '—'}, {pv.district || 'Haryana'} • Ref: {pv.haryanaPoliceRefNo || 'Pending'}
                                    </Text>
                                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                        {pv.status === 'Pending' && (
                                            <TouchableOpacity onPress={() => { setPoliceRefModal(pv); setPoliceRefNo(''); }} style={[styles.smallBtn, { backgroundColor: '#2563EB' }]}>
                                                <Text style={styles.smallBtnText}>Record HarSamay Ref</Text>
                                            </TouchableOpacity>
                                        )}
                                        {pv.status === 'Submitted' && canApprove && (
                                            <TouchableOpacity
                                                onPress={async () => {
                                                    await decideRentalPoliceVerification(pv._id, 'Verified', 'Clearance verified');
                                                    loadAll();
                                                }}
                                                style={[styles.smallBtn, { backgroundColor: '#16A34A' }]}
                                            >
                                                <Text style={styles.smallBtnText}>Mark Verified</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                </View>
                            ))}
                        </>
                    )}
                </ScrollView>

                <Modal visible={Boolean(policeRefModal)} transparent animationType="fade" onRequestClose={() => setPoliceRefModal(null)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text, marginBottom: 10 }}>Record HarSamay Submission Ref</Text>
                            <TextInput placeholder="HS-2026-009182" placeholderTextColor={theme.textMuted} value={policeRefNo} onChangeText={setPoliceRefNo} style={[styles.input, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background, marginBottom: 12 }]} />
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TouchableOpacity onPress={() => setPoliceRefModal(null)} style={[styles.smallBtn, { backgroundColor: '#64748B', flex: 1, paddingVertical: 11 }]}>
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={async () => {
                                        if (!policeRefNo.trim() || !policeRefModal) return;
                                        await submitRentalPoliceVerification(policeRefModal._id, { haryanaPoliceRefNo: policeRefNo.trim() });
                                        setPoliceRefModal(null);
                                        loadAll();
                                    }}
                                    style={[styles.smallBtn, { backgroundColor: '#2563EB', flex: 1, paddingVertical: 11 }]}
                                >
                                    <Text style={[styles.smallBtnText, { textAlign: 'center' }]}>Save</Text>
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
    card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 10 },
    smallBtn: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8 },
    smallBtnText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
});
