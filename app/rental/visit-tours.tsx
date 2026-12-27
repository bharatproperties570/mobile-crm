import React, { useState, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
    SafeAreaView, ActivityIndicator, Alert, Linking, Modal
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    getCurrentPositionBestEffort,
    getVisitBatches,
    optimizeVisitStops,
    revealMaskedContact,
    selectVisitPropertyAndApply,
    updateVisitStop,
} from '@/services/rentalField.service';

export default function RentalVisitToursScreen() {
    const { theme } = useTheme();
    const { hasRentalCapability } = usePermissions();
    const { id: paramBatchId } = useLocalSearchParams<{ id?: string }>();

    const [loading, setLoading] = useState(true);
    const [batches, setBatches] = useState<any[]>([]);
    const [selectedBatchId, setSelectedBatchId] = useState('');
    const [revealedPhones, setRevealedPhones] = useState<Record<string, string>>({});

    // Feedback Modal state
    const [feedbackModal, setFeedbackModal] = useState<{ visible: boolean; visit: any | null }>({ visible: false, visit: null });
    const [rating, setRating] = useState(4);
    const [interestLevel, setInterestLevel] = useState<'Hot' | 'Warm' | 'Cold' | 'Not Interested'>('Warm');
    const [nextAction, setNextAction] = useState('Follow Up Call');
    const [remarks, setRemarks] = useState('');

    const loadBatches = useCallback(async () => {
        try {
            setLoading(true);
            const list = await getVisitBatches();
            const arr = Array.isArray(list) ? list : [];
            setBatches(arr);
            if (paramBatchId && arr.some((b: any) => b._id === paramBatchId)) {
                setSelectedBatchId(paramBatchId);
            } else if (arr.length > 0 && !selectedBatchId) {
                setSelectedBatchId(arr[0]._id);
            }
        } finally {
            setLoading(false);
        }
    }, [paramBatchId]);

    useEffect(() => {
        loadBatches();
    }, [loadBatches]);

    const activeBatch = batches.find((b) => b._id === selectedBatchId) || batches[0] || null;
    const canReveal = hasRentalCapability('contactReveal');

    const handleRevealPhone = async (contactId: string, entityType: 'contact' | 'lead', label: string) => {
        if (!canReveal) {
            Alert.alert('Restricted', 'Contact reveal permission is required from User Management.');
            return;
        }
        try {
            const revealed = await revealMaskedContact(contactId, {
                entityType,
                entityId: activeBatch?._id,
                purpose: `RM Visit Tour Coordination (${label})`,
            });
            const phone = revealed?.phone || '';
            if (phone) {
                setRevealedPhones((prev) => ({ ...prev, [contactId]: phone }));
                Alert.alert('Contact Revealed (Audited)', `${label}: ${phone}`, [
                    { text: 'Close', style: 'cancel' },
                    { text: 'Call Now', onPress: () => Linking.openURL(`tel:${phone}`) },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Unable to reveal contact');
        }
    };

    const handleOptimizeRoute = async () => {
        if (!activeBatch?.visits?.length) return;
        const propIds = activeBatch.visits
            .map((v: any) => String(v.propertyId?._id || v.propertyId || ''))
            .filter(Boolean);
        try {
            const res = await optimizeVisitStops(propIds);
            const orderedIds: string[] = Array.isArray(res?.orderedIds) ? res.orderedIds.map(String) : [];
            if (orderedIds.length > 0 && activeBatch?._id) {
                const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
                setBatches((prev) =>
                    prev.map((b) => {
                        if (b._id !== activeBatch._id || !Array.isArray(b.visits)) return b;
                        const sortedVisits = [...b.visits].sort((v1, v2) => {
                            const id1 = String(v1.propertyId?._id || v1.propertyId || '');
                            const id2 = String(v2.propertyId?._id || v2.propertyId || '');
                            return (orderMap.get(id1) ?? 999) - (orderMap.get(id2) ?? 999);
                        });
                        return { ...b, visits: sortedVisits };
                    })
                );
            }
            Alert.alert(
                res?.optimized ? 'Route Optimized' : 'Route Checked',
                res?.optimized
                    ? `Stops ordered via ${res.optimizationSource || 'Maps'}.`
                    : res?.reason || 'Using scheduled stop sequence.'
            );
        } catch (err: any) {
            Alert.alert('Optimize Error', err?.response?.data?.message || err?.message);
        }
    };

    const openGoogleMapsTour = () => {
        if (!activeBatch?.visits?.length) return;
        const coords = activeBatch.visits
            .map((v: any) => {
                const p = v.propertyId;
                const lat = p?.geoPoint?.coordinates?.[1] ?? p?.latitude;
                const lng = p?.geoPoint?.coordinates?.[0] ?? p?.longitude;
                if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
                    return `${lat},${lng}`;
                }
                const query = [p?.projectName, p?.sector, p?.city].filter(Boolean).join(', ');
                return query ? encodeURIComponent(query) : null;
            })
            .filter(Boolean);

        if (coords.length === 0) {
            Alert.alert('No Coordinates', 'Properties in this batch have no coordinates or address to open in Maps.');
            return;
        }
        const destination = coords[coords.length - 1];
        const waypoints = coords.slice(0, -1).join('|');
        const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}${waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ''}`;
        Linking.openURL(url);
    };

    const handleStartStop = async (visit: any) => {
        if (!activeBatch?._id) return;
        const gps = await getCurrentPositionBestEffort();
        try {
            const res = await updateVisitStop(
                activeBatch._id,
                visit._id,
                {
                    status: 'Started',
                    ...(gps ? { gpsCheckIn: { latitude: gps.latitude, longitude: gps.longitude, capturedAt: gps.capturedAt } } : {}),
                },
                `Start Stop ${visit.propertyId?.unitNo || ''}`
            );
            if (res.queuedOffline) {
                Alert.alert('Queued Offline', 'Stop check-in queued for sync.');
            } else {
                loadBatches();
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Unable to start stop');
        }
    };

    const handleSaveVisitFeedback = async () => {
        if (!activeBatch?._id || !feedbackModal.visit) return;
        const visit = feedbackModal.visit;
        try {
            const res = await updateVisitStop(
                activeBatch._id,
                visit._id,
                {
                    status: 'Visited',
                    tenantFeedback: {
                        rating,
                        interested: interestLevel === 'Hot' || interestLevel === 'Warm',
                        interestLevel,
                        nextAction,
                        remarks,
                    },
                },
                `Visited ${visit.propertyId?.projectName || 'Property'}`
            );
            setFeedbackModal({ visible: false, visit: null });
            setRemarks('');
            if (res.queuedOffline) {
                Alert.alert('Saved Offline', 'Visit feedback queued in Offline Outbox.');
            } else {
                Alert.alert('Visit Logged', 'Tenant feedback & next CRM follow-up saved.');
                loadBatches();
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Failed to save visit feedback');
        }
    };

    const handleSelectForApplication = async (visit: any) => {
        if (!activeBatch?._id) return;
        const propertyId = String(visit.propertyId?._id || visit.propertyId);
        Alert.alert(
            'Submit Application?',
            `Shortlist & submit ${visit.propertyId?.projectName || 'this unit'} for Owner Approval?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Submit Application',
                    onPress: async () => {
                        try {
                            await selectVisitPropertyAndApply(activeBatch._id, {
                                propertyId,
                                proposedRent: visit.mandateId?.expectedRent,
                                proposedDeposit: visit.mandateId?.expectedSecurityDeposit,
                                leaseMonths: 11,
                                tenantProfileSummary: 'Submitted by RM on field tour',
                            });
                            Alert.alert('Submitted', 'Property selected & submitted for Owner Approval!');
                            loadBatches();
                        } catch (err: any) {
                            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Selection failed');
                        }
                    },
                },
            ]
        );
    };

    return (
        <RentalAccessGuard capability="visitTours" featureTitle="RM Visit Tours">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="RM Visit Tours"
                    subtitle={activeBatch ? `${activeBatch.batchNumber} • ${activeBatch.status}` : 'Multi-Property Itinerary'}
                    rightBadge={`${batches.length} BATCHES`}
                    onRefresh={loadBatches}
                />

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 40 }} />
                    ) : batches.length === 0 ? (
                        <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Ionicons name="navigate-outline" size={32} color="#2563EB" />
                            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text, marginTop: 10 }}>No Active Visit Batches</Text>
                            <Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center', marginTop: 4 }}>
                                Dispatched 3-8 property RM tours assigned to you will appear here.
                            </Text>
                        </View>
                    ) : (
                        <>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                {batches.map((b) => {
                                    const active = activeBatch?._id === b._id;
                                    return (
                                        <TouchableOpacity
                                            key={b._id}
                                            style={[
                                                styles.batchChip,
                                                {
                                                    backgroundColor: active ? '#2563EB18' : theme.card,
                                                    borderColor: active ? '#2563EB' : theme.border,
                                                },
                                            ]}
                                            onPress={() => setSelectedBatchId(b._id)}
                                        >
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#2563EB' : theme.text }}>
                                                {b.batchNumber}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: theme.textMuted }}>
                                                {(b.visits || []).length} stops • {b.status}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {activeBatch ? (
                                <>
                                    <View style={[styles.summaryCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <Text style={[styles.leadTitle, { color: theme.text }]}>
                                            Tenant: {`${activeBatch.tenantLeadId?.firstName || ''} ${activeBatch.tenantLeadId?.lastName || ''}`.trim() || 'Prospect'}
                                        </Text>
                                        <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
                                            Phone: {revealedPhones[activeBatch.tenantLeadId?._id] || activeBatch.tenantLeadId?.mobile || 'Masked'}
                                        </Text>
                                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                            <TouchableOpacity
                                                style={[styles.tourBtn, { backgroundColor: '#2563EB' }]}
                                                onPress={openGoogleMapsTour}
                                            >
                                                <Ionicons name="map-outline" size={16} color="#fff" />
                                                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Open Tour Map</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                style={[styles.tourBtn, { backgroundColor: '#2563EB18' }]}
                                                onPress={handleOptimizeRoute}
                                            >
                                                <Ionicons name="git-branch-outline" size={16} color="#2563EB" />
                                                <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Optimize</Text>
                                            </TouchableOpacity>
                                            {activeBatch.tenantLeadId?._id && canReveal ? (
                                                <TouchableOpacity
                                                    style={[styles.tourBtn, { backgroundColor: '#7C3AED18' }]}
                                                    onPress={() => handleRevealPhone(activeBatch.tenantLeadId._id, 'lead', 'Tenant')}
                                                >
                                                    <Ionicons name="call-outline" size={16} color="#7C3AED" />
                                                    <Text style={{ color: '#7C3AED', fontWeight: '800', fontSize: 12 }}>Reveal</Text>
                                                </TouchableOpacity>
                                            ) : null}
                                        </View>
                                    </View>

                                    {(activeBatch.visits || []).map((v: any, idx: number) => {
                                        const prop = v.propertyId || {};
                                        const owner = v.ownerContactId || {};
                                        const ownerPhone = revealedPhones[owner._id] || owner.phones?.[0]?.number || 'Masked';
                                        return (
                                            <View key={v._id || idx} style={[styles.stopCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                                <View style={styles.stopHeader}>
                                                    <View style={styles.seqCircle}>
                                                        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>{v.sequence || idx + 1}</Text>
                                                    </View>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text }}>
                                                            {prop.projectName || 'Rental Unit'} {prop.unitNo || prop.unitNumber ? `• ${prop.unitNo || prop.unitNumber}` : ''}
                                                        </Text>
                                                        <Text style={{ fontSize: 12, color: theme.textMuted }}>
                                                            {prop.sector || ''} {prop.city || ''} • Owner: {owner.name || 'Owner'} ({ownerPhone})
                                                        </Text>
                                                    </View>
                                                    <View style={styles.statusTag}>
                                                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#2563EB' }}>{v.status}</Text>
                                                    </View>
                                                </View>

                                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                                                    <TouchableOpacity
                                                        style={[styles.stopActionBtn, { backgroundColor: '#F59E0B18' }]}
                                                        onPress={() => handleStartStop(v)}
                                                    >
                                                        <Text style={{ color: '#B45309', fontWeight: '800', fontSize: 12 }}>Check-In Stop</Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        style={[styles.stopActionBtn, { backgroundColor: '#10B98118' }]}
                                                        onPress={() => {
                                                            setFeedbackModal({ visible: true, visit: v });
                                                        }}
                                                    >
                                                        <Text style={{ color: '#047857', fontWeight: '800', fontSize: 12 }}>Visited & Feedback</Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        style={[styles.stopActionBtn, { backgroundColor: '#2563EB18' }]}
                                                        onPress={() => handleSelectForApplication(v)}
                                                    >
                                                        <Text style={{ color: '#1D4ED8', fontWeight: '800', fontSize: 12 }}>Select Unit</Text>
                                                    </TouchableOpacity>
                                                    {owner._id && canReveal ? (
                                                        <TouchableOpacity
                                                            style={[styles.stopActionBtn, { backgroundColor: '#7C3AED18' }]}
                                                            onPress={() => handleRevealPhone(owner._id, 'contact', owner.name || 'Owner')}
                                                        >
                                                            <Text style={{ color: '#7C3AED', fontWeight: '800', fontSize: 12 }}>Reveal Owner</Text>
                                                        </TouchableOpacity>
                                                    ) : null}
                                                </View>
                                            </View>
                                        );
                                    })}
                                </>
                            ) : null}
                        </>
                    )}
                </ScrollView>

                <Modal visible={feedbackModal.visible} transparent animationType="slide">
                    <View style={styles.modalOverlay}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 17, fontWeight: '900', color: theme.text, marginBottom: 10 }}>
                                Record Stop Feedback
                            </Text>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted, marginBottom: 6 }}>RATING (1-5)</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                                {[1, 2, 3, 4, 5].map((n) => (
                                    <TouchableOpacity
                                        key={n}
                                        style={[styles.rateChip, { backgroundColor: rating === n ? '#2563EB' : theme.background }]}
                                        onPress={() => setRating(n)}
                                    >
                                        <Text style={{ fontWeight: '800', color: rating === n ? '#fff' : theme.text }}>{n}★</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted, marginBottom: 6 }}>INTEREST LEVEL</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                                {(['Hot', 'Warm', 'Cold', 'Not Interested'] as const).map((lvl) => (
                                    <TouchableOpacity
                                        key={lvl}
                                        style={[styles.pillChoice, { borderColor: interestLevel === lvl ? '#2563EB' : theme.borderStrong, backgroundColor: interestLevel === lvl ? '#2563EB18' : 'transparent' }]}
                                        onPress={() => setInterestLevel(lvl)}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>{lvl}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted, marginBottom: 6 }}>NEXT ACTION</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                                {['Shortlist for Offer', 'Second Visit', 'Follow Up Call', 'Negotiate Rent', 'Proceed to Application', 'Drop Property'].map((act) => (
                                    <TouchableOpacity
                                        key={act}
                                        style={[styles.pillChoice, { borderColor: nextAction === act ? '#2563EB' : theme.borderStrong, backgroundColor: nextAction === act ? '#2563EB18' : 'transparent' }]}
                                        onPress={() => setNextAction(act)}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>{act}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <TextInput
                                value={remarks}
                                onChangeText={setRemarks}
                                placeholder="Tenant notes & observations..."
                                placeholderTextColor={theme.textLight}
                                multiline
                                style={[styles.remarksInput, { color: theme.text, borderColor: theme.borderStrong }]}
                            />
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: theme.border }]}
                                    onPress={() => setFeedbackModal({ visible: false, visit: null })}
                                >
                                    <Text style={{ fontWeight: '700', color: theme.text }}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: '#10B981', flex: 1 }]}
                                    onPress={handleSaveVisitFeedback}
                                >
                                    <Text style={{ fontWeight: '800', color: '#fff' }}>Save Visit Feedback</Text>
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
    scroll: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },
    emptyCard: { borderRadius: 18, borderWidth: 1, padding: 28, alignItems: 'center', marginTop: 20 },
    batchChip: { padding: 12, borderRadius: 14, borderWidth: 1, marginRight: 10, minWidth: 140 },
    summaryCard: { borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 14 },
    leadTitle: { fontSize: 16, fontWeight: '800' },
    tourBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    stopCard: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 10 },
    stopHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    seqCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center' },
    statusTag: { backgroundColor: '#2563EB15', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    stopActionBtn: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
    rateChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    pillChoice: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
    remarksInput: { borderWidth: 1, borderRadius: 12, padding: 10, minHeight: 70, textAlignVertical: 'top' },
    modalBtn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center' },
});
