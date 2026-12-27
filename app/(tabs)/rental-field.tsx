import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    RefreshControl, ActivityIndicator, SafeAreaView, Alert, Modal, TextInput
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import {
    getFieldCommandSummary,
    getInspections,
    getMandates,
    getVisitBatches,
    getHandovers,
    getRentObligations,
    recordManualRentalPayment,
    getKycCases,
    uploadRentalKycDocument,
    getMaintenanceRequests,
    authorizeMaintenanceWork,
    completeMaintenanceWork,
    MobileFieldSummaryPayload
} from '@/services/rentalField.service';
import {
    clearConflictOfflineMutations,
    flushOfflineQueue,
    getOfflineQueue,
    QueuedMutation,
} from '@/services/offlineQueue.service';
import { RentalAccessGuard } from '@/components/RentalAccessGuard';

export default function RentalFieldWorkspaceScreen() {
    const router = useRouter();
    const { theme } = useTheme();
    const { user } = useAuth();
    const { isAdmin, hasRentalCapability } = usePermissions();

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [summary, setSummary] = useState<MobileFieldSummaryPayload | null>(null);
    const [outbox, setOutbox] = useState<QueuedMutation[]>([]);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [fieldSheet, setFieldSheet] = useState<'collections' | 'kyc' | 'maintenance' | null>(null);
    const [fieldRows, setFieldRows] = useState<any[]>([]);
    const [fieldLoading, setFieldLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [searching, setSearching] = useState(false);
    const didInitSearchRef = useRef(false);

    useEffect(() => {
        if (!didInitSearchRef.current) {
            didInitSearchRef.current = true;
            return;
        }
        setSearching(search.trim().length > 0);
        const timer = setTimeout(() => {
            setDebouncedSearch(search.trim());
        }, 350);
        return () => clearTimeout(timer);
    }, [search]);

    const openFieldDesk = async (desk: 'collections' | 'kyc' | 'maintenance', searchTerm = debouncedSearch) => {
        setFieldSheet(desk);
        setFieldLoading(true);
        setFieldRows([]);
        try {
            const qParams = searchTerm ? { limit: 20, search: searchTerm } : { limit: 20 };
            if (desk === 'collections') {
                setFieldRows(await getRentObligations(qParams));
            } else if (desk === 'kyc') {
                setFieldRows(await getKycCases(qParams));
            } else {
                setFieldRows(await getMaintenanceRequests(qParams));
            }
        } catch {
            setFieldRows([]);
        } finally {
            setFieldLoading(false);
        }
    };

    const loadData = useCallback(async (searchTerm = debouncedSearch) => {
        try {
            setErrorMsg(null);
            if (searchTerm) {
                const [baseRes, queue, inspRows, mandateRows, batchRows, handoverRows] = await Promise.all([
                    getFieldCommandSummary(),
                    getOfflineQueue(),
                    getInspections({ search: searchTerm, limit: 20 }).catch(() => []),
                    getMandates({ search: searchTerm, limit: 20 }).catch(() => []),
                    getVisitBatches({ search: searchTerm, limit: 20 }).catch(() => []),
                    getHandovers({ search: searchTerm, limit: 20 }).catch(() => []),
                ]);
                setSummary({
                    ...baseRes,
                    pendingInspections: Array.isArray(inspRows) ? inspRows : (inspRows?.data || baseRes?.pendingInspections || []),
                    mandatesForConsentAndHeartbeat: Array.isArray(mandateRows) ? mandateRows : (mandateRows?.data || baseRes?.mandatesForConsentAndHeartbeat || []),
                    todayVisitBatches: Array.isArray(batchRows) ? batchRows : (batchRows?.data || baseRes?.todayVisitBatches || []),
                    pendingHandovers: Array.isArray(handoverRows) ? handoverRows : (handoverRows?.data || baseRes?.pendingHandovers || []),
                });
                setOutbox(queue);
            } else {
                const [res, queue] = await Promise.all([
                    getFieldCommandSummary(),
                    getOfflineQueue(),
                ]);
                setSummary(res);
                setOutbox(queue);
            }
        } catch (err: any) {
            setErrorMsg(err?.response?.data?.message || err?.message || 'Unable to load Rental Field summary');
            const queue = await getOfflineQueue().catch(() => []);
            setOutbox(queue);
        } finally {
            setLoading(false);
            setSearching(false);
            setRefreshing(false);
        }
    }, [debouncedSearch]);

    useFocusEffect(
        useCallback(() => {
            loadData(debouncedSearch);
        }, [loadData, debouncedSearch])
    );

    const handleSyncQueue = async () => {
        setSyncing(true);
        try {
            const result = await flushOfflineQueue();
            await loadData();
            Alert.alert(
                'Offline Outbox Sync',
                `Synced: ${result.synced}\nConflicts: ${result.conflicts}\nFailed: ${result.failed}\nRemaining: ${result.remaining}`
            );
        } finally {
            setSyncing(false);
        }
    };

    const handleClearConflicts = () => {
        Alert.alert(
            'Clear Conflict Records?',
            'This permanently removes locally stored conflict records from this device. Server-side resolution is not verified by this action.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear Conflicts',
                    style: 'destructive',
                    onPress: () => {
                        clearConflictOfflineMutations()
                            .then(() => loadData())
                            .catch((err: any) => {
                                Alert.alert('Error', err?.message || 'Unable to clear conflict records.');
                            });
                    },
                },
            ]
        );
    };

    const inspections = summary?.pendingInspections || [];
    const mandates = summary?.mandatesForConsentAndHeartbeat || [];
    const batches = summary?.todayVisitBatches || [];
    const handovers = summary?.pendingHandovers || [];
    const wallet = summary?.incentiveWallet || { accrued: 0, eligible: 0, released: 0, fraudHold: 0, total: 0 };

    const conflictItems = outbox.filter((i) => i.status === 'conflict');
    const pendingItems = outbox.filter((i) => i.status !== 'conflict');

    const roleActions = [
        hasRentalCapability('inspections') && {
            key: 'inspections',
            title: 'Physical Inspections',
            count: inspections.length,
            desc: 'Checklist, Camera Evidence, GPS Tag & Pass/Fail',
            icon: 'clipboard-outline',
            color: '#7C3AED',
            route: '/rental/inspection',
        },
        hasRentalCapability('mandatesConsent') && {
            key: 'mandates',
            title: 'Mandate Consent & Heartbeat',
            count: mandates.length,
            desc: 'On-Spot Consent, 15d Expiry & 72h Availability Pulse',
            icon: 'document-lock-outline',
            color: '#0F766E',
            route: '/rental/mandate-consent',
        },
        hasRentalCapability('visitTours') && {
            key: 'visits',
            title: 'RM Multi-Property Visit Tours',
            count: batches.length,
            desc: '3-8 Stop Route, Maps Navigation & Live Tenant Feedback',
            icon: 'navigate-outline',
            color: '#2563EB',
            route: '/rental/visit-tours',
        },
        hasRentalCapability('handovers') && {
            key: 'handovers',
            title: 'Move-In / Move-Out Handovers',
            count: handovers.length,
            desc: 'Rooms, Furniture, Meters, Keys & Diff Comparison',
            icon: 'key-outline',
            color: '#D97706',
            route: '/rental/handover',
        },
        hasRentalCapability('incentives') && {
            key: 'incentives',
            title: 'My Incentives Wallet',
            count: `₹${Number(wallet.eligible || 0).toLocaleString('en-IN')}`,
            desc: 'Accrued, Eligible, Release Gate Blockers & Payouts',
            icon: 'wallet-outline',
            color: '#059669',
            route: '/rental/incentives',
        },
    ].filter(Boolean) as Array<{
        key: string;
        title: string;
        count: number | string;
        desc: string;
        icon: string;
        color: string;
        route: string;
    }>;

    return (
        <RentalAccessGuard capability="view" featureTitle="Rental & Field Ops">
            <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
                <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View>
                        <Text style={[styles.title, { color: theme.text }]}>Rental Field Command</Text>
                        <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                            {isAdmin ? 'Admin Full Field Access' : user?.role?.name || 'Field Role'}
                        </Text>
                    </View>
                    <TouchableOpacity
                        style={[styles.modeBtn, { backgroundColor: '#0F766E18' }]}
                        onPress={() => {
                            setRefreshing(true);
                            loadData();
                        }}
                    >
                        <Ionicons name="refresh-outline" size={16} color="#0F766E" />
                        <Text style={{ color: '#0F766E', fontSize: 12, fontWeight: '800' }}>Refresh</Text>
                    </TouchableOpacity>
                </View>

                <View style={[styles.searchContainer, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                    <View style={[styles.searchBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
                        <Ionicons name="search" size={15} color={theme.textMuted} />
                        <TextInput
                            style={[styles.searchInput, { color: theme.text }]}
                            placeholder="Search inspections, mandates, tours, handovers..."
                            placeholderTextColor={theme.textMuted}
                            value={search}
                            onChangeText={setSearch}
                        />
                        {searching && <ActivityIndicator size="small" color="#0F766E" style={{ marginRight: 6 }} />}
                        {search.length > 0 && (
                            <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Clear rental search">
                                <Ionicons name="close-circle" size={16} color={theme.textMuted} />
                            </TouchableOpacity>
                        )}
                    </View>
                </View>

                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={{ paddingBottom: 110 }}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => {
                                setRefreshing(true);
                                loadData();
                            }}
                        />
                    }
                >
                    {errorMsg ? (
                        <View style={styles.errorBanner}>
                            <Ionicons name="warning-outline" size={18} color="#B45309" />
                            <Text style={{ color: '#92400E', fontSize: 12, fontWeight: '600', flex: 1 }}>{errorMsg}</Text>
                        </View>
                    ) : null}

                    {/* Offline Sync & Conflict Queue */}
                    {outbox.length > 0 ? (
                        <View style={[styles.outboxCard, { backgroundColor: theme.card, borderColor: conflictItems.length > 0 ? '#EF4444' : '#F59E0B' }]}>
                            <View style={styles.outboxHeader}>
                                <Ionicons
                                    name={conflictItems.length > 0 ? 'alert-circle' : 'cloud-upload-outline'}
                                    size={20}
                                    color={conflictItems.length > 0 ? '#DC2626' : '#D97706'}
                                />
                                <Text style={[styles.outboxTitle, { color: theme.text }]}>
                                    Offline Field Outbox ({pendingItems.length} pending, {conflictItems.length} conflicts)
                                </Text>
                            </View>
                            {outbox.slice(0, 4).map((item) => (
                                <View key={item.id} style={[styles.outboxRow, { borderTopColor: theme.border }]}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{item.entityLabel || item.url}</Text>
                                        <Text style={{ fontSize: 11, color: item.status === 'conflict' ? '#DC2626' : theme.textMuted }}>
                                            {item.actionType || item.method} • {item.lastError || 'Queued offline'}
                                        </Text>
                                    </View>
                                    <View style={[styles.statusPill, { backgroundColor: item.status === 'conflict' ? '#FEE2E2' : '#FEF3C7' }]}>
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: item.status === 'conflict' ? '#991B1B' : '#92400E' }}>
                                            {item.status.toUpperCase()}
                                        </Text>
                                    </View>
                                </View>
                            ))}
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                                <TouchableOpacity
                                    style={[styles.syncBtn, { backgroundColor: '#0F766E', flex: 1 }]}
                                    onPress={handleSyncQueue}
                                    disabled={syncing}
                                >
                                    {syncing ? (
                                        <ActivityIndicator size="small" color="#fff" />
                                    ) : (
                                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Retry Pending Queue</Text>
                                    )}
                                </TouchableOpacity>
                                {conflictItems.length > 0 ? (
                                    <TouchableOpacity
                                        style={[styles.syncBtn, { backgroundColor: '#FEE2E2' }]}
                                        onPress={handleClearConflicts}
                                    >
                                        <Text style={{ color: '#991B1B', fontWeight: '800', fontSize: 12 }}>Clear Conflicts</Text>
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                        </View>
                    ) : null}

                    {loading ? (
                        <ActivityIndicator size="large" color="#0F766E" style={{ marginTop: 40 }} />
                    ) : (
                        <>
                            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>PERMITTED FIELD OPERATIONS</Text>
                            {roleActions.map((card) => (
                                <TouchableOpacity
                                    key={card.key}
                                    style={[styles.moduleCard, { backgroundColor: theme.card, borderColor: theme.border }]}
                                    onPress={() => router.push(card.route as any)}
                                    activeOpacity={0.75}
                                >
                                    <View style={[styles.moduleIconBox, { backgroundColor: card.color + '18' }]}>
                                        <Ionicons name={card.icon as any} size={22} color={card.color} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.moduleTitle, { color: theme.text }]}>{card.title}</Text>
                                        <Text style={[styles.moduleDesc, { color: theme.textSecondary }]}>{card.desc}</Text>
                                    </View>
                                    <View style={[styles.countBadge, { backgroundColor: card.color + '15' }]}>
                                        <Text style={{ color: card.color, fontSize: 14, fontWeight: '900' }}>{card.count}</Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color={theme.textMuted} style={{ marginLeft: 4 }} />
                                </TouchableOpacity>
                            ))}

                            {/* Live Assigned Priority Queues Preview */}
                            {hasRentalCapability('inspections') && inspections.length > 0 ? (
                                <View style={styles.queueSection}>
                                    <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>NEXT INSPECTIONS</Text>
                                    {inspections.slice(0, 3).map((insp: any) => (
                                        <TouchableOpacity
                                            key={insp._id}
                                            style={[styles.queueItem, { backgroundColor: theme.card, borderColor: theme.border }]}
                                            onPress={() => router.push({ pathname: '/rental/inspection' as any, params: { id: insp._id } })}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.queueTitle, { color: theme.text }]}>
                                                    {insp.propertyId?.projectName || 'Property'} • {insp.propertyId?.unitNo || ''}
                                                </Text>
                                                <Text style={[styles.queueMeta, { color: theme.textMuted }]}>
                                                    {insp.status} • Scheduled {insp.scheduledDate ? new Date(insp.scheduledDate).toLocaleDateString('en-IN') : 'Today'}
                                                </Text>
                                            </View>
                                            <Text style={{ color: '#7C3AED', fontWeight: '800', fontSize: 12 }}>Inspect -&gt;</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            ) : null}

                            {hasRentalCapability('visitTours') && batches.length > 0 ? (
                                <View style={styles.queueSection}>
                                    <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>ACTIVE VISIT TOURS</Text>
                                    {batches.slice(0, 3).map((batch: any) => (
                                        <TouchableOpacity
                                            key={batch._id}
                                            style={[styles.queueItem, { backgroundColor: theme.card, borderColor: theme.border }]}
                                            onPress={() => router.push({ pathname: '/rental/visit-tours' as any, params: { id: batch._id } })}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.queueTitle, { color: theme.text }]}>
                                                    {batch.batchNumber} • {(batch.visits || []).length} Stops
                                                </Text>
                                                <Text style={[styles.queueMeta, { color: theme.textMuted }]}>
                                                    Tenant: {batch.tenantLeadId?.firstName || 'Prospect'} • {batch.status}
                                                </Text>
                                            </View>
                                            <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Tour -&gt;</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            ) : null}

                            {/* Field Execution Shortcuts: Rent Collections, KYC Camera Upload & Maintenance */}
                            <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 14 }]}>FIELD DESKS (COLLECTIONS · KYC · MAINTENANCE)</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 24 }}>
                                <TouchableOpacity
                                    style={[styles.moduleCard, { flex: 1, flexDirection: 'column', alignItems: 'flex-start', backgroundColor: theme.card, borderColor: theme.border, marginBottom: 0 }]}
                                    onPress={() => openFieldDesk('collections')}
                                >
                                    <Ionicons name="cash-outline" size={20} color="#059669" />
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>Rent Due</Text>
                                    <Text style={{ fontSize: 10, color: theme.textMuted }}>Record manual payment</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.moduleCard, { flex: 1, flexDirection: 'column', alignItems: 'flex-start', backgroundColor: theme.card, borderColor: theme.border, marginBottom: 0 }]}
                                    onPress={() => openFieldDesk('kyc')}
                                >
                                    <Ionicons name="camera-outline" size={20} color="#2563EB" />
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>KYC Upload</Text>
                                    <Text style={{ fontSize: 10, color: theme.textMuted }}>Capture Aadhaar/PAN</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.moduleCard, { flex: 1, flexDirection: 'column', alignItems: 'flex-start', backgroundColor: theme.card, borderColor: theme.border, marginBottom: 0 }]}
                                    onPress={() => openFieldDesk('maintenance')}
                                >
                                    <Ionicons name="construct-outline" size={20} color="#D97706" />
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>Maintenance</Text>
                                    <Text style={{ fontSize: 10, color: theme.textMuted }}>Close field tickets</Text>
                                </TouchableOpacity>
                            </View>
                        </>
                    )}
                </ScrollView>

                <Modal visible={fieldSheet !== null} transparent animationType="slide" onRequestClose={() => setFieldSheet(null)}>
                    <View style={{ flex: 1, backgroundColor: 'rgba(11,30,61,0.6)', justifyContent: 'flex-end' }}>
                        <View style={{ backgroundColor: theme.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '80%', padding: 18 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                <Text style={{ fontSize: 17, fontWeight: '900', color: theme.text }}>
                                    {fieldSheet === 'collections' ? 'Rent Obligations & Collections' : fieldSheet === 'kyc' ? 'KYC Camera Upload' : 'Maintenance Tickets'}
                                </Text>
                                <TouchableOpacity onPress={() => setFieldSheet(null)}>
                                    <Ionicons name="close" size={24} color={theme.textMuted} />
                                </TouchableOpacity>
                            </View>
                            <ScrollView>
                                {fieldLoading ? (
                                    <ActivityIndicator size="large" color="#0F766E" style={{ marginVertical: 30 }} />
                                ) : fieldRows.length === 0 ? (
                                    <Text style={{ color: theme.textMuted, textAlign: 'center', marginVertical: 24 }}>No active records found.</Text>
                                ) : (
                                    fieldRows.slice(0, 15).map((row: any, idx: number) => {
                                        const dueAmt = Number(row.balanceAmount ?? row.totalDueAmount ?? row.amountDue ?? row.balanceDue ?? 0);
                                        const statusLabel = row.overallStatus || row.status || 'Open';
                                        const canCompleteMaint = ['Approved', 'In Progress'].includes(String(row.status || ''));
                                        return (
                                        <View key={row._id || idx} style={[styles.queueItem, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.queueTitle, { color: theme.text }]}>
                                                    {row.title || row.periodKey || row.kycNumber || row.requestNumber || row.tenantName || row.caseNumber || `Record #${idx + 1}`}
                                                </Text>
                                                <Text style={[styles.queueMeta, { color: theme.textMuted }]}>
                                                    Status: {statusLabel}{dueAmt > 0 ? ` • ₹${dueAmt.toLocaleString('en-IN')}` : ''}
                                                </Text>
                                            </View>
                                            {fieldSheet === 'collections' && (
                                                <TouchableOpacity
                                                    onPress={async () => {
                                                        try {
                                                            const tid = String(row.tenancyId?._id || row.tenancyId || '');
                                                            if (!tid || dueAmt <= 0) {
                                                                Alert.alert('Invalid Obligation', 'Missing tenancy or zero balance due.');
                                                                return;
                                                            }
                                                            const ref = `MOB-${String(row.periodKey || 'RENT')}-${Date.now().toString().slice(-6)}`;
                                                            await recordManualRentalPayment({
                                                                tenancyId: tid,
                                                                obligationId: String(row._id),
                                                                expectedAmount: dueAmt,
                                                                purpose: 'MonthlyRent',
                                                                paymentMode: 'UPI',
                                                                receiptReference: ref,
                                                                evidenceRef: `mobile-collect://${row._id}/${ref}`,
                                                                idempotencyKey: `mob_pay_${row._id}_${row.periodKey || '1'}`,
                                                            });
                                                            Alert.alert('Recorded', 'Manual rent payment submitted.');
                                                            openFieldDesk('collections');
                                                        } catch (e: any) {
                                                            Alert.alert('Failed', e?.response?.data?.message || 'Could not record payment.');
                                                        }
                                                    }}
                                                    style={{ backgroundColor: '#059669', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                                                >
                                                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Collect</Text>
                                                </TouchableOpacity>
                                            )}
                                            {fieldSheet === 'kyc' && (
                                                <TouchableOpacity
                                                    onPress={async () => {
                                                        const docRes = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
                                                        if (docRes.canceled || !docRes.assets?.[0]) return;
                                                        const f = docRes.assets[0];
                                                        try {
                                                            await uploadRentalKycDocument(String(row._id), f.uri, f.name || 'kyc.jpg', f.mimeType || 'image/jpeg', {
                                                                partyRole: row.parties?.[0]?.role || 'Tenant',
                                                                partyName: row.parties?.[0]?.fullName,
                                                                docCategory: 'Identity',
                                                                title: f.name || `KYC_${row.kycNumber || 'Doc'}`,
                                                            });
                                                            Alert.alert('Uploaded', 'KYC document attached.');
                                                            openFieldDesk('kyc');
                                                        } catch (e: any) {
                                                            Alert.alert('Upload Failed', e?.response?.data?.message || 'Could not upload KYC doc.');
                                                        }
                                                    }}
                                                    style={{ backgroundColor: '#2563EB', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                                                >
                                                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Upload</Text>
                                                </TouchableOpacity>
                                            )}
                                            {fieldSheet === 'maintenance' && (
                                                <TouchableOpacity
                                                    onPress={async () => {
                                                        try {
                                                            if (!canCompleteMaint) {
                                                                await authorizeMaintenanceWork(String(row._id), {
                                                                    approvedCost: Number(row?.costAuthorization?.estimatedCost || 0),
                                                                    ownerConsentStatus: 'Approved',
                                                                    approvalRemarks: 'Authorized via Mobile Field Ops',
                                                                });
                                                                Alert.alert('Authorized', 'Ticket approved! Tap Complete once work is done.');
                                                            } else {
                                                                await completeMaintenanceWork(String(row._id), { remarks: 'Completed via Mobile Field Ops' });
                                                                Alert.alert('Completed', 'Maintenance ticket marked complete.');
                                                            }
                                                            openFieldDesk('maintenance');
                                                        } catch (e: any) {
                                                            Alert.alert('Failed', e?.response?.data?.message || 'Could not update ticket.');
                                                        }
                                                    }}
                                                    style={{ backgroundColor: canCompleteMaint ? '#D97706' : '#2563EB', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                                                >
                                                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{canCompleteMaint ? 'Complete' : 'Approve'}</Text>
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                        );
                                    })
                                )}
                            </ScrollView>
                        </View>
                    </View>
                </Modal>
            </SafeAreaView>
        </RentalAccessGuard>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 14,
        borderBottomWidth: 1,
    },
    title: { fontSize: 20, fontWeight: '900' },
    subtitle: { fontSize: 11, fontWeight: '700', marginTop: 2 },
    modeBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
    },
    searchContainer: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 10,
        height: 38,
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 13,
        fontWeight: '600',
    },
    scroll: { flex: 1, paddingHorizontal: 10, paddingTop: 12 },
    errorBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: '#FEF3C7',
        borderWidth: 1,
        borderColor: '#F59E0B',
        borderRadius: 12,
        padding: 12,
        marginBottom: 14,
    },
    outboxCard: {
        borderRadius: 16,
        borderWidth: 1.5,
        padding: 14,
        marginBottom: 16,
    },
    outboxHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
    outboxTitle: { fontSize: 13, fontWeight: '800', flex: 1 },
    outboxRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        borderTopWidth: 1,
        gap: 8,
    },
    statusPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    syncBtn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center' },
    sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginBottom: 10, marginTop: 6 },
    moduleCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        marginBottom: 10,
        gap: 12,
    },
    moduleIconBox: {
        width: 44,
        height: 44,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    moduleTitle: { fontSize: 15, fontWeight: '800' },
    moduleDesc: { fontSize: 12, marginTop: 2 },
    countBadge: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
    queueSection: { marginTop: 14 },
    queueItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 13,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 8,
    },
    queueTitle: { fontSize: 14, fontWeight: '800' },
    queueMeta: { fontSize: 11, marginTop: 2 },
});
