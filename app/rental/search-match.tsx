import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
    Modal,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import { RentalAccessGuard, RentalScreenHeader } from '@/components/RentalAccessGuard';
import {
    compareRentalProperties,
    createRentalVisitBatch,
    getAvailableRentalRms,
    getRentalTenantLeads,
    matchPropertiesForTenantLead,
    removeShortlistedRentalProperty,
    revealMaskedContact,
    searchRentalProperties,
    shortlistRentalProperty,
} from '@/services/rentalField.service';

export default function RentalSearchMatchScreen() {
    const { theme } = useTheme();
    const { hasRentalCapability } = usePermissions();
    const router = useRouter();

    const canReveal = hasRentalCapability('contactReveal');

    const [mode, setMode] = useState<'search' | 'match'>('search');
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
    const [furnishingFilter, setFurnishingFilter] = useState<string>('');
    const [properties, setProperties] = useState<any[]>([]);
    const [leads, setLeads] = useState<any[]>([]);
    const [selectedLeadId, setSelectedLeadId] = useState('');
    const [shortlistedIds, setShortlistedIds] = useState<string[]>([]);
    const [selectedPropIds, setSelectedPropIds] = useState<string[]>([]);
    const [revealedPhones, setRevealedPhones] = useState<Record<string, string>>({});

    // Compare Modal
    const [compareItems, setCompareItems] = useState<any[]>([]);
    const [compareVisible, setCompareVisible] = useState(false);

    // Visit Batch Modal
    const [rms, setRms] = useState<any[]>([]);
    const [batchModalVisible, setBatchModalVisible] = useState(false);
    const [batchRmId, setBatchRmId] = useState('');
    const [batchDate, setBatchDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    const [batchSlot, setBatchSlot] = useState('11:00 AM');
    const [creatingBatch, setCreatingBatch] = useState(false);

    const loadInitial = useCallback(async () => {
        try {
            setLoading(true);
            const [propsRes, leadsRes, rmsRes] = await Promise.all([
                searchRentalProperties({ limit: 50, ...(furnishingFilter ? { furnishing: furnishingFilter } : {}), ...(query.trim() ? { search: query.trim() } : {}) }),
                getRentalTenantLeads({ limit: 40 }).catch(() => []),
                getAvailableRentalRms().catch(() => []),
            ]);
            setProperties(Array.isArray(propsRes) ? propsRes : []);
            const leadArr = Array.isArray(leadsRes) ? leadsRes : [];
            setLeads(leadArr);
            if (!selectedLeadId && leadArr.length > 0) {
                setSelectedLeadId(String(leadArr[0]._id));
            }
            const rmArr = Array.isArray(rmsRes) ? rmsRes : [];
            setRms(rmArr);
            if (!batchRmId && rmArr.length > 0) {
                setBatchRmId(String(rmArr[0]._id));
            }
        } catch (err: any) {
            Alert.alert('Load Failed', err?.response?.data?.message || err?.message || 'Unable to load rental search');
        } finally {
            setLoading(false);
        }
    }, [furnishingFilter, query]);

    useEffect(() => {
        if (mode === 'search') {
            loadInitial();
        }
    }, [mode, loadInitial]);

    const runLeadMatch = useCallback(async (leadId: string) => {
        if (!leadId) return;
        try {
            setLoading(true);
            const data = await matchPropertiesForTenantLead(leadId);
            setProperties(Array.isArray(data?.matches) ? data.matches : []);
            const shortIds = (data?.shortlistedPropertyIds || []).map((x: any) => String(x));
            setShortlistedIds(shortIds);
        } catch (err: any) {
            Alert.alert('Match Error', err?.response?.data?.message || 'Could not score matches for lead');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (mode === 'match' && selectedLeadId) {
            runLeadMatch(selectedLeadId);
        }
    }, [mode, selectedLeadId, runLeadMatch]);

    const togglePropSelection = (pid: string) => {
        setSelectedPropIds((prev) =>
            prev.includes(pid) ? prev.filter((x) => x !== pid) : prev.length >= 8 ? prev : [...prev, pid]
        );
    };

    const handleToggleShortlist = async (pid: string) => {
        if (!selectedLeadId) {
            Alert.alert('Select Tenant Lead', 'Switch to Tenant Match mode or select a tenant lead first.');
            return;
        }
        try {
            if (shortlistedIds.includes(pid)) {
                await removeShortlistedRentalProperty(selectedLeadId, pid);
                setShortlistedIds((prev) => prev.filter((x) => x !== pid));
            } else {
                await shortlistRentalProperty(selectedLeadId, pid, 'Shortlisted on Mobile CRM');
                setShortlistedIds((prev) => [...prev, pid]);
            }
        } catch (err: any) {
            Alert.alert('Shortlist Failed', err?.response?.data?.message || 'Unable to update shortlist');
        }
    };

    const handleCompare = async () => {
        if (selectedPropIds.length < 2) {
            Alert.alert('Select Properties', 'Select 2 to 4 properties to compare.');
            return;
        }
        try {
            const list = await compareRentalProperties(selectedPropIds.slice(0, 4));
            setCompareItems(Array.isArray(list) ? list : []);
            setCompareVisible(true);
        } catch (err: any) {
            Alert.alert('Compare Error', err?.response?.data?.message || 'Comparison failed');
        }
    };

    const handleRevealOwner = async (ownerId: string, propId: string) => {
        if (!canReveal) {
            Alert.alert('Restricted', 'Contact reveal permission is required.');
            return;
        }
        try {
            const revealed = await revealMaskedContact(ownerId, {
                entityType: 'contact',
                entityId: propId,
                purpose: 'Mobile Search & Matching Owner Outreach',
            });
            const phone = revealed?.phone || '';
            if (phone) {
                setRevealedPhones((prev) => ({ ...prev, [ownerId]: phone }));
                Alert.alert('Owner Contact Revealed (Audited)', phone, [
                    { text: 'Close', style: 'cancel' },
                    { text: 'Call', onPress: () => Linking.openURL(`tel:${phone}`) },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Reveal Failed', err?.response?.data?.message || 'Unable to reveal owner');
        }
    };

    const handleCreateVisitBatch = async () => {
        if (!selectedLeadId) {
            Alert.alert('Tenant Required', 'Choose a tenant lead before scheduling visits.');
            return;
        }
        if (selectedPropIds.length < 3 || selectedPropIds.length > 8) {
            Alert.alert('3 to 8 Properties Required', `Currently selected: ${selectedPropIds.length}. Select 3–8 homes for an RM route batch.`);
            return;
        }
        try {
            setCreatingBatch(true);
            const batch = await createRentalVisitBatch({
                tenantLeadId: selectedLeadId,
                ...(batchRmId ? { rmId: batchRmId } : {}),
                scheduledDate: batchDate,
                timeSlot: batchSlot,
                propertyIds: selectedPropIds,
                optimizeRoute: true,
            });
            setBatchModalVisible(false);
            setSelectedPropIds([]);
            Alert.alert('Visit Batch Created', `Tour ${batch?.batchNumber || ''} scheduled!`, [
                { text: 'Stay Here', style: 'cancel' },
                { text: 'Open Tours', onPress: () => router.push({ pathname: '/rental/visit-tours' as any, params: { id: String(batch?._id || '') } }) },
            ]);
        } catch (err: any) {
            Alert.alert('Schedule Failed', err?.response?.data?.message || 'Unable to create RM visit batch');
        } finally {
            setCreatingBatch(false);
        }
    };

    return (
        <RentalAccessGuard capability="searchMatch" featureTitle="Search & Matching">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <RentalScreenHeader
                    title="Tenant Search & Matching"
                    subtitle="Scored Homes, Shortlists & 3–8 Stop Tour Planner"
                    rightBadge={`${selectedPropIds.length} SEL`}
                    onRefresh={() => (mode === 'match' && selectedLeadId ? runLeadMatch(selectedLeadId) : loadInitial())}
                />

                <View style={[styles.toolbar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                        {(['search', 'match'] as const).map((m) => {
                            const active = mode === m;
                            return (
                                <TouchableOpacity
                                    key={m}
                                    onPress={() => setMode(m)}
                                    style={[styles.modePill, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#2563EB' : theme.textMuted }}>
                                        {m === 'search' ? 'Live Verified Homes' : 'Lead Fit Match'}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>

                    {mode === 'search' ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TextInput
                                value={query}
                                onChangeText={setQuery}
                                placeholder="City, Sector or Project..."
                                placeholderTextColor={theme.textMuted}
                                style={[styles.input, { flex: 1, backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
                            />
                            <TouchableOpacity
                                onPress={() => setFurnishingFilter((f) => (f === 'Furnished' ? 'Semi-Furnished' : f === 'Semi-Furnished' ? '' : 'Furnished'))}
                                style={[styles.filterBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
                            >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.text }}>
                                    {furnishingFilter || 'All Furnish'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40 }}>
                            {leads.map((l: any) => {
                                const id = String(l._id);
                                const active = selectedLeadId === id;
                                const name = `${l.firstName || ''} ${l.lastName || ''}`.trim() || l.mobile || 'Lead';
                                return (
                                    <TouchableOpacity
                                        key={id}
                                        onPress={() => setSelectedLeadId(id)}
                                        style={[styles.leadChip, { borderColor: active ? '#0F766E' : theme.border, backgroundColor: active ? '#0F766E18' : theme.background }]}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#0F766E' : theme.text }}>{name}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    )}

                    {selectedPropIds.length > 0 && (
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                            <TouchableOpacity onPress={handleCompare} style={[styles.actionBtn, { backgroundColor: '#1E293B', flex: 1 }]}>
                                <Ionicons name="grid-outline" size={14} color="#fff" />
                                <Text style={styles.actionText}>Compare ({Math.min(selectedPropIds.length, 4)})</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => setBatchModalVisible(true)} style={[styles.actionBtn, { backgroundColor: '#2563EB', flex: 1.3 }]}>
                                <Ionicons name="navigate-outline" size={14} color="#fff" />
                                <Text style={styles.actionText}>Plan Visit Batch ({selectedPropIds.length}/3-8)</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>

                <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 40 }}>
                    {loading ? (
                        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 40 }} />
                    ) : properties.length === 0 ? (
                        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center' }]}>
                            <Ionicons name="home-outline" size={32} color={theme.textMuted} />
                            <Text style={{ color: theme.textMuted, marginTop: 8, fontWeight: '600' }}>
                                No live verified rental properties matched.
                            </Text>
                        </View>
                    ) : (
                        properties.map((row: any, idx: number) => {
                            const prop = row.property || row;
                            const pid = String(row.propertyId || prop._id || idx);
                            const selected = selectedPropIds.includes(pid);
                            const isShort = shortlistedIds.includes(pid);
                            const ownerId = row.ownerContactId?._id || row.ownerContactId;
                            const revealed = ownerId ? revealedPhones[String(ownerId)] : '';
                            const rentVal = Number(row.expectedRent ?? prop.rentPrice?.value ?? 0);
                            const depVal = Number(row.expectedSecurityDeposit ?? rentVal * 2);

                            return (
                                <View
                                    key={String(row.mandateId || pid || idx)}
                                    style={[styles.card, { backgroundColor: theme.card, borderColor: selected ? '#2563EB' : theme.border, borderWidth: selected ? 2 : 1 }]}
                                >
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                        <TouchableOpacity style={{ flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center' }} onPress={() => togglePropSelection(pid)}>
                                            <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={20} color={selected ? '#2563EB' : theme.textMuted} />
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text }}>
                                                    {prop.projectName || 'Rental Unit'} {prop.unitNo || prop.unitNumber ? `• ${prop.unitNo || prop.unitNumber}` : ''}{row.floor || prop.floor ? ` · ${row.floor || prop.floor}` : ''}
                                                </Text>
                                                <Text style={{ fontSize: 12, color: theme.textMuted }}>
                                                    {prop.sector || prop.city || 'Gurugram'} • {row.furnishType || prop.furnishType || 'Furnished'} • {row.mandateType || 'Exclusive'}{Number(row.floorBuiltupSummary?.totalArea) > 0 ? ` • ${row.floorBuiltupSummary.totalArea} ${row.floorBuiltupSummary.areaUnit || 'Sq.Ft.'}` : ''}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                        {row.matchScore !== undefined ? (
                                            <View style={{ backgroundColor: '#DCFCE7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 }}>
                                                <Text style={{ fontSize: 11, fontWeight: '800', color: '#166534' }}>{row.matchScore}% Fit</Text>
                                            </View>
                                        ) : null}
                                    </View>

                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: theme.border }}>
                                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F766E' }}>₹{rentVal.toLocaleString('en-IN')}/mo</Text>
                                        <Text style={{ fontSize: 12, color: theme.textMuted }}>Deposit: ₹{depVal.toLocaleString('en-IN')}</Text>
                                    </View>

                                    {Array.isArray(row.eligibilityWarnings) && row.eligibilityWarnings.length > 0 && (
                                        <Text style={{ fontSize: 11, color: '#B45309', marginTop: 6, fontWeight: '600' }}>
                                            Notice: {row.eligibilityWarnings.join(' · ')}
                                        </Text>
                                    )}

                                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                        <TouchableOpacity
                                            onPress={() => handleToggleShortlist(pid)}
                                            style={[styles.smallBtn, { backgroundColor: isShort ? '#D97706' : theme.background, borderColor: theme.border }]}
                                        >
                                            <Ionicons name="star" size={13} color={isShort ? '#fff' : theme.text} />
                                            <Text style={{ fontSize: 12, fontWeight: '700', color: isShort ? '#fff' : theme.text }}>
                                                {isShort ? 'Shortlisted' : 'Shortlist'}
                                            </Text>
                                        </TouchableOpacity>
                                        {ownerId ? (
                                            <TouchableOpacity
                                                onPress={() => handleRevealOwner(String(ownerId), pid)}
                                                style={[styles.smallBtn, { backgroundColor: '#0F172A', borderColor: '#0F172A' }]}
                                            >
                                                <Ionicons name="call-outline" size={13} color="#fff" />
                                                <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>
                                                    {revealed || 'Reveal Owner'}
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </View>
                                </View>
                            );
                        })
                    )}
                </ScrollView>

                {/* Compare Modal */}
                <Modal visible={compareVisible} transparent animationType="slide" onRequestClose={() => setCompareVisible(false)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                <Text style={{ fontSize: 17, fontWeight: '900', color: theme.text }}>Side-by-Side Comparison</Text>
                                <TouchableOpacity onPress={() => setCompareVisible(false)}><Ionicons name="close" size={22} color={theme.textMuted} /></TouchableOpacity>
                            </View>
                            <ScrollView>
                                {compareItems.map((c: any, idx: number) => (
                                    <View key={idx} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.border }}>
                                        <Text style={{ fontWeight: '800', color: theme.text }}>{c.projectName} #{c.unitNo}{c.floor ? ` · ${c.floor}` : ''}</Text>
                                        <Text style={{ fontSize: 12, color: theme.textMuted }}>
                                            Rent: ₹{Number(c.expectedRent || 0).toLocaleString('en-IN')}/mo • Deposit: ₹{Number(c.expectedSecurityDeposit || 0).toLocaleString('en-IN')} • Rating: {c.inspectionRating || 'N/A'}
                                        </Text>
                                    </View>
                                ))}
                            </ScrollView>
                        </View>
                    </View>
                </Modal>

                {/* Schedule RM Visit Batch Modal */}
                <Modal visible={batchModalVisible} transparent animationType="slide" onRequestClose={() => setBatchModalVisible(false)}>
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card }]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                <Text style={{ fontSize: 17, fontWeight: '900', color: theme.text }}>Plan RM Multi-Property Batch</Text>
                                <TouchableOpacity onPress={() => setBatchModalVisible(false)}><Ionicons name="close" size={22} color={theme.textMuted} /></TouchableOpacity>
                            </View>
                            <Text style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8 }}>
                                Homes selected: {selectedPropIds.length} (requires 3–8 homes)
                            </Text>
                            <Text style={[styles.fieldLabel, { color: theme.text }]}>Visit Date (YYYY-MM-DD)</Text>
                            <TextInput value={batchDate} onChangeText={setBatchDate} style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text, marginBottom: 10 }]} />
                            <Text style={[styles.fieldLabel, { color: theme.text }]}>Time Slot</Text>
                            <TextInput value={batchSlot} onChangeText={setBatchSlot} style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text, marginBottom: 10 }]} />
                            <Text style={[styles.fieldLabel, { color: theme.text }]}>Assign Field RM</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 42, marginBottom: 14 }}>
                                {rms.map((rm: any) => {
                                    const active = String(rm._id) === batchRmId;
                                    return (
                                        <TouchableOpacity key={rm._id} onPress={() => setBatchRmId(String(rm._id))} style={[styles.leadChip, { borderColor: active ? '#2563EB' : theme.border, backgroundColor: active ? '#2563EB18' : theme.background }]}>
                                            <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#2563EB' : theme.text }}>{rm.fullName || rm.name}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                            <TouchableOpacity disabled={creatingBatch} onPress={handleCreateVisitBatch} style={[styles.actionBtn, { backgroundColor: '#2563EB', paddingVertical: 12 }]}>
                                <Text style={styles.actionText}>{creatingBatch ? 'Scheduling...' : 'Create Optimized Tour Batch'}</Text>
                            </TouchableOpacity>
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
    modePill: { flex: 1, paddingVertical: 9, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
    filterBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center' },
    leadChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, marginRight: 8, justifyContent: 'center' },
    card: { borderRadius: 16, padding: 14, marginBottom: 12 },
    smallBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
    actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10 },
    actionText: { color: '#fff', fontSize: 12, fontWeight: '800' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, maxHeight: '80%' },
    fieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
});
