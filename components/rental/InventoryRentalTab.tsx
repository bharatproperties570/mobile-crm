import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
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
    confirmMandateHeartbeat,
    getInspections,
    getMandates,
    getTenancies,
    revealMaskedContact,
    scheduleMandateInspection,
} from '@/services/rentalField.service';

interface InventoryRentalTabProps {
    inventoryId: string;
    inventory: any;
    onRefresh: () => void;
}

export function InventoryRentalTab({ inventoryId, inventory, onRefresh }: InventoryRentalTabProps) {
    const router = useRouter();
    const { theme } = useTheme();
    const { hasRentalCapability } = usePermissions();
    const canReveal = hasRentalCapability('contactReveal');

    const [loading, setLoading] = useState(true);
    const [mandate, setMandate] = useState<any>(null);
    const [tenancies, setTenancies] = useState<any[]>([]);
    const [inspections, setInspections] = useState<any[]>([]);
    const [busyAction, setBusyAction] = useState('');
    const [revealedPhone, setRevealedPhone] = useState('');

    const linkedRentalDeal = Array.isArray(inventory?.deals)
        ? inventory.deals.find((d: any) => /rent|lease/i.test(String(d?.intent?.lookup_value || d?.intent || '')))
        : null;

    const loadRentalState = useCallback(async () => {
        if (!inventoryId) return;
        try {
            setLoading(true);
            const [mList, tList, iList] = await Promise.all([
                Promise.resolve(getMandates({ propertyId: inventoryId })).catch(() => []),
                Promise.resolve(getTenancies({ propertyId: inventoryId })).catch(() => []),
                Promise.resolve(getInspections({ propertyId: inventoryId })).catch(() => []),
            ]);
            setMandate((Array.isArray(mList) ? mList[0] : null) || null);
            setTenancies(Array.isArray(tList) ? tList : []);
            setInspections(Array.isArray(iList) ? iList : []);
        } finally {
            setLoading(false);
        }
    }, [inventoryId]);

    useEffect(() => {
        loadRentalState();
    }, [loadRentalState]);

    const handleHeartbeat = async () => {
        const mandateId = mandate?._id || inventory?.exclusiveMandateId?._id || inventory?.exclusiveMandateId;
        if (!mandateId) {
            Alert.alert('No Mandate Linked', 'Create or sync a Rental Mandate from the linked Rent Deal first.');
            return;
        }
        try {
            setBusyAction('heartbeat');
            await confirmMandateHeartbeat(mandateId, {
                mandateId,
                confirmedByOwner: true,
                remarks: 'Inventory Detail Mobile',
            });
            Alert.alert('72h Heartbeat Confirmed', 'Availability freshness verified.');
            loadRentalState();
            onRefresh();
        } catch (err: any) {
            Alert.alert('Heartbeat Failed', err?.response?.data?.message || 'Could not confirm availability heartbeat');
        } finally {
            setBusyAction('');
        }
    };

    const handleLaunchInspection = async () => {
        const existingId = inspections[0]?._id;
        if (existingId) {
            router.push({ pathname: '/rental/inspection', params: { id: String(existingId) } } as any);
            return;
        }
        const mandateId = mandate?._id || inventory?.exclusiveMandateId?._id || inventory?.exclusiveMandateId;
        if (!mandateId) {
            Alert.alert('Mandate Required', 'Link an owner mandate first before launching a physical inspection.');
            return;
        }
        try {
            setBusyAction('inspection');
            const created = await scheduleMandateInspection(mandateId);
            const newId = created?._id || '';
            router.push({ pathname: '/rental/inspection', params: newId ? { id: String(newId) } : {} } as any);
        } catch (err: any) {
            Alert.alert('Inspection Error', err?.response?.data?.message || 'Could not schedule physical inspection');
        } finally {
            setBusyAction('');
        }
    };

    const handleRevealOwner = async () => {
        const ownerId =
            mandate?.ownerContactId?._id ||
            mandate?.ownerContactId ||
            inventory?.owners?.[0]?._id ||
            inventory?.owners?.[0];
        if (!ownerId) return;
        try {
            const res = await revealMaskedContact(String(ownerId), {
                entityType: 'contact',
                entityId: String(ownerId),
                purpose: 'Inventory Rental Field Coordination',
            });
            const phone = res?.mobile || res?.phones?.[0]?.number || '';
            setRevealedPhone(phone || 'Revealed');
            if (phone) {
                Alert.alert('Audited Contact Reveal', phone, [
                    { text: 'Call', onPress: () => Linking.openURL(`tel:${phone}`).catch(() => {}) },
                    { text: 'Close', style: 'cancel' },
                ]);
            }
        } catch (err: any) {
            Alert.alert('Access Denied', err?.response?.data?.message || 'Contact reveal requires permission');
        }
    };

    if (loading) {
        return <ActivityIndicator color="#0F766E" style={{ marginTop: 30 }} />;
    }

    const dealId = mandate?.dealId?._id || mandate?.dealId || linkedRentalDeal?._id;

    return (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.title, { color: '#0F766E' }]}>Rental Mandate &amp; Pool Status</Text>
                <Text style={[styles.meta, { color: theme.text }]}>
                    Pool Status: {inventory?.rentalStatus || mandate?.status || 'Not Listed'} · Intent Rent: ₹
                    {Number(mandate?.expectedRent || inventory?.rentPrice?.value || 0).toLocaleString('en-IN')}/mo
                </Text>
                {mandate ? (
                    <Text style={[styles.meta, { color: theme.textLight }]}>
                        {mandate.mandateType} Mandate · Expires{' '}
                        {mandate.expiryDate ? new Date(mandate.expiryDate).toLocaleDateString('en-IN') : '—'}
                    </Text>
                ) : null}

                <View style={styles.btnGrid}>
                    {dealId ? (
                        <TouchableOpacity
                            onPress={() => router.push({ pathname: '/deal-detail', params: { id: String(dealId) } } as any)}
                            style={[styles.actionPill, { backgroundColor: '#2563EB' }]}
                        >
                            <Text style={styles.pillWhite}>Open Linked Rent Deal</Text>
                        </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                        disabled={busyAction === 'heartbeat'}
                        onPress={handleHeartbeat}
                        style={[styles.actionPill, { backgroundColor: '#0F766E' }]}
                    >
                        <Text style={styles.pillWhite}>
                            {busyAction === 'heartbeat' ? 'Confirming...' : '✓ Confirm 72h Heartbeat'}
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        disabled={busyAction === 'inspection'}
                        onPress={handleLaunchInspection}
                        style={[styles.actionPill, { backgroundColor: '#4F46E5' }]}
                    >
                        <Text style={styles.pillWhite}>5-Point Physical Inspection</Text>
                    </TouchableOpacity>
                    {canReveal && (
                        <TouchableOpacity
                            onPress={handleRevealOwner}
                            style={[styles.actionPill, { backgroundColor: '#7C3AED' }]}
                        >
                            <Text style={styles.pillWhite}>{revealedPhone || 'Reveal Owner Contact'}</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.title, { color: theme.text }]}>Tenancy &amp; Lease History ({tenancies.length})</Text>
                {tenancies.length === 0 ? (
                    <Text style={{ color: theme.textLight, fontSize: 12 }}>No active or past leases on this unit.</Text>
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
                            style={[styles.tenRow, { borderColor: theme.border }]}
                        >
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontWeight: '800', color: theme.text, fontSize: 13 }}>{t.tenancyNumber}</Text>
                                <Text style={{ color: theme.textLight, fontSize: 11 }}>
                                    {t.status} · ₹{Number(t.monthlyRent || 0).toLocaleString('en-IN')}/mo
                                </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color={theme.textLight} />
                        </TouchableOpacity>
                    ))
                )}
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scroll: { padding: 16, paddingBottom: 110, gap: 12 },
    card: { borderWidth: 1, borderRadius: 16, padding: 14 },
    title: { fontSize: 15, fontWeight: '800', marginBottom: 8 },
    meta: { fontSize: 12, marginBottom: 4, fontWeight: '600' },
    btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    actionPill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
    pillWhite: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    tenRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 8 },
});
