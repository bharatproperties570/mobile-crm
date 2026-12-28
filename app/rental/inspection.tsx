import React, { useState, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
    SafeAreaView, ActivityIndicator, Alert, Image, Platform, Switch, Modal
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    completeInspection,
    failInspection,
    getCurrentPositionBestEffort,
    getInspections,
    uploadRentalInspectionDocument,
} from '@/services/rentalField.service';
import { getDownloadUrl } from '@/services/documents.service';

const CHECKLIST_VALUES = ['OK', 'Needs Repair', 'Missing', 'Not Applicable'] as const;

export default function RentalInspectionScreen() {
    const { theme } = useTheme();
    const { id: paramId } = useLocalSearchParams<{ id?: string }>();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [inspections, setInspections] = useState<any[]>([]);
    const [selectedId, setSelectedId] = useState('');

    // 5-section checklist synced to RentalInspection schema enums
    const [sections, setSections] = useState({
        structural: { walls: 'OK', floors: 'OK', ceiling: 'OK', doors: 'OK', windows: 'OK' },
        electrical: { wiring: 'OK', switches: 'OK', fans: 'OK', lights: 'OK', ac: 'OK', geyser: 'OK' },
        plumbing: { taps: 'OK', flush: 'OK', drains: 'OK', geyser: 'OK' },
        fixtures: { kitchen: 'OK', bathroom: 'OK', wardrobes: 'OK' },
        safety: { mainDoorLock: 'OK', windowGrills: 'OK', fireExit: 'Not Applicable' },
    });
    const [overallRating, setOverallRating] = useState(4);
    const [readyToList, setReadyToList] = useState(true);
    const [repairsRequired, setRepairsRequired] = useState(false);
    const [repairDetails, setRepairDetails] = useState('');
    const [estimatedRepairCost, setEstimatedRepairCost] = useState('');
    const [recommendedRent, setRecommendedRent] = useState('');
    const [remarks, setRemarks] = useState('');
    const [gpsCoords, setGpsCoords] = useState<{ capturedLat: number; capturedLng: number; verifiedAt: string } | null>(null);
    const [photos, setPhotos] = useState<Array<{ category: string; url: string; caption?: string }>>([]);

    const [failModalVisible, setFailModalVisible] = useState(false);
    const [failureReason, setFailureReason] = useState('');

    const loadInspections = useCallback(async () => {
        try {
            setLoading(true);
            const list = await getInspections({ status: 'Scheduled,In Progress,Rescheduled' });
            const arr = Array.isArray(list) ? list : [];
            setInspections(arr);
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
        loadInspections();
    }, [loadInspections]);

    const activeInsp = inspections.find((x) => x._id === selectedId) || inspections[0] || null;

    // Reset & hydrate inspection checklist, assessment, GPS, and resolve document:<id> photos whenever active unit switches
    useEffect(() => {
        let cancelled = false;
        const defaultSections = {
            structural: { walls: 'OK', floors: 'OK', ceiling: 'OK', doors: 'OK', windows: 'OK' },
            electrical: { wiring: 'OK', switches: 'OK', fans: 'OK', lights: 'OK', ac: 'OK', geyser: 'OK' },
            plumbing: { taps: 'OK', flush: 'OK', drains: 'OK', geyser: 'OK' },
            fixtures: { kitchen: 'OK', bathroom: 'OK', wardrobes: 'OK' },
            safety: { mainDoorLock: 'OK', windowGrills: 'OK', fireExit: 'Not Applicable' },
        };
        if (!activeInsp) {
            setSections(defaultSections);
            setOverallRating(4);
            setReadyToList(true);
            setRepairsRequired(false);
            setRepairDetails('');
            setEstimatedRepairCost('');
            setRecommendedRent('');
            setRemarks('');
            setGpsCoords(null);
            setPhotos([]);
            return;
        }

        setSections({
            structural: { ...defaultSections.structural, ...(activeInsp.structural || {}) },
            electrical: { ...defaultSections.electrical, ...(activeInsp.electrical || {}) },
            plumbing: { ...defaultSections.plumbing, ...(activeInsp.plumbing || {}) },
            fixtures: { ...defaultSections.fixtures, ...(activeInsp.fixtures || {}) },
            safety: { ...defaultSections.safety, ...(activeInsp.safety || {}) },
        });
        setOverallRating(typeof activeInsp.overallRating === 'number' ? activeInsp.overallRating : 4);
        setReadyToList(activeInsp.readyToList !== undefined ? Boolean(activeInsp.readyToList) : true);
        setRepairsRequired(Boolean(activeInsp.repairsRequired));
        setRepairDetails(String(activeInsp.repairDetails || ''));
        setEstimatedRepairCost(activeInsp.estimatedRepairCost ? String(activeInsp.estimatedRepairCost) : '');
        setRecommendedRent(activeInsp.recommendedRent ? String(activeInsp.recommendedRent) : '');
        setRemarks(String(activeInsp.remarks || ''));
        setGpsCoords(
            activeInsp.gpsVerification?.capturedLat
                ? activeInsp.gpsVerification
                : null
        );

        const rawPhotos = Array.isArray(activeInsp.photos) ? activeInsp.photos : [];
        if (rawPhotos.length === 0) {
            setPhotos([]);
            return;
        }
        setPhotos(rawPhotos);

        Promise.all(
            rawPhotos.map(async (p: any) => {
                const rawUrl = String(p?.url || '').trim();
                if (rawUrl.startsWith('document:')) {
                    const docId = rawUrl.slice('document:'.length).trim();
                    if (docId) {
                        const dl = await getDownloadUrl(docId).catch(() => null);
                        const signed = dl?.data?.url;
                        if (signed) {
                            return { ...p, previewUri: signed };
                        }
                    }
                }
                return p;
            })
        ).then((resolved) => {
            if (!cancelled) setPhotos(resolved);
        }).catch(() => {});

        return () => {
            cancelled = true;
        };
    }, [activeInsp?._id]);

    const cycleItem = (group: keyof typeof sections, field: string) => {
        setSections((prev) => {
            const grp = { ...(prev[group] as Record<string, string>) };
            const idx = CHECKLIST_VALUES.indexOf((grp[field] as any) || 'OK');
            grp[field] = CHECKLIST_VALUES[(idx + 1) % CHECKLIST_VALUES.length];
            return { ...prev, [group]: grp };
        });
    };

    const handleCaptureGps = async () => {
        const pos = await getCurrentPositionBestEffort();
        if (!pos) {
            Alert.alert('GPS Unavailable', 'Enable location services to tag physical inspection coordinates.');
            return;
        }
        setGpsCoords({
            capturedLat: pos.latitude,
            capturedLng: pos.longitude,
            verifiedAt: pos.capturedAt,
        });
    };

    const handlePickPhoto = async (useCamera: boolean) => {
        try {
            if (useCamera) {
                const p = await ImagePicker.requestCameraPermissionsAsync();
                if (!p.granted) {
                    Alert.alert('Permission Required', 'Camera access is needed for inspection photos.');
                    return;
                }
            } else {
                const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
                if (!p.granted) {
                    Alert.alert('Permission Required', 'Photo gallery access is needed.');
                    return;
                }
            }
            const res = useCamera
                ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.75 })
                : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
            if (res.canceled || !res.assets?.[0]) return;
            const asset = res.assets[0];
            let uploadedUrl = '';
            try {
                if (activeInsp?._id) {
                    const uploaded = await uploadRentalInspectionDocument(asset, activeInsp._id, {
                        entityName: activeInsp?.propertyId?.projectName || 'Inspection',
                        docCategory: 'InspectionPhoto',
                    });
                    uploadedUrl = uploaded.reference;
                    setPhotos((prev) => [...prev, { category: 'Living Room', url: uploadedUrl, previewUri: asset.uri }]);
                    if (uploaded.isScanPending) {
                        Alert.alert(
                            'Security Scan Pending',
                            'Photo uploaded and queued for malware scanning. It will become viewable once verified.'
                        );
                    }
                } else {
                    Alert.alert('Upload Blocked', 'Inspection record ID is missing.');
                    return;
                }
            } catch (uploadErr: any) {
                Alert.alert('Upload Failed', uploadErr?.message || 'Photo could not be uploaded right now. Please retry when online.');
                return;
            }
        } catch (err: any) {
            Alert.alert('Photo Error', err?.message || 'Unable to add photo');
        }
    };

    const handleComplete = async () => {
        if (!activeInsp?._id) return;
        setSubmitting(true);
        try {
            const pos = gpsCoords || (await getCurrentPositionBestEffort().then((p) => (p ? { capturedLat: p.latitude, capturedLng: p.longitude, verifiedAt: p.capturedAt } : null)));
            const res = await completeInspection(
                activeInsp._id,
                {
                    ...sections,
                    overallRating,
                    readyToList,
                    repairsRequired,
                    repairDetails,
                    estimatedRepairCost: estimatedRepairCost ? Number(estimatedRepairCost) : undefined,
                    recommendedRent: recommendedRent ? Number(recommendedRent) : undefined,
                    remarks,
                    photos: photos.map(({ previewUri, ...rest }: any) => rest),
                    ...(pos ? { gpsVerification: pos } : {}),
                },
                `${activeInsp.propertyId?.projectName || 'Inspection'} ${activeInsp.propertyId?.unitNo || ''}`
            );

            if (res.queuedOffline) {
                Alert.alert('Saved to Offline Outbox', 'Inspection completed offline and queued with idempotency key for auto-sync.');
            } else {
                Alert.alert('Inspection Completed', 'Physical inspection saved. Legal verification remains separate on Web CRM.');
                loadInspections();
            }
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.message || 'Completion failed';
            Alert.alert(err?.response?.status === 409 ? 'Sync Conflict (409)' : 'Error', msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleFailSubmit = async () => {
        if (!activeInsp?._id || !failureReason.trim()) {
            Alert.alert('Reason Required', 'Please enter a reason why the inspection failed.');
            return;
        }
        setSubmitting(true);
        try {
            const res = await failInspection(
                activeInsp._id,
                { failureReason: failureReason.trim() },
                `Fail Inspection ${activeInsp.propertyId?.projectName || ''}`
            );
            setFailModalVisible(false);
            setFailureReason('');
            if (res.queuedOffline) {
                Alert.alert('Queued Offline', 'Inspection failure logged offline for sync.');
            } else {
                Alert.alert('Marked Failed', 'Property reverted safely until repaired/re-inspected.');
                loadInspections();
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || err?.message || 'Unable to fail inspection');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <RentalAccessGuard capability="inspections" featureTitle="Physical Inspections">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Physical Inspections"
                    subtitle={activeInsp ? `${activeInsp.propertyId?.projectName || ''} ${activeInsp.propertyId?.unitNo || ''}` : 'Field Queue'}
                    rightBadge={`${inspections.length} QUEUED`}
                    onRefresh={loadInspections}
                />

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#7C3AED" style={{ marginTop: 40 }} />
                    ) : inspections.length === 0 ? (
                        <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Ionicons name="checkmark-done-circle-outline" size={34} color="#7C3AED" />
                            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text, marginTop: 10 }}>No Pending Inspections</Text>
                            <Text style={{ fontSize: 12, color: theme.textMuted, textAlign: 'center', marginTop: 4 }}>
                                Scheduled or in-progress physical inspections assigned to you will show here.
                            </Text>
                        </View>
                    ) : (
                        <>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                {inspections.map((item) => {
                                    const active = activeInsp?._id === item._id;
                                    return (
                                        <TouchableOpacity
                                            key={item._id}
                                            style={[
                                                styles.unitChip,
                                                {
                                                    backgroundColor: active ? '#7C3AED18' : theme.card,
                                                    borderColor: active ? '#7C3AED' : theme.border,
                                                },
                                            ]}
                                            onPress={() => setSelectedId(item._id)}
                                        >
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: active ? '#7C3AED' : theme.text }}>
                                                {item.propertyId?.projectName || 'Property'}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: theme.textMuted }}>
                                                {item.propertyId?.unitNo || ''} • {item.status}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {/* 5 Checklist Groups */}
                            {(Object.keys(sections) as Array<keyof typeof sections>).map((groupKey) => {
                                const fields = sections[groupKey] as Record<string, string>;
                                return (
                                    <View key={groupKey} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                        <Text style={[styles.cardTitle, { color: theme.text }]}>
                                            {groupKey.toUpperCase()} CHECKLIST (Tap to cycle)
                                        </Text>
                                        <View style={styles.pillWrap}>
                                            {Object.entries(fields).map(([fieldName, val]) => {
                                                const ok = val === 'OK';
                                                const warn = val === 'Needs Repair' || val === 'Missing';
                                                return (
                                                    <TouchableOpacity
                                                        key={fieldName}
                                                        style={[
                                                            styles.checkChip,
                                                            {
                                                                backgroundColor: ok ? '#D1FAE5' : warn ? '#FEE2E2' : theme.background,
                                                                borderColor: ok ? '#10B981' : warn ? '#EF4444' : theme.borderStrong,
                                                            },
                                                        ]}
                                                        onPress={() => cycleItem(groupKey, fieldName)}
                                                    >
                                                        <Text style={{ fontSize: 12, fontWeight: '800', color: ok ? '#065F46' : warn ? '#991B1B' : theme.text }}>
                                                            {fieldName}: {val}
                                                        </Text>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                );
                            })}

                            {/* GPS & Photo Evidence */}
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>GPS Check-In & Photo Evidence ({photos.length})</Text>
                                <TouchableOpacity
                                    style={[styles.gpsBtn, { backgroundColor: gpsCoords ? '#D1FAE5' : '#2563EB18' }]}
                                    onPress={handleCaptureGps}
                                >
                                    <Ionicons name="location-outline" size={18} color={gpsCoords ? '#065F46' : '#2563EB'} />
                                    <Text style={{ fontWeight: '800', fontSize: 12, color: gpsCoords ? '#065F46' : '#2563EB' }}>
                                        {gpsCoords
                                            ? `GPS Tagged: ${gpsCoords.capturedLat.toFixed(5)}, ${gpsCoords.capturedLng.toFixed(5)}`
                                            : 'Capture Live Property GPS Coordinates'}
                                    </Text>
                                </TouchableOpacity>

                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                                    {Platform.OS !== 'web' ? (
                                        <TouchableOpacity
                                            style={[styles.photoBtn, { backgroundColor: '#7C3AED18', flex: 1 }]}
                                            onPress={() => handlePickPhoto(true)}
                                        >
                                            <Ionicons name="camera-outline" size={18} color="#7C3AED" />
                                            <Text style={{ color: '#7C3AED', fontWeight: '800', fontSize: 12 }}>Take Photo</Text>
                                        </TouchableOpacity>
                                    ) : null}
                                    <TouchableOpacity
                                        style={[styles.photoBtn, { backgroundColor: '#2563EB18', flex: 1 }]}
                                        onPress={() => handlePickPhoto(false)}
                                    >
                                        <Ionicons name="images-outline" size={18} color="#2563EB" />
                                        <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Upload Photo</Text>
                                    </TouchableOpacity>
                                </View>
                                {photos.length > 0 ? (
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                                        {photos.map((p: any, i) => (
                                            <Image key={i} source={{ uri: p.previewUri || p.url }} style={styles.thumb} />
                                        ))}
                                    </ScrollView>
                                ) : null}
                            </View>

                            {/* Overall Verdict */}
                            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                <Text style={[styles.cardTitle, { color: theme.text }]}>Final Assessment</Text>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 6 }}>RATING (1-5)</Text>
                                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <TouchableOpacity
                                            key={n}
                                            style={[styles.rateChip, { backgroundColor: overallRating === n ? '#7C3AED' : theme.background }]}
                                            onPress={() => setOverallRating(n)}
                                        >
                                            <Text style={{ fontWeight: '800', color: overallRating === n ? '#fff' : theme.text }}>{n}★</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                <View style={styles.switchRow}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Ready to List Physically</Text>
                                    <Switch value={readyToList} onValueChange={setReadyToList} trackColor={{ true: '#10B981', false: theme.borderStrong }} />
                                </View>
                                <View style={styles.switchRow}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>Repairs Required</Text>
                                    <Switch value={repairsRequired} onValueChange={setRepairsRequired} trackColor={{ true: '#EF4444', false: theme.borderStrong }} />
                                </View>

                                {repairsRequired ? (
                                    <>
                                        <TextInput
                                            value={repairDetails}
                                            onChangeText={setRepairDetails}
                                            placeholder="Describe repair items..."
                                            placeholderTextColor={theme.textLight}
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, marginTop: 8 }]}
                                        />
                                        <TextInput
                                            value={estimatedRepairCost}
                                            onChangeText={setEstimatedRepairCost}
                                            placeholder="Estimated Repair Cost (INR)"
                                            placeholderTextColor={theme.textLight}
                                            keyboardType="numeric"
                                            style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, marginTop: 8 }]}
                                        />
                                    </>
                                ) : null}

                                <TextInput
                                    value={recommendedRent}
                                    onChangeText={setRecommendedRent}
                                    placeholder="Recommended Monthly Rent (INR)"
                                    placeholderTextColor={theme.textLight}
                                    keyboardType="numeric"
                                    style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, marginTop: 8 }]}
                                />
                                <TextInput
                                    value={remarks}
                                    onChangeText={setRemarks}
                                    placeholder="Inspector remarks & condition notes..."
                                    placeholderTextColor={theme.textLight}
                                    multiline
                                    style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, marginTop: 8, minHeight: 70 }]}
                                />
                            </View>

                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <TouchableOpacity
                                    style={[styles.actionBtn, { backgroundColor: '#FEE2E2', flex: 1 }]}
                                    onPress={() => setFailModalVisible(true)}
                                    disabled={submitting}
                                >
                                    <Text style={{ color: '#991B1B', fontWeight: '800', fontSize: 13 }}>Fail / Issue</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.actionBtn, { backgroundColor: '#7C3AED', flex: 2 }]}
                                    onPress={handleComplete}
                                    disabled={submitting}
                                >
                                    {submitting ? (
                                        <ActivityIndicator color="#fff" />
                                    ) : (
                                        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>Complete Inspection</Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        </>
                    )}
                </ScrollView>

                <Modal visible={failModalVisible} transparent animationType="fade">
                    <View style={styles.modalOverlay}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <Text style={{ fontSize: 16, fontWeight: '900', color: theme.text, marginBottom: 8 }}>Fail Physical Inspection</Text>
                            <TextInput
                                value={failureReason}
                                onChangeText={setFailureReason}
                                placeholder="Major leakage / electrical hazard / owner denied entry..."
                                placeholderTextColor={theme.textLight}
                                multiline
                                style={[styles.input, { color: theme.text, borderColor: theme.borderStrong, minHeight: 80 }]}
                            />
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                <TouchableOpacity
                                    style={[styles.actionBtn, { backgroundColor: theme.border, flex: 1 }]}
                                    onPress={() => setFailModalVisible(false)}
                                >
                                    <Text style={{ color: theme.text, fontWeight: '700' }}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.actionBtn, { backgroundColor: '#DC2626', flex: 1 }]}
                                    onPress={handleFailSubmit}
                                >
                                    <Text style={{ color: '#fff', fontWeight: '800' }}>Mark Failed</Text>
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
    unitChip: { padding: 12, borderRadius: 14, borderWidth: 1, marginRight: 10, minWidth: 155 },
    card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
    cardTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4, marginBottom: 10 },
    pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    checkChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
    gpsBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 11, borderRadius: 12 },
    photoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 12 },
    thumb: { width: 72, height: 72, borderRadius: 10, marginRight: 8 },
    rateChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13 },
    actionBtn: { paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
    modalCard: { borderRadius: 18, padding: 18 },
});
