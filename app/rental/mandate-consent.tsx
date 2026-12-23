import React, { useState, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
    SafeAreaView, ActivityIndicator, Alert, Linking, Platform
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    confirmMandateHeartbeat,
    getMandates,
    recordMandateConsent,
    revealMaskedContact,
    uploadRentalEntityDocument,
} from '@/services/rentalField.service';

const CONSENT_METHODS = ['Digital', 'Physical', 'WhatsApp', 'Phone Call', 'Email'] as const;

export default function MandateConsentScreen() {
    const { theme } = useTheme();
    const { hasRentalCapability } = usePermissions();
    const { id: paramId } = useLocalSearchParams<{ id?: string }>();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [mandates, setMandates] = useState<any[]>([]);
    const [selectedId, setSelectedId] = useState('');
    const [consentMethod, setConsentMethod] = useState<typeof CONSENT_METHODS[number]>('Physical');
    const [durationDays, setDurationDays] = useState('90');
    const [evidenceUrl, setEvidenceUrl] = useState('');
    const [heartbeatRemarks, setHeartbeatRemarks] = useState('');
    const [revealedPhones, setRevealedPhones] = useState<Record<string, string>>({});

    const canReveal = hasRentalCapability('contactReveal');

    const loadMandates = useCallback(async () => {
        try {
            setLoading(true);
            const list = await getMandates({ limit: 30 });
            const arr = Array.isArray(list) ? list : [];
            setMandates(arr);
            if (paramId && arr.some((x: any) => x._id === paramId)) {
                setSelectedId(paramId);
            } else if (arr.length > 0 && !selectedId) {
                setSelectedId(arr[0]._id);
            }
        } finally {
            setLoading(false);
        }
    }, [paramId]);

    useEffect(() => {
        loadMandates();
    }, [loadMandates]);

    const activeMandate = mandates.find((m) => m._id === selectedId) || mandates[0] || null;

    const getDaysLeft = (expiryDate?: string) => {
        if (!expiryDate) return null;
        return Math.ceil((new Date(expiryDate).getTime() - Date.now()) / 86400000);
    };

    const handleUploadConsentPhoto = async () => {
        try {
            const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!p.granted) {
                Alert.alert('Permission Required', 'Gallery access is required to attach signed mandate consent.');
                return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
            if (res.canceled || !res.assets?.[0]) return;
            if (!activeMandate?._id) {
                Alert.alert('Upload Blocked', 'Mandate record ID is missing.');
                return;
            }
            const uploaded = await uploadRentalEntityDocument('RentalMandate', res.assets[0], activeMandate._id, {
                entityName: activeMandate?.mandateCode || 'MandateConsent',
                docCategory: 'OwnerConsent',
            });
            setEvidenceUrl(uploaded.reference);
            Alert.alert(
                uploaded.isScanPending ? 'Security Scan Pending' : 'Uploaded',
                uploaded.isScanPending
                    ? 'Signed owner consent proof uploaded and queued for malware scanning.'
                    : 'Signed owner consent proof attached.'
            );
        } catch (err: any) {
            Alert.alert('Upload Failed', err?.message || 'Unable to upload consent photo');
        }
    };

    const handleCaptureCameraConsent = async () => {
        if (Platform.OS === 'web') return;
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) {
            Alert.alert('Permission Required', 'Camera access is needed.');
            return;
        }
        const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
        if (res.canceled || !res.assets?.[0]) return;
        try {
            if (!activeMandate?._id) {
                Alert.alert('Upload Blocked', 'Mandate record ID is missing.');
                return;
            }
            const uploaded = await uploadRentalEntityDocument('RentalMandate', res.assets[0], activeMandate._id, {
                entityName: activeMandate?.mandateCode || 'MandateConsent',
                docCategory: 'OwnerConsent',
            });
            setEvidenceUrl(uploaded.reference);
            Alert.alert(
                uploaded.isScanPending ? 'Security Scan Pending' : 'Captured',
                uploaded.isScanPending
                    ? 'Signed form photo uploaded and queued for malware scanning.'
                    : 'Signed form photo uploaded.'
            );
        } catch (err: any) {
            Alert.alert('Upload Error', err?.message || 'Could not upload photo while offline.');
        }
    };

    const handleSubmitConsent = async () => {
        if (!activeMandate?._id) return;
        setSubmitting(true);
        try {
            await recordMandateConsent(activeMandate._id, {
                consentMethod,
                consentEvidenceUrl: evidenceUrl.trim() || undefined,
                mandateDurationDays: Number(durationDays) || 90,
            });
            Alert.alert('Consent Recorded', `Owner consent recorded via ${consentMethod} (${Number(durationDays) || 90} days).`);
            setEvidenceUrl('');
            loadMandates();
        } catch (err: any) {
            Alert.alert('Consent Failed', err?.response?.data?.message || err?.message || 'Unable to record consent');
        } finally {
            setSubmitting(false);
        }
    };

    const handleHeartbeat = async (confirmedByOwner: boolean) => {
        if (!activeMandate?._id) return;
        setSubmitting(true);
        try {
            await confirmMandateHeartbeat(activeMandate.dealId?._id || activeMandate.dealId || activeMandate._id, {
                mandateId: activeMandate._id,
                confirmedByOwner,
                remarks: heartbeatRemarks.trim() || (confirmedByOwner ? 'Confirmed available on mobile check' : 'Owner asked to pause unit'),
            });
            Alert.alert(
                confirmedByOwner ? 'Heartbeat Confirmed' : 'Unit Placed on Hold',
                confirmedByOwner ? '72h availability timer reset cleanly.' : 'Property marked On-Hold pending owner update.'
            );
            setHeartbeatRemarks('');
            loadMandates();
        } catch (err: any) {
            Alert.alert('Heartbeat Error', err?.response?.data?.message || err?.message || 'Failed to update heartbeat');
        } finally {
            setSubmitting(false);
        }
    };

    const handleRevealOwner = async () => {
        const owner = activeMandate?.ownerContactId;
        if (!owner?._id) return;
        if (!canReveal) {
            Alert.alert('Restricted', 'Contact reveal capability is restricted for your role.');
            return;
        }
        try {
            const revealed = await revealMaskedContact(owner._id, {
                entityType: 'contact',
                entityId: activeMandate._id,
                purpose: 'Owner Mandate Consent & Availability Heartbeat',
            });
            if (revealed?.phone) {
                setRevealedPhones((prev) => ({ ...prev, [owner._id]: revealed.phone }));
                Alert.alert('Owner Contact Revealed (Audited)', `${revealed.name || 'Owner'}: ${revealed.phone}`, [
                    { text: 'Close', style: 'cancel' },
                    { text: 'Call Owner', onPress: () => Linking.openURL(`tel:${revealed.phone}`) },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Reveal Failed', err?.response?.data?.message || err?.message);
        }
    };

    const ownerObj = activeMandate?.ownerContactId || {};
    const ownerDisplayPhone = revealedPhones[ownerObj._id] || ownerObj?.phones?.[0]?.number || 'Masked';
    const daysLeft = getDaysLeft(activeMandate?.expiryDate);

    return (
        <RentalAccessGuard capability="mandatesConsent" featureTitle="Mandates & Consent">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Mandates & Heartbeat"
                    subtitle={activeMandate ? `${activeMandate.status} • ₹${Number(activeMandate.expectedRent || 0).toLocaleString('en-IN')}/mo` : 'Owner Mandates'}
                    rightBadge={`${mandates.length} MANDATES`}
                    onRefresh={loadMandates}
                />

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#0F766E" style={{ marginTop: 40 }} />
                    ) : mandates.length === 0 ? (
                        <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Ionicons name="document-text-outline" size={32} color="#0F766E" />
                            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text, marginTop: 10 }}>No Assigned Mandates</Text>
                        </View>
                    ) : (
                        <>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                {mandates.map((m) => {
                                    const active = activeMandate?._id === m._id;
                                    const dLeft = getDaysLeft(m.expiryDate);
                                    const expSoon = dLeft !== null && dLeft <= 15 && m.status === 'Active';
                                    return (
                                        <TouchableOpacity
                                            key={m._id}
                                            style={[
                                                styles.mandateChip,
                                                {
                                                    backgroundColor: active ? '#0F766E18' : theme.card,
                                                    borderColor: expSoon ? '#F59E0B' : active ? '#0F766E' : theme.border,
                                                },
                                            ]}
                                            onPress={() => setSelectedId(m._id)}
                                        >
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: active ? '#0F766E' : theme.text }}>
                                                {m.propertyId?.projectName || 'Property'} {m.propertyId?.unitNo || ''}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: expSoon ? '#B45309' : theme.textMuted }}>
                                                {m.status}{dLeft !== null ? ` • ${dLeft}d left` : ''}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {activeMandate ? (
                                <>
                                    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <View style={styles.rowBetween}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text }}>
                                                    {activeMandate.propertyId?.projectName || 'Unit'} • {activeMandate.propertyId?.unitNo || ''}
                                                </Text>
                                                <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
                                                    Owner: {ownerObj.name || 'Owner'} {ownerObj.surname || ''} • {ownerDisplayPhone}
                                                </Text>
                                            </View>
                                            {daysLeft !== null && daysLeft <= 15 ? (
                                                <View style={styles.warnBadge}>
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#92400E' }}>
                                                        {daysLeft <= 0 ? 'EXPIRED' : `${daysLeft}D EXPIRY`}
                                                    </Text>
                                                </View>
                                            ) : null}
                                        </View>
                                        {ownerObj._id && canReveal ? (
                                            <TouchableOpacity
                                                style={[styles.revealBtn, { backgroundColor: '#7C3AED18' }]}
                                                onPress={handleRevealOwner}
                                            >
                                                <Ionicons name="call-outline" size={16} color="#7C3AED" />
                                                <Text style={{ color: '#7C3AED', fontWeight: '800', fontSize: 12 }}>
                                                    Reveal Full Owner Number & Call (Audited)
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>

                                    {/* On-Spot Consent Capture */}
                                    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <Text style={[styles.cardTitle, { color: theme.text }]}>RECORD OWNER CONSENT</Text>
                                        <Text style={{ fontSize: 11, color: theme.textMuted, marginBottom: 8 }}>
                                            Allowed for Draft / Pending Consent mandates. Sets term & triggers Consent Received milestone.
                                        </Text>
                                        <View style={styles.pillWrap}>
                                            {CONSENT_METHODS.map((m) => (
                                                <TouchableOpacity
                                                    key={m}
                                                    style={[
                                                        styles.methodChip,
                                                        {
                                                            borderColor: consentMethod === m ? '#0F766E' : theme.borderStrong,
                                                            backgroundColor: consentMethod === m ? '#0F766E18' : 'transparent',
                                                        },
                                                    ]}
                                                    onPress={() => setConsentMethod(m)}
                                                >
                                                    <Text style={{ fontSize: 12, fontWeight: '700', color: consentMethod === m ? '#0F766E' : theme.text }}>
                                                        {m}
                                                    </Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 4 }}>Term (Days)</Text>
                                                <TextInput
                                                    value={durationDays}
                                                    onChangeText={setDurationDays}
                                                    keyboardType="numeric"
                                                    style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                                />
                                            </View>
                                            <View style={{ flex: 2 }}>
                                                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 4 }}>Proof URL (Optional)</Text>
                                                <TextInput
                                                    value={evidenceUrl}
                                                    onChangeText={setEvidenceUrl}
                                                    placeholder="Auto-filled on photo upload"
                                                    placeholderTextColor={theme.textLight}
                                                    style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                                />
                                            </View>
                                        </View>
                                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                            {Platform.OS !== 'web' ? (
                                                <TouchableOpacity
                                                    style={[styles.photoBtn, { backgroundColor: '#0F766E18', flex: 1 }]}
                                                    onPress={handleCaptureCameraConsent}
                                                >
                                                    <Ionicons name="camera-outline" size={16} color="#0F766E" />
                                                    <Text style={{ color: '#0F766E', fontWeight: '800', fontSize: 12 }}>Scan Form</Text>
                                                </TouchableOpacity>
                                            ) : null}
                                            <TouchableOpacity
                                                style={[styles.photoBtn, { backgroundColor: '#2563EB18', flex: 1 }]}
                                                onPress={handleUploadConsentPhoto}
                                            >
                                                <Ionicons name="cloud-upload-outline" size={16} color="#2563EB" />
                                                <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Upload Proof</Text>
                                            </TouchableOpacity>
                                        </View>
                                        <TouchableOpacity
                                            style={[
                                                styles.primaryBtn,
                                                {
                                                    backgroundColor: ['Draft', 'Pending Consent'].includes(activeMandate.status) ? '#0F766E' : '#94A3B8',
                                                },
                                            ]}
                                            disabled={submitting || !['Draft', 'Pending Consent'].includes(activeMandate.status)}
                                            onPress={handleSubmitConsent}
                                        >
                                            {submitting ? (
                                                <ActivityIndicator color="#fff" />
                                            ) : (
                                                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>
                                                    {['Draft', 'Pending Consent'].includes(activeMandate.status)
                                                        ? 'Record Owner Consent'
                                                        : `Consent Already ${activeMandate.status}`}
                                                </Text>
                                            )}
                                        </TouchableOpacity>
                                    </View>

                                    {/* 72h Availability Heartbeat Confirmation */}
                                    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <Text style={[styles.cardTitle, { color: theme.text }]}>72-HOUR AVAILABILITY HEARTBEAT</Text>
                                        <TextInput
                                            value={heartbeatRemarks}
                                            onChangeText={setHeartbeatRemarks}
                                            placeholder="Spoke with owner on call / WhatsApp..."
                                            placeholderTextColor={theme.textLight}
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, marginBottom: 10 }]}
                                        />
                                        <View style={{ flexDirection: 'row', gap: 10 }}>
                                            <TouchableOpacity
                                                style={[styles.primaryBtn, { backgroundColor: '#059669', flex: 1, marginTop: 0 }]}
                                                onPress={() => handleHeartbeat(true)}
                                                disabled={submitting}
                                            >
                                                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Owner Confirmed Still Available</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.primaryBtn, { backgroundColor: '#FEE2E2', marginTop: 0 }]}
                                                onPress={() => handleHeartbeat(false)}
                                                disabled={submitting}
                                            >
                                                <Text style={{ color: '#991B1B', fontWeight: '800', fontSize: 12 }}>Put On Hold</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                </>
                            ) : null}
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
    emptyCard: { borderRadius: 18, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 20 },
    mandateChip: { padding: 12, borderRadius: 14, borderWidth: 1.5, marginRight: 10, minWidth: 160 },
    card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
    cardTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4, marginBottom: 6 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    warnBadge: { backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    revealBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10, paddingVertical: 10, borderRadius: 10 },
    pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    methodChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
    photoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 10 },
    primaryBtn: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
