import React, { useState, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
    SafeAreaView, ActivityIndicator, Alert, Image, Platform
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    acknowledgeMoveInHandover,
    getHandovers,
    getTenancies,
    recordMoveOutInspection,
    saveMoveInHandover,
    uploadRentalEntityDocument,
} from '@/services/rentalField.service';

const CONDITIONS = ['Excellent', 'Good', 'Fair', 'Needs Repair', 'Damaged', 'Missing'] as const;
const DEFAULT_ROOMS = ['Living Room', 'Master Bedroom', 'Kitchen', 'Bathroom 1'];

export default function RentalHandoverScreen() {
    const { theme } = useTheme();
    const { id: paramHandoverId } = useLocalSearchParams<{ id?: string }>();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [phase, setPhase] = useState<'moveIn' | 'moveOut'>('moveIn');
    const [tenancies, setTenancies] = useState<any[]>([]);
    const [handovers, setHandovers] = useState<any[]>([]);
    const [selectedTenancyId, setSelectedTenancyId] = useState('');
    const [selectedHandoverId, setSelectedHandoverId] = useState('');

    const [rooms, setRooms] = useState(
        DEFAULT_ROOMS.map((roomName) => ({
            roomName,
            wallsCondition: 'Good',
            flooringCondition: 'Good',
            electricalCondition: 'Good',
            plumbingCondition: 'Good',
            fixturesCondition: 'Good',
            cleanlinessCondition: 'Good',
        }))
    );
    const [elecReading, setElecReading] = useState('');
    const [waterReading, setWaterReading] = useState('');
    const [mainKeys, setMainKeys] = useState('');
    const [roomKeys, setRoomKeys] = useState('');
    const [accessCards, setAccessCards] = useState('');
    const [furnitureNotes, setFurnitureNotes] = useState('');
    const [photos, setPhotos] = useState<Array<{ roomOrCategory: string; url: string; caption?: string }>>([]);

    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            const [tList, hList] = await Promise.all([
                getTenancies({ limit: 30 }).catch(() => []),
                getHandovers().catch(() => []),
            ]);
            setTenancies(Array.isArray(tList) ? tList : []);
            const handList = Array.isArray(hList) ? hList : [];
            setHandovers(handList);

            if (paramHandoverId) {
                const matched = handList.find((h: any) => h._id === paramHandoverId);
                if (matched) {
                    setSelectedHandoverId(matched._id);
                    setSelectedTenancyId(String(matched.tenancyId?._id || matched.tenancyId || ''));
                    if (matched.moveIn?.approval?.approved) setPhase('moveOut');
                    return;
                }
            }
            if (!selectedTenancyId && Array.isArray(tList) && tList.length > 0) {
                setSelectedTenancyId(String(tList[0]._id));
            }
            if (!selectedHandoverId && handList.length > 0) {
                setSelectedHandoverId(String(handList[0]._id));
            }
        } finally {
            setLoading(false);
        }
    }, [paramHandoverId]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const activeHandover = handovers.find((h) => h._id === selectedHandoverId) ||
        handovers.find((h) => String(h.tenancyId?._id || h.tenancyId) === selectedTenancyId);

    // Hydrate checklist, utility meters, keys & furniture from saved handover baseline (never hardcode synthetic readings/conditions)
    useEffect(() => {
        if (!activeHandover) {
            setElecReading('');
            setWaterReading('');
            setMainKeys('');
            setRoomKeys('');
            setAccessCards('');
            setFurnitureNotes('');
            return;
        }
        const sourcePhase = phase === 'moveOut' && activeHandover.moveOut?.recordedAt
            ? activeHandover.moveOut
            : activeHandover.moveIn;
        if (Array.isArray(sourcePhase?.roomChecklist) && sourcePhase.roomChecklist.length > 0) {
            setRooms(sourcePhase.roomChecklist.map((r: any) => ({
                roomName: r.roomName,
                wallsCondition: r.wallsCondition || 'Good',
                flooringCondition: r.flooringCondition || 'Good',
                electricalCondition: r.electricalCondition || 'Good',
                plumbingCondition: r.plumbingCondition || 'Good',
                fixturesCondition: r.fixturesCondition || 'Good',
                cleanlinessCondition: r.cleanlinessCondition || 'Good',
            })));
        } else {
            setRooms(DEFAULT_ROOMS.map((roomName) => ({
                roomName,
                wallsCondition: 'Good',
                flooringCondition: 'Good',
                electricalCondition: 'Good',
                plumbingCondition: 'Good',
                fixturesCondition: 'Good',
                cleanlinessCondition: 'Good',
            })));
        }
        const meters = sourcePhase?.meterReadings || activeHandover.moveIn?.meterReadings;
        setElecReading(meters?.electricityReadingKwh !== undefined && meters?.electricityReadingKwh !== null ? String(meters.electricityReadingKwh) : '');
        setWaterReading(meters?.waterReadingKl !== undefined && meters?.waterReadingKl !== null ? String(meters.waterReadingKl) : '');

        const keys = phase === 'moveOut'
            ? (activeHandover.moveOut?.keysReturned || activeHandover.moveIn?.keysAndAccess)
            : activeHandover.moveIn?.keysAndAccess;
        setMainKeys(keys?.mainDoorKeysCount !== undefined && keys?.mainDoorKeysCount !== null ? String(keys.mainDoorKeysCount) : '');
        setRoomKeys(keys?.roomKeysCount !== undefined && keys?.roomKeysCount !== null ? String(keys.roomKeysCount) : '');
        setAccessCards(keys?.accessCardsCount !== undefined && keys?.accessCardsCount !== null ? String(keys.accessCardsCount) : '');

        const furnList = Array.isArray(sourcePhase?.furnitureApplianceInventory)
            ? sourcePhase.furnitureApplianceInventory
            : (Array.isArray(activeHandover.moveIn?.furnitureApplianceInventory) ? activeHandover.moveIn.furnitureApplianceInventory : []);
        setFurnitureNotes(furnList.map((f: any) => f.itemName).filter(Boolean).join(', '));
    }, [activeHandover?._id, phase]);

    const cycleRoomCondition = (idx: number) => {
        setRooms((prev) =>
            prev.map((r, i) => {
                if (i !== idx) return r;
                const next = CONDITIONS[(CONDITIONS.indexOf(r.wallsCondition as any) + 1) % CONDITIONS.length];
                return {
                    ...r,
                    wallsCondition: next,
                    flooringCondition: next,
                    electricalCondition: next,
                    plumbingCondition: next,
                    fixturesCondition: next,
                    cleanlinessCondition: next,
                };
            })
        );
    };

    const pickEvidencePhoto = async (useCamera: boolean) => {
        try {
            if (useCamera) {
                const perm = await ImagePicker.requestCameraPermissionsAsync();
                if (!perm.granted) {
                    Alert.alert('Permission Needed', 'Camera permission is required to capture handover evidence.');
                    return;
                }
            } else {
                const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
                if (!perm.granted) {
                    Alert.alert('Permission Needed', 'Gallery permission is required to select photos.');
                    return;
                }
            }

            const result = useCamera
                ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.75 })
                : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });

            if (result.canceled || !result.assets?.[0]) return;
            const asset = result.assets[0];
            let finalUrl = '';
            try {
                if (activeHandover?._id) {
                    const uploaded = await uploadRentalEntityDocument(
                        'RentalHandover',
                        asset,
                        activeHandover._id,
                        {
                            entityName: activeHandover?.handoverNumber || 'MoveInOut',
                            docCategory: 'HandoverEvidence',
                        }
                    );
                    finalUrl = uploaded.reference;
                    setPhotos((prev) => [
                        ...prev,
                        { roomOrCategory: phase === 'moveIn' ? 'Move-In Baseline' : 'Move-Out Condition', url: finalUrl, previewUri: asset.uri },
                    ]);
                    if (uploaded.isScanPending) {
                        Alert.alert(
                            'Security Scan Pending',
                            'Handover photo uploaded and queued for malware scanning.'
                        );
                    }
                } else {
                    Alert.alert('Save Handover First', 'Please save the initial Move-In baseline before uploading photos so we can attach them to the handover record.');
                    return;
                }
            } catch (uploadErr: any) {
                Alert.alert('Upload Failed', uploadErr?.message || 'Photo could not be uploaded right now. Please retry when online.');
                return;
            }
        } catch (err: any) {
            Alert.alert('Photo Error', err?.message || 'Unable to capture photo');
        }
    };

    const baselineFurnitureByName = new Map<string, string>(
        (Array.isArray(activeHandover?.moveIn?.furnitureApplianceInventory)
            ? activeHandover.moveIn.furnitureApplianceInventory
            : []
        ).map((f: any) => [String(f.itemName || '').trim().toLowerCase(), f.condition || 'Good'])
    );

    const parsedFurniture = furnitureNotes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((itemName) => ({
            itemName,
            category: 'Appliance',
            quantity: 1,
            condition: baselineFurnitureByName.get(itemName.toLowerCase()) || 'Good',
        }));

    const handleSubmit = async () => {
        if (phase === 'moveIn') {
            const tid = selectedTenancyId || String(activeHandover?.tenancyId?._id || activeHandover?.tenancyId || '');
            if (!tid) {
                Alert.alert('Select Tenancy', 'Please select an active Tenancy before saving Move-In handover.');
                return;
            }
            setSubmitting(true);
            try {
                const res = await saveMoveInHandover(
                    {
                        tenancyId: tid,
                        roomChecklist: rooms,
                        furnitureApplianceInventory: parsedFurniture,
                        meterReadings: {
                            electricityReadingKwh: Number(elecReading) || 0,
                            waterReadingKl: Number(waterReading) || 0,
                        },
                        keysAndAccess: {
                            mainDoorKeysCount: Number(mainKeys) || 0,
                            roomKeysCount: Number(roomKeys) || 0,
                            accessCardsCount: Number(accessCards) || 0,
                        },
                        evidencePhotos: photos.map(({ previewUri, ...rest }: any) => rest),
                    },
                    `Move-In Handover (${tid.slice(-6)})`
                );

                if (res.queuedOffline) {
                    Alert.alert('Saved Offline', 'Move-In handover queued securely with idempotency key for auto-sync.');
                } else {
                    Alert.alert('Saved', 'Move-In handover baseline recorded successfully.');
                    loadData();
                }
            } catch (err: any) {
                const msg = err?.response?.data?.message || err?.message || 'Failed to save Move-In handover';
                Alert.alert(err?.response?.status === 409 ? 'Locked Baseline Conflict' : 'Error', msg);
            } finally {
                setSubmitting(false);
            }
        } else {
            if (!activeHandover?._id) {
                Alert.alert('No Handover', 'Select a Tenancy with an existing Move-In handover before Move-Out.');
                return;
            }
            setSubmitting(true);
            try {
                const res = await recordMoveOutInspection(
                    activeHandover._id,
                    {
                        actualMoveOutDate: new Date().toISOString(),
                        roomChecklist: rooms,
                        furnitureApplianceInventory: parsedFurniture,
                        meterReadings: {
                            electricityReadingKwh: Number(elecReading) || 0,
                            waterReadingKl: Number(waterReading) || 0,
                        },
                        keysReturned: {
                            mainDoorKeysCount: Number(mainKeys) || 0,
                            roomKeysCount: Number(roomKeys) || 0,
                            accessCardsCount: Number(accessCards) || 0,
                        },
                        evidencePhotos: photos.map(({ previewUri, ...rest }: any) => rest),
                    },
                    `Move-Out (${activeHandover.handoverNumber || activeHandover._id.slice(-6)})`
                );

                if (res.queuedOffline) {
                    Alert.alert('Saved Offline', 'Move-Out inspection queued in Offline Outbox.');
                } else {
                    Alert.alert('Move-Out Recorded', 'Move-Out inspection & diff comparison saved.');
                    loadData();
                }
            } catch (err: any) {
                Alert.alert('Error', err?.response?.data?.message || err?.message || 'Move-Out save failed');
            } finally {
                setSubmitting(false);
            }
        }
    };

    const handleAcknowledge = async (party: 'Tenant' | 'Owner') => {
        if (!activeHandover?._id) {
            Alert.alert('Save First', 'Save the Move-In handover before recording acknowledgements.');
            return;
        }
        try {
            await acknowledgeMoveInHandover(activeHandover._id, {
                party,
                remarks: `${party} verified meters, keys and room condition on mobile`,
            });
            Alert.alert('Acknowledged', `${party} acknowledgement recorded.`);
            loadData();
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Failed to record acknowledgement');
        }
    };

    return (
        <RentalAccessGuard capability="handovers" featureTitle="Move-In / Out Handovers">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Move-In / Move-Out"
                    subtitle={activeHandover?.handoverNumber || 'Baseline & Exit Diff'}
                    rightBadge={phase === 'moveIn' ? 'MOVE-IN' : 'MOVE-OUT'}
                    onRefresh={loadData}
                />

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    <View style={[styles.phaseToggle, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        {(['moveIn', 'moveOut'] as const).map((p) => (
                            <TouchableOpacity
                                key={p}
                                style={[
                                    styles.phaseBtn,
                                    phase === p && { backgroundColor: p === 'moveIn' ? '#D97706' : '#2563EB' },
                                ]}
                                onPress={() => setPhase(p)}
                            >
                                <Text style={{ fontWeight: '800', color: phase === p ? '#fff' : theme.textMuted }}>
                                    {p === 'moveIn' ? 'Move-In Baseline' : 'Move-Out Inspection'}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {loading ? (
                        <ActivityIndicator size="large" color="#D97706" style={{ marginTop: 30 }} />
                    ) : (
                        <>
                            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>SELECT TENANCY</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                {tenancies.map((t) => {
                                    const active = selectedTenancyId === t._id;
                                    return (
                                        <TouchableOpacity
                                            key={t._id}
                                            style={[
                                                styles.tenancyChip,
                                                {
                                                    backgroundColor: active ? '#D9770618' : theme.card,
                                                    borderColor: active ? '#D97706' : theme.border,
                                                },
                                            ]}
                                            onPress={() => {
                                                setSelectedTenancyId(t._id);
                                                const h = handovers.find((x) => String(x.tenancyId?._id || x.tenancyId) === t._id);
                                                setSelectedHandoverId(h?._id || '');
                                            }}
                                        >
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#D97706' : theme.text }}>
                                                {t.tenancyNumber || 'Tenancy'}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: theme.textMuted }}>
                                                {t.propertyId?.projectName || ''} {t.propertyId?.unitNo || ''}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {/* Room-by-Room Condition */}
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Room Checklist (Tap to Cycle Rating)</Text>
                                {rooms.map((room, idx) => (
                                    <TouchableOpacity
                                        key={room.roomName}
                                        style={[styles.roomRow, { borderTopColor: theme.border }]}
                                        onPress={() => cycleRoomCondition(idx)}
                                    >
                                        <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{room.roomName}</Text>
                                        <View style={[styles.condPill, { backgroundColor: '#2563EB18' }]}>
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#2563EB' }}>{room.wallsCondition}</Text>
                                        </View>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            {/* Utility Meters & Keys */}
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Utility Meters & Keys</Text>
                                <View style={styles.inputRow}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.textMuted }]}>Electricity (kWh)</Text>
                                        <TextInput
                                            value={elecReading}
                                            onChangeText={setElecReading}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.textMuted }]}>Water (kL)</Text>
                                        <TextInput
                                            value={waterReading}
                                            onChangeText={setWaterReading}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                        />
                                    </View>
                                </View>
                                <View style={styles.inputRow}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.textMuted }]}>Main Keys</Text>
                                        <TextInput
                                            value={mainKeys}
                                            onChangeText={setMainKeys}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.textMuted }]}>Room Keys</Text>
                                        <TextInput
                                            value={roomKeys}
                                            onChangeText={setRoomKeys}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.textMuted }]}>Access Cards</Text>
                                        <TextInput
                                            value={accessCards}
                                            onChangeText={setAccessCards}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                        />
                                    </View>
                                </View>
                                <Text style={[styles.inputLabel, { color: theme.textMuted, marginTop: 10 }]}>Furniture & Appliances (comma-separated)</Text>
                                <TextInput
                                    value={furnitureNotes}
                                    onChangeText={setFurnitureNotes}
                                    style={[styles.input, { color: theme.text, borderColor: theme.borderStrong }]}
                                />
                            </View>

                            {/* Photo Evidence */}
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Timestamped Photo Evidence ({photos.length})</Text>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                                    {Platform.OS !== 'web' ? (
                                        <TouchableOpacity
                                            style={[styles.photoBtn, { backgroundColor: '#2563EB18', flex: 1 }]}
                                            onPress={() => pickEvidencePhoto(true)}
                                        >
                                            <Ionicons name="camera-outline" size={18} color="#2563EB" />
                                            <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Camera</Text>
                                        </TouchableOpacity>
                                    ) : null}
                                    <TouchableOpacity
                                        style={[styles.photoBtn, { backgroundColor: '#2563EB18', flex: 1 }]}
                                        onPress={() => pickEvidencePhoto(false)}
                                    >
                                        <Ionicons name="images-outline" size={18} color="#2563EB" />
                                        <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Gallery</Text>
                                    </TouchableOpacity>
                                </View>
                                {photos.length > 0 ? (
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                                        {photos.map((p: any, idx) => (
                                            <Image key={idx} source={{ uri: p.previewUri || p.url }} style={styles.thumb} />
                                        ))}
                                    </ScrollView>
                                ) : null}
                            </View>

                            <TouchableOpacity
                                style={[styles.submitBtn, { backgroundColor: phase === 'moveIn' ? '#D97706' : '#2563EB' }]}
                                onPress={handleSubmit}
                                disabled={submitting}
                            >
                                {submitting ? (
                                    <ActivityIndicator color="#fff" />
                                ) : (
                                    <Text style={{ color: '#fff', fontSize: 15, fontWeight: '900' }}>
                                        {phase === 'moveIn' ? 'Save Move-In Baseline' : 'Record Move-Out & Diff'}
                                    </Text>
                                )}
                            </TouchableOpacity>

                            {phase === 'moveIn' && activeHandover?._id ? (
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                    <TouchableOpacity
                                        style={[styles.ackBtn, { borderColor: '#2563EB' }]}
                                        onPress={() => handleAcknowledge('Tenant')}
                                    >
                                        <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Tenant Acknowledge</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.ackBtn, { borderColor: '#2563EB' }]}
                                        onPress={() => handleAcknowledge('Owner')}
                                    >
                                        <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Owner Acknowledge</Text>
                                    </TouchableOpacity>
                                </View>
                            ) : null}

                            {activeHandover?.moveOut?.comparisonSummary ? (
                                <View style={[styles.card, { backgroundColor: '#FFFBEB', borderColor: '#F59E0B', marginTop: 16 }]}>
                                    <Text style={{ fontWeight: '900', color: '#92400E', marginBottom: 6 }}>Move-Out Diff Summary</Text>
                                    <Text style={{ fontSize: 12, color: '#78350F' }}>
                                        Electricity Consumed: {activeHandover.moveOut.comparisonSummary.electricityUnitsConsumed || 0} kWh •
                                        Water Consumed: {activeHandover.moveOut.comparisonSummary.waterUnitsConsumed || 0} kL •
                                        Unreturned Keys: {activeHandover.moveOut.comparisonSummary.unreturnedKeysDelta || 0}
                                    </Text>
                                </View>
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
    phaseToggle: { flexDirection: 'row', padding: 4, borderRadius: 14, borderWidth: 1, marginBottom: 14, gap: 6 },
    phaseBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
    sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 8 },
    tenancyChip: { padding: 12, borderRadius: 14, borderWidth: 1, marginRight: 10, minWidth: 150 },
    card: { borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 14 },
    cardTitle: { fontSize: 14, fontWeight: '800', marginBottom: 8 },
    roomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1 },
    condPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
    inputRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
    inputLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
    photoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 12 },
    thumb: { width: 72, height: 72, borderRadius: 10, marginRight: 8 },
    submitBtn: { paddingVertical: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    ackBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, alignItems: 'center' },
});
