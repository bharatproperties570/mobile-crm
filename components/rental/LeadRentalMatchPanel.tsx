import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
    compareRentalProperties,
    createRentalVisitBatch,
    getAvailableRentalRms,
    matchPropertiesForTenantLead,
    removeShortlistedRentalProperty,
    revealMaskedContact,
    shortlistRentalProperty,
} from '@/services/rentalField.service';

interface LeadRentalMatchPanelProps {
    leadId: string;
    lead: any;
    isDark: boolean;
    cardBg: string;
    borderColor: string;
    textColor: string;
    mutedColor: string;
}

export function LeadRentalMatchPanel({
    leadId,
    lead,
    isDark,
    cardBg,
    borderColor,
    textColor,
    mutedColor,
}: LeadRentalMatchPanelProps) {
    const router = useRouter();
    const { theme } = useTheme();
    const { hasRentalCapability } = usePermissions();
    const canReveal = hasRentalCapability('contactReveal');

    const [loading, setLoading] = useState(true);
    const [matches, setMatches] = useState<any[]>([]);
    const [shortlistedIds, setShortlistedIds] = useState<string[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [revealedPhones, setRevealedPhones] = useState<Record<string, string>>({});
    const [rms, setRms] = useState<any[]>([]);
    const [compareVisible, setCompareVisible] = useState(false);
    const [compareItems, setCompareItems] = useState<any[]>([]);
    const [batchModalVisible, setBatchModalVisible] = useState(false);
    const [selectedRmId, setSelectedRmId] = useState('');
    const [submittingBatch, setSubmittingBatch] = useState(false);

    const loadMatches = useCallback(async () => {
        if (!leadId) return;
        try {
            setLoading(true);
            const [res, rmList] = await Promise.all([
                matchPropertiesForTenantLead(leadId),
                getAvailableRentalRms().catch(() => []),
            ]);
            setMatches(Array.isArray(res?.matches) ? res.matches : Array.isArray(res) ? res : []);
            setShortlistedIds((res?.shortlistedPropertyIds || []).map((x: any) => String(x)));
            const availableRms = Array.isArray(rmList) ? rmList : [];
            setRms(availableRms);
            if (!selectedRmId && availableRms[0]?._id) setSelectedRmId(String(availableRms[0]._id));
        } catch {
            setMatches([]);
        } finally {
            setLoading(false);
        }
    }, [leadId]);

    useEffect(() => {
        loadMatches();
    }, [loadMatches]);

    const toggleShortlist = async (propertyId: string) => {
        const isShortlisted = shortlistedIds.includes(propertyId);
        try {
            if (isShortlisted) {
                await removeShortlistedRentalProperty(leadId, propertyId);
                setShortlistedIds((prev) => prev.filter((id) => id !== propertyId));
            } else {
                await shortlistRentalProperty(leadId, propertyId, 'Shortlisted via Mobile Lead Detail');
                setShortlistedIds((prev) => [...new Set([...prev, propertyId])]);
            }
        } catch (err: any) {
            Alert.alert('Shortlist Error', err?.response?.data?.message || 'Unable to update shortlist');
        }
    };

    const toggleSelect = (propertyId: string) => {
        setSelectedIds((prev) =>
            prev.includes(propertyId) ? prev.filter((id) => id !== propertyId) : [...prev, propertyId].slice(-8)
        );
    };

    const handleCompare = async () => {
        if (selectedIds.length < 2) {
            Alert.alert('Select Units', 'Pick at least 2 matched properties to compare side-by-side.');
            return;
        }
        try {
            const data = await compareRentalProperties(selectedIds);
            setCompareItems(Array.isArray(data) ? data : []);
            setCompareVisible(true);
        } catch {
            Alert.alert('Compare Error', 'Unable to compare selected units');
        }
    };

    const handleRevealOwner = async (ownerId: string, propertyId: string) => {
        if (!ownerId || !canReveal) return;
        try {
            const data = await revealMaskedContact(ownerId, {
                entityType: 'lead',
                entityId: leadId,
                purpose: 'Lead Rental Match Coordination',
            });
            const phone = data?.mobile || data?.phones?.[0]?.number || '';
            if (phone) {
                setRevealedPhones((prev) => ({ ...prev, [propertyId]: phone }));
                Alert.alert('Audited Contact Revealed', `Owner Phone: ${phone}`, [
                    { text: 'Call', onPress: () => Linking.openURL(`tel:${phone}`).catch(() => {}) },
                    { text: 'Close', style: 'cancel' },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Access Denied', err?.response?.data?.message || 'Contact reveal requires authorized permission.');
        }
    };

    const handleCreateVisitBatch = async () => {
        if (!selectedRmId) {
            Alert.alert('RM Required', 'Select an available Field RM for the visit batch.');
            return;
        }
        const propPool = selectedIds.length >= 3 ? selectedIds : shortlistedIds.length >= 3 ? shortlistedIds : [];
        if (propPool.length < 3 || propPool.length > 8) {
            Alert.alert('3–8 Properties Needed', 'Select 3 to 8 matched rental units to dispatch an RM visit tour.');
            return;
        }
        try {
            setSubmittingBatch(true);
            await createRentalVisitBatch({
                tenantLeadId: leadId,
                rmId: selectedRmId,
                propertyIds: propPool,
                scheduledDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
                timeSlot: '11:00 AM',
            });
            setBatchModalVisible(false);
            Alert.alert('Visit Batch Created', `Dispatched ${propPool.length}-stop RM rental tour cleanly.`);
        } catch (err: any) {
            Alert.alert('Batch Error', err?.response?.data?.message || 'Unable to create RM visit batch');
        } finally {
            setSubmittingBatch(false);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: cardBg, borderColor }]}>
            <View style={styles.headerRow}>
                <View style={{ flex: 1 }}>
                    <Text style={[styles.title, { color: '#0F766E' }]}>
                        Rental Fit Match ({matches.length})
                    </Text>
                    <Text style={[styles.subtitle, { color: mutedColor }]}>
                        Shortlist, compare, audited owner reveal &amp; 3–8 stop RM visit dispatch
                    </Text>
                </View>
                <TouchableOpacity onPress={loadMatches} style={styles.refreshBtn}>
                    <Ionicons name="refresh" size={16} color="#0F766E" />
                </TouchableOpacity>
            </View>

            <View style={styles.toolbar}>
                <TouchableOpacity
                    onPress={handleCompare}
                    style={[styles.toolBtn, { borderColor: '#2563EB', backgroundColor: isDark ? 'rgba(37,99,235,0.16)' : '#EFF6FF' }]}
                >
                    <Text style={[styles.toolText, { color: '#2563EB' }]}>Compare ({selectedIds.length})</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={() => setBatchModalVisible(true)}
                    style={[styles.toolBtn, { borderColor: '#0F766E', backgroundColor: '#0F766E' }]}
                >
                    <Text style={[styles.toolText, { color: '#FFFFFF' }]}>+ 3-8 Stop RM Batch</Text>
                </TouchableOpacity>
            </View>

            {loading ? (
                <ActivityIndicator color="#0F766E" style={{ marginVertical: 18 }} />
            ) : matches.length === 0 ? (
                <Text style={{ color: mutedColor, fontSize: 13, textAlign: 'center', paddingVertical: 14 }}>
                    No matching live rental mandates found for {lead?.firstName || 'this tenant'}.
                </Text>
            ) : (
                matches.map((item: any, idx: number) => {
                    const propId = String(item.propertyId || item._id || '');
                    const isShortlisted = shortlistedIds.includes(propId);
                    const isSelected = selectedIds.includes(propId);
                    const ownerId = String(item.ownerContactId?._id || item.ownerContactId || '');
                    const revealedPhone = revealedPhones[propId];
                    return (
                        <View
                            key={propId || idx}
                            style={[
                                styles.matchCard,
                                {
                                    borderColor: isSelected ? '#0F766E' : borderColor,
                                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                },
                            ]}
                        >
                            <View style={styles.cardTop}>
                                <TouchableOpacity onPress={() => toggleSelect(propId)} style={{ flex: 1 }}>
                                    <Text style={[styles.propTitle, { color: textColor }]}>
                                        {isSelected ? '☑ ' : '☐ '}
                                        {item.projectName || 'Property'} {item.unitNo ? `#${item.unitNo}` : ''}
                                    </Text>
                                    <Text style={[styles.propMeta, { color: mutedColor }]}>
                                        ₹{Number(item.expectedRent || 0).toLocaleString('en-IN')}/mo · {item.fitScore ?? item.score ?? 85}% Fit · {item.furnishing || 'Std'}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={() => toggleShortlist(propId)}
                                    style={[
                                        styles.shortlistPill,
                                        { backgroundColor: isShortlisted ? '#FEF3C7' : '#E2E8F0' },
                                    ]}
                                >
                                    <Ionicons
                                        name={isShortlisted ? 'star' : 'star-outline'}
                                        size={14}
                                        color={isShortlisted ? '#D97706' : '#475569'}
                                    />
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: isShortlisted ? '#B45309' : '#475569' }}>
                                        {isShortlisted ? 'Shortlisted' : 'Shortlist'}
                                    </Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.cardActions}>
                                {ownerId && canReveal && (
                                    <TouchableOpacity
                                        onPress={() => handleRevealOwner(ownerId, propId)}
                                        style={[styles.miniBtn, { borderColor: '#7C3AED' }]}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#7C3AED' }}>
                                            {revealedPhone || 'Reveal Owner Phone'}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    onPress={() =>
                                        router.push({
                                            pathname: '/add-booking',
                                            params: { leadId, propertyId: propId, type: 'Rent' },
                                        } as any)
                                    }
                                    style={[styles.miniBtn, { borderColor: '#0F766E', backgroundColor: '#F0FDFA' }]}
                                >
                                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F766E' }}>Reserve Tenancy</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    );
                })
            )}

            {/* Side-by-Side Compare Modal */}
            <Modal visible={compareVisible} transparent animationType="slide" onRequestClose={() => setCompareVisible(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>Compare Rental Units</Text>
                            <TouchableOpacity onPress={() => setCompareVisible(false)}>
                                <Ionicons name="close" size={22} color={theme.text} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            {compareItems.map((c: any, idx: number) => (
                                <View key={c.propertyId || idx} style={[styles.compareCol, { borderColor }]}>
                                    <Text style={[styles.propTitle, { color: theme.text }]}>{c.projectName || 'Unit'} {c.unitNo || ''}</Text>
                                    <Text style={{ fontSize: 12, color: '#0F766E', fontWeight: '800', marginTop: 4 }}>
                                        ₹{Number(c.expectedRent || 0).toLocaleString('en-IN')}/mo
                                    </Text>
                                    <Text style={{ fontSize: 11, color: mutedColor, marginTop: 4 }}>Deposit: ₹{Number(c.expectedSecurityDeposit || 0).toLocaleString('en-IN')}</Text>
                                    <Text style={{ fontSize: 11, color: mutedColor }}>Furnish: {c.furnishType || c.furnishing || '—'}</Text>
                                    <Text style={{ fontSize: 11, color: mutedColor }}>Size: {c.sizeLabel || c.areaSqFt || '—'}</Text>
                                </View>
                            ))}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* Create RM Visit Batch Modal */}
            <Modal visible={batchModalVisible} transparent animationType="fade" onRequestClose={() => setBatchModalVisible(false)}>
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                        <Text style={[styles.modalTitle, { color: theme.text, marginBottom: 8 }]}>Dispatch RM Visit Batch (3–8 Stops)</Text>
                        <Text style={{ fontSize: 12, color: mutedColor, marginBottom: 12 }}>
                            Selected units: {selectedIds.length || shortlistedIds.length} (select 3 to 8 properties above)
                        </Text>
                        <ScrollView style={{ maxHeight: 180 }}>
                            {rms.map((rm: any) => {
                                const rmId = String(rm._id);
                                const active = selectedRmId === rmId;
                                return (
                                    <TouchableOpacity
                                        key={rmId}
                                        onPress={() => setSelectedRmId(rmId)}
                                        style={[
                                            styles.rmRow,
                                            { borderColor: active ? '#0F766E' : borderColor, backgroundColor: active ? '#F0FDFA' : 'transparent' },
                                        ]}
                                    >
                                        <Text style={{ fontWeight: '700', color: active ? '#0F766E' : textColor }}>{rm.fullName || rm.name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <View style={[styles.toolbar, { marginTop: 14 }]}>
                            <TouchableOpacity onPress={() => setBatchModalVisible(false)} style={[styles.toolBtn, { borderColor }]}>
                                <Text style={{ color: mutedColor, fontWeight: '700' }}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                disabled={submittingBatch}
                                onPress={handleCreateVisitBatch}
                                style={[styles.toolBtn, { borderColor: '#0F766E', backgroundColor: '#0F766E' }]}
                            >
                                <Text style={{ color: '#fff', fontWeight: '800' }}>{submittingBatch ? 'Dispatching...' : 'Confirm Batch'}</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { borderWidth: 1, borderRadius: 16, padding: 14, marginHorizontal: 16, marginTop: 12, marginBottom: 8 },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    title: { fontSize: 15, fontWeight: '800' },
    subtitle: { fontSize: 11, marginTop: 2 },
    refreshBtn: { padding: 8, borderRadius: 10, backgroundColor: '#F0FDFA' },
    toolbar: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    toolBtn: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
    toolText: { fontSize: 12, fontWeight: '800' },
    matchCard: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8 },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    propTitle: { fontSize: 13, fontWeight: '800' },
    propMeta: { fontSize: 11, marginTop: 2 },
    shortlistPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    cardActions: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
    miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: 18 },
    modalCard: { borderRadius: 18, padding: 18 },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    modalTitle: { fontSize: 16, fontWeight: '800' },
    compareCol: { width: 170, borderWidth: 1, borderRadius: 12, padding: 12, marginRight: 10 },
    rmRow: { padding: 10, borderWidth: 1, borderRadius: 10, marginBottom: 6 },
});
