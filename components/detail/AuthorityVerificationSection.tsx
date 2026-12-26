import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useLookup } from '@/context/LookupContext';
import { authorityService } from '@/services/authority.service';
import {
    compareCoreCrmWithAuthority,
    extractLatestLiveVerification,
    extractSectorFromProject,
    extractSnapshots,
    formatAuthorityFactValue,
    formatSyncTimestamp,
    getAuthorityFieldLabel,
    getCoreComparisonForField,
    resolveInventoryCityText,
    unwrapAuthorityValue,
} from '@/utils/authorityFacts';
import { DetailCard, DetailEmptyBox, DetailInfoRow, DetailSectionHeader } from './DetailPrimitives';

const AUTHORITIES = [
    { code: 'HSVP', name: 'HSVP (Haryana Shehri Vikas Pradhikaran)', color: '#0284C7' },
    { code: 'GMADA', name: 'GMADA (Greater Mohali Area Dev. Authority)', color: '#16A34A' },
    { code: 'CHD', name: 'Chandigarh Estate Office', color: '#EA580C' },
];

const PRIMARY_COMPLIANCE_FIELDS = [
    { key: 'authorityStatus', label: 'Authority Status', icon: 'shield-checkmark-outline' as const },
    { key: 'fileNumber', label: 'File / Memo No.', icon: 'document-text-outline' as const },
    { key: 'allotmentDate', label: 'Allotment Date', icon: 'calendar-outline' as const },
    { key: 'mortgageStatus', label: 'Mortgage Status', icon: 'card-outline' as const },
    { key: 'litigationStatus', label: 'Litigation Status', icon: 'alert-circle-outline' as const },
    { key: 'duesStatus', label: 'Pending Dues Status', icon: 'cash-outline' as const },
    { key: 'buildingPlanApproved', label: 'Building Plan Approved', icon: 'checkmark-done-outline' as const },
];

const SECONDARY_COMPLIANCE_FIELDS = [
    { key: 'formNumber', label: 'Form No.', icon: 'reader-outline' as const },
    { key: 'possessionStatus', label: 'Possession Status', icon: 'key-outline' as const },
    { key: 'possessionDate', label: 'Possession Date', icon: 'calendar-outline' as const },
    { key: 'transferDate', label: 'Last Transfer Date', icon: 'swap-horizontal-outline' as const },
    { key: 'occupancyCertificate', label: 'OC / Completion Cert.', icon: 'ribbon-outline' as const },
    { key: 'leaseRentStatus', label: 'Lease / Rent Status', icon: 'receipt-outline' as const },
    { key: 'allotmentMode', label: 'Allotment Mode', icon: 'options-outline' as const },
    { key: 'schemeName', label: 'Scheme Name', icon: 'layers-outline' as const },
    { key: 'estateOffice', label: 'Estate Office', icon: 'business-outline' as const },
];

const LINK_COMPARE_FIELDS = [
    'propertyId',
    'sectorNumber',
    'phaseCode',
    'blockCode',
    'fileNumber',
    'urbanEstate',
    'propertyCategory',
    'propertyType',
    'targetedPlotId',
];

function getComplianceToneColor(key: string, formattedVal: string, defaultColor: string): string {
    const lower = String(formattedVal || '').trim().toLowerCase();
    if (!lower || lower === '—') return defaultColor;
    if (key === 'litigationStatus') {
        return ['no', 'no_litigation', 'nil', 'none'].includes(lower) ? '#15803D' : '#DC2626';
    }
    if (key === 'mortgageStatus') {
        return ['no', 'no_mortgage', 'nil', 'none'].includes(lower) ? '#15803D' : '#D97706';
    }
    if (key === 'duesStatus') {
        return ['nil', 'no', 'none', '0', 'paid'].includes(lower) ? '#15803D' : '#D97706';
    }
    if (key === 'buildingPlanApproved' || key === 'occupancyCertificate') {
        return lower === 'yes' ? '#15803D' : defaultColor;
    }
    if (key === 'authorityStatus') {
        return lower.includes('cancel') || lower.includes('resum') ? '#DC2626' : '#0284C7';
    }
    return defaultColor;
}

function deriveLinkDefaults(inventory: any, getLookupValue?: (t: string, v: any) => string) {
    return {
        propertyId: String(inventory?.unitNo || inventory?.unitNumber || ''),
        sectorNumber: String(inventory?.sector || extractSectorFromProject(inventory?.projectName) || ''),
        phaseCode: '',
        blockCode: '',
        fileNumber: '',
        urbanEstate: resolveInventoryCityText(inventory, getLookupValue),
        propertyCategory: '',
        propertyType: '',
        targetedPlotId: '',
    };
}

function doesLinkNeedPersistence(existingLink: any, candidateLink: any): boolean {
    if (!existingLink || existingLink.matchEligibility === 'INCOMPLETE') return true;
    return LINK_COMPARE_FIELDS.some(
        (field) => String(existingLink[field] || '').trim() !== String(candidateLink[field] || '').trim()
    );
}

interface AuthorityVerificationSectionProps {
    inventory: any;
    onRefresh?: () => void;
    onManageOwners?: () => void;
    canApproveAuthority?: boolean;
    currentUserName?: string;
}

export const AuthorityVerificationSection: React.FC<AuthorityVerificationSectionProps> = ({
    inventory,
    onRefresh,
    onManageOwners,
    canApproveAuthority = true,
    currentUserName = 'Mobile User',
}) => {
    const { theme, isDarkMode } = useTheme();
    const lookupCtx = (useLookup() as any) || {};
    const getLookupValue = lookupCtx.getLookupValue;
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    const inventoryId = inventory?._id ? String(inventory._id) : '';

    const [selectedAuthority, setSelectedAuthority] = useState<'HSVP' | 'GMADA' | 'CHD'>('HSVP');
    const [verificationMode, setVerificationMode] = useState<'fixture' | 'live'>('fixture');
    const [hasExplicitModeSelection, setHasExplicitModeSelection] = useState(false);

    const [linkData, setLinkData] = useState(() => deriveLinkDefaults(inventory, getLookupValue));
    const [existingLink, setExistingLink] = useState<any>(null);
    const [sourceSetting, setSourceSetting] = useState<any>(null);
    const [authorityHistoryRaw, setAuthorityHistoryRaw] = useState<any>(null);
    const [history, setHistory] = useState<any[]>([]);

    const [loading, setLoading] = useState(false);
    const [isSavingLink, setIsSavingLink] = useState(false);
    const [isRunningVerification, setIsRunningVerification] = useState(false);
    const [isSubmittingReview, setIsSubmittingReview] = useState(false);
    const [isApplying, setIsApplying] = useState(false);

    const [activeRun, setActiveRun] = useState<any>(null);
    const [runItem, setRunItem] = useState<any>(null);
    const [quotaCooldownSecs, setQuotaCooldownSecs] = useState(0);
    const [quotaAutoRetry, setQuotaAutoRetry] = useState(false);
    const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({});
    const [showHistoryModal, setShowHistoryModal] = useState(false);

    const handleRunVerificationRef = useRef<((linkOverride?: Partial<typeof linkData>) => Promise<void>) | null>(null);

    const inventoryRef = useRef(inventory);
    inventoryRef.current = inventory;
    const getLookupValueRef = useRef(getLookupValue);
    getLookupValueRef.current = getLookupValue;
    const hasExplicitModeSelectionRef = useRef(hasExplicitModeSelection);
    hasExplicitModeSelectionRef.current = hasExplicitModeSelection;
    const isMountedRef = useRef(true);
    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const loadData = useCallback(async () => {
        if (!inventoryId) return;
        setLoading(true);
        try {
            const [linkRes, histRes, settingRes] = await Promise.all([
                authorityService.getLinks(inventoryId).catch(() => null),
                authorityService.getHistory(inventoryId).catch(() => null),
                authorityService.getSettingByCode(selectedAuthority).catch(() => null),
            ]);
            if (!isMountedRef.current) return;

            const currentInv = inventoryRef.current;
            const lookupFn = getLookupValueRef.current;

            if (linkRes?.success && Array.isArray(linkRes.data)) {
                const found = linkRes.data.find((l: any) => l.authorityCode === selectedAuthority);
                const defaults = deriveLinkDefaults(currentInv, lookupFn);
                if (found) {
                    setExistingLink(found);
                    const isIncomplete = found.matchEligibility === 'INCOMPLETE';
                    setLinkData({
                        propertyId: found.propertyId || (isIncomplete ? defaults.propertyId : ''),
                        sectorNumber: found.sectorNumber || (isIncomplete ? defaults.sectorNumber : ''),
                        phaseCode: found.phaseCode || '',
                        blockCode: found.blockCode || '',
                        fileNumber: found.fileNumber || '',
                        urbanEstate: found.urbanEstate || (isIncomplete ? defaults.urbanEstate : ''),
                        propertyCategory: found.propertyCategory || '',
                        propertyType: found.propertyType || '',
                        targetedPlotId: found.targetedPlotId || '',
                    });
                } else {
                    setExistingLink(null);
                    setLinkData(defaults);
                }
            } else {
                setExistingLink(null);
                setLinkData(deriveLinkDefaults(currentInv, lookupFn));
            }

            if (histRes?.success && histRes?.data) {
                setAuthorityHistoryRaw(histRes.data);
                setHistory(extractSnapshots(histRes.data));
            }

            if (settingRes?.success && settingRes?.data) {
                setSourceSetting(settingRes.data);
                if (!hasExplicitModeSelectionRef.current && settingRes.data.effectivelyActive === true) {
                    setVerificationMode('live');
                }
            }
        } catch (err) {
            console.warn('[AuthorityVerificationSection] Error loading data:', err);
        } finally {
            if (isMountedRef.current) setLoading(false);
        }
    }, [inventoryId, selectedAuthority]);

    useEffect(() => {
        setQuotaAutoRetry(false);
        setQuotaCooldownSecs(0);
        loadData();
    }, [loadData]);

    useEffect(() => {
        const isQuotaBlocked =
            runItem?.status === 'FAILED' &&
            (runItem?.errorDetails?.code === 'PORTAL_AUTHORITY_QUOTA_BLOCKED' ||
                /request quota or interval/i.test(String(runItem?.errorMessage || '')));
        if (!isQuotaBlocked) {
            setQuotaCooldownSecs(0);
            setQuotaAutoRetry(false);
            return;
        }
        const details = runItem.errorDetails?.details || {};
        const computeRemaining = () => {
            if (details.nextAllowedAt) {
                const diff = Math.ceil((new Date(details.nextAllowedAt).getTime() - Date.now()) / 1000);
                if (Number.isFinite(diff)) return Math.max(0, diff);
            }
            if (Number.isFinite(Number(details.retryAfterMs)) && Number(details.retryAfterMs) > 0) {
                return Math.max(0, Math.ceil(Number(details.retryAfterMs) / 1000));
            }
            return 60;
        };

        const initial = computeRemaining();
        setQuotaCooldownSecs(initial);
        if (initial <= 0) return;

        const timer = setInterval(() => {
            setQuotaCooldownSecs((prev) => {
                if (prev <= 1) {
                    clearInterval(timer);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [runItem?._id, runItem?.status, runItem?.errorDetails, runItem?.errorMessage]);

    useEffect(() => {
        const isQuotaBlocked =
            runItem?.status === 'FAILED' &&
            (runItem?.errorDetails?.code === 'PORTAL_AUTHORITY_QUOTA_BLOCKED' ||
                /request quota or interval/i.test(String(runItem?.errorMessage || '')));
        if (
            quotaAutoRetry &&
            quotaCooldownSecs === 0 &&
            !isRunningVerification &&
            isQuotaBlocked &&
            typeof handleRunVerificationRef.current === 'function'
        ) {
            setQuotaAutoRetry(false);
            handleRunVerificationRef.current();
        }
    }, [quotaAutoRetry, quotaCooldownSecs, isRunningVerification, runItem?.status, runItem?.errorDetails, runItem?.errorMessage]);

    const liveData = useMemo(
        () => extractLatestLiveVerification(authorityHistoryRaw, inventory),
        [authorityHistoryRaw, inventory]
    );

    const coreMatches = useMemo(() => {
        if (!liveData?.facts) return [];
        return compareCoreCrmWithAuthority(inventory, liveData.facts, getLookupValue);
    }, [inventory, liveData, getLookupValue]);

    const matchCounts = useMemo(() => {
        const comparable = coreMatches.filter((r) => r.status !== 'NOT_IN_CRM');
        const matched = comparable.filter((r) => r.status === 'MATCHED').length;
        const differs = comparable.filter((r) => r.status === 'DIFFERS').length;
        return { comparable: comparable.length, matched, differs };
    }, [coreMatches]);

    const complianceEntries = useMemo(() => {
        if (!liveData?.facts) return [];
        const f = liveData.facts;
        const rows: Array<{
            key: string;
            label: string;
            icon: keyof typeof Ionicons.glyphMap;
            value: string;
        }> = PRIMARY_COMPLIANCE_FIELDS.map((item) => ({
            ...item,
            value: formatAuthorityFactValue(item.key, f[item.key]),
        }));
        for (const extra of SECONDARY_COMPLIANCE_FIELDS) {
            if (
                unwrapAuthorityValue(f[extra.key]) !== null &&
                !(extra.key === 'formNumber' && unwrapAuthorityValue(f.fileNumber))
            ) {
                rows.push({
                    ...extra,
                    value: formatAuthorityFactValue(extra.key, f[extra.key]),
                });
            }
        }
        return rows;
    }, [liveData]);

    const isIdentityComplete = Boolean(
        linkData.propertyId &&
            linkData.sectorNumber &&
            (selectedAuthority !== 'HSVP' || linkData.urbanEstate)
    );

    const handleSaveLink = async () => {
        if (!inventoryId) return;
        setIsSavingLink(true);
        try {
            const res = await authorityService.saveLink({
                inventoryId,
                authorityCode: selectedAuthority,
                ...linkData,
            });
            if (res?.success) {
                setExistingLink(res.data);
                Alert.alert('Saved', `Identity link saved for ${selectedAuthority}.`);
            } else {
                Alert.alert('Error', res?.message || 'Failed to save identity link.');
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed to save identity link.');
        } finally {
            setIsSavingLink(false);
        }
    };

    const handleRunVerification = async (linkOverride?: Partial<typeof linkData>) => {
        if (!inventoryId) return;
        const effectiveLinkData = linkOverride ? { ...linkData, ...linkOverride } : linkData;
        if (linkOverride) setLinkData(effectiveLinkData);

        setQuotaAutoRetry(false);
        setQuotaCooldownSecs(0);
        setIsRunningVerification(true);
        try {
            const isLive = verificationMode === 'live';
            const isFixture = !isLive;

            if (doesLinkNeedPersistence(existingLink, effectiveLinkData)) {
                const saveRes = await authorityService.saveLink({
                    inventoryId,
                    authorityCode: selectedAuthority,
                    ...effectiveLinkData,
                });
                if (saveRes && saveRes.success === false) {
                    Alert.alert('Error', saveRes.message || 'Failed to save identity mapping before verification.');
                    setIsRunningVerification(false);
                    return;
                }
                if (saveRes?.success && saveRes?.data) setExistingLink(saveRes.data);
            }

            const createRes = await authorityService.createRun({
                authorityCode: selectedAuthority,
                runMode: 'SINGLE',
                inventoryIds: [inventoryId],
                isFixtureMode: isFixture,
            });
            if (!createRes?.success || !createRes?.data?._id) {
                Alert.alert('Error', createRes?.message || 'Failed to initialize verification run.');
                setIsRunningVerification(false);
                return;
            }

            const runId = createRes.data._id;
            setActiveRun(createRes.data);

            await authorityService.processRun(runId, { isFixtureMode: isFixture, batchSize: 1 });
            const detailRes = await authorityService.getRunById(runId);

            if (detailRes?.success && detailRes.data?.items?.length > 0) {
                const item = detailRes.data.items[0];
                setRunItem(item);
                if (Array.isArray(item.proposedChanges)) {
                    const initialSelect: Record<string, boolean> = {};
                    item.proposedChanges.forEach((pc: any) => {
                        initialSelect[pc.field] = true;
                    });
                    setSelectedFields(initialSelect);
                }

                if (item.status === 'SUCCEEDED') {
                    Alert.alert(
                        'Verification Complete',
                        isLive
                            ? 'Live authority verification completed successfully.'
                            : 'Demonstration verification completed successfully.'
                    );
                } else if (item.status === 'AMBIGUOUS') {
                    Alert.alert(
                        'Multiple Records Found',
                        item.errorMessage || 'Multiple matching records found. Select the matching plot below.'
                    );
                } else if (item.status === 'NO_MATCH') {
                    Alert.alert(
                        'No Match Found',
                        item.errorMessage ||
                            (isLive
                                ? 'No matching live authority record found.'
                                : 'No matching authority record found in demonstration fixtures.')
                    );
                } else {
                    Alert.alert('Verification Status', item.errorMessage || `Status: ${item.status}`);
                }
            }

            await loadData();
            onRefresh?.();
        } catch (err: any) {
            Alert.alert('Verification Failed', err?.response?.data?.message || 'Verification execution failed.');
        } finally {
            setIsRunningVerification(false);
        }
    };
    handleRunVerificationRef.current = handleRunVerification;

    const handleSubmitReview = async (decision: 'APPROVE' | 'REJECT') => {
        if (!runItem?._id) return;
        setIsSubmittingReview(true);
        try {
            const approvedList = Object.keys(selectedFields).filter((f) => selectedFields[f]);
            const finalDecision =
                decision === 'APPROVE'
                    ? approvedList.length === (runItem.proposedChanges?.length || 0)
                        ? 'APPROVED'
                        : 'PARTIAL'
                    : 'REJECTED';
            const res = await authorityService.submitReview(runItem._id, {
                decision: finalDecision,
                approvedFields: approvedList,
                notes: `Reviewed via Mobile CRM by ${currentUserName}`,
            });
            if (res?.success) {
                setRunItem(res.data);
                Alert.alert('Review Submitted', `Review recorded as ${res.data.reviewerDecision}.`);
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed to submit review.');
        } finally {
            setIsSubmittingReview(false);
        }
    };

    const handleApplyChanges = async () => {
        if (!runItem?._id) return;
        if (!canApproveAuthority) {
            Alert.alert('Permission Denied', 'Requires "approveAuthorityChanges" approval right.');
            return;
        }
        const isSyntheticRecord = Boolean(
            runItem.isSynthetic ||
                runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                activeRun?.isFixtureMode ||
                activeRun?.provenance === 'SYNTHETIC_FIXTURE'
        );
        if (isSyntheticRecord) {
            Alert.alert('Blocked', 'Synthetic demonstration data is prohibited from modifying CRM Inventory.');
            return;
        }
        setIsApplying(true);
        try {
            const res = await authorityService.applyApprovedChanges(runItem._id);
            if (res?.success) {
                setRunItem((prev: any) => ({ ...prev, applied: true, appliedAt: new Date() }));
                Alert.alert('Applied', 'Approved authority data applied to CRM Inventory.');
                onRefresh?.();
                await loadData();
            } else {
                Alert.alert('Error', res?.message || 'Failed to apply approved changes.');
            }
        } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed to apply changes.');
        } finally {
            setIsApplying(false);
        }
    };

    if (!inventoryId) {
        return (
            <DetailCard>
                <DetailSectionHeader title="Authority Verification" icon="shield-checkmark-outline" color="#4F46E5" />
                <DetailEmptyBox
                    icon="business-outline"
                    message="Link an inventory unit to run HSVP / GMADA / Chandigarh Estate Office authority verification."
                />
            </DetailCard>
        );
    }

    const verifiedFacts = inventory?.authorityVerification || {};
    const primaryOwner = Array.isArray(inventory?.owners) && inventory.owners.length > 0 ? inventory.owners[0] : null;
    const ownerDisplayName = primaryOwner
        ? [primaryOwner.name, primaryOwner.surname].filter(Boolean).join(' ')
        : inventory?.ownerName || '';
    const ownerPhone = primaryOwner?.phones?.[0]?.number || primaryOwner?.mobile || inventory?.ownerPhone || '';

    const isLive = verificationMode === 'live';
    const isLiveActive = Boolean(sourceSetting?.effectivelyActive === true);
    const verifyDisabled = isRunningVerification || !isIdentityComplete || (isLive && !isLiveActive);

    return (
        <>
            {/* Card 1: Government Verified Legal & Compliance Facts */}
            <DetailCard>
                <DetailSectionHeader
                    title="Verified Legal & Compliance"
                    icon="shield-checkmark-outline"
                    color={liveData ? '#16A34A' : '#64748B'}
                    rightElement={
                        <View
                            style={[
                                styles.statusPill,
                                {
                                    backgroundColor: liveData
                                        ? 'rgba(22, 163, 74, 0.14)'
                                        : 'rgba(100, 116, 139, 0.14)',
                                },
                            ]}
                        >
                            <Text
                                style={[
                                    styles.statusPillText,
                                    { color: liveData ? '#15803D' : '#64748B' },
                                ]}
                            >
                                {liveData
                                    ? `${liveData.authorityCode} · ${liveData.isAppliedToInventory ? 'Applied' : 'Saved'}`
                                    : 'Not Synced'}
                            </Text>
                        </View>
                    }
                />

                {!liveData ? (
                    <View
                        style={[
                            styles.dashedNotice,
                            {
                                backgroundColor: isDark ? 'rgba(148,163,184,0.06)' : '#F8FAFC',
                                borderColor: theme.border,
                            },
                        ]}
                    >
                        <Text style={[styles.noticeText, { color: theme.textSecondary }]}>
                            No live government portal verification saved yet. Use the verification workspace below to fetch and save official compliance facts permanently in CRM.
                        </Text>
                    </View>
                ) : (
                    <>
                        <View
                            style={[
                                styles.syncBanner,
                                {
                                    backgroundColor: isDark ? 'rgba(2,132,199,0.12)' : 'rgba(2,132,199,0.06)',
                                    borderColor: 'rgba(2,132,199,0.22)',
                                },
                            ]}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                <Ionicons name="time-outline" size={14} color="#0284C7" />
                                <Text style={[styles.syncText, { color: theme.text }]} numberOfLines={1}>
                                    Last Synced: {formatSyncTimestamp(liveData.lastSyncedAt)}
                                </Text>
                            </View>
                            {liveData.sourceReferenceUrl && /^https?:\/\//i.test(liveData.sourceReferenceUrl) ? (
                                <TouchableOpacity
                                    onPress={() => Linking.openURL(liveData.sourceReferenceUrl).catch(() => {})}
                                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                                >
                                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0284C7' }}>Portal</Text>
                                    <Ionicons name="open-outline" size={12} color="#0284C7" />
                                </TouchableOpacity>
                            ) : null}
                        </View>

                        {complianceEntries.map((item, idx) => {
                            const toneColor = getComplianceToneColor(item.key, item.value, theme.text);
                            return (
                                <View
                                    key={item.key}
                                    style={[
                                        styles.mobileRow,
                                        idx < complianceEntries.length - 1 && {
                                            borderBottomWidth: 1,
                                            borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
                                        },
                                    ]}
                                >
                                    <View style={styles.mobileLabelGroup}>
                                        <View style={[styles.mobileIconBadge, { backgroundColor: `${toneColor}16` }]}>
                                            <Ionicons name={item.icon} size={13} color={toneColor} />
                                        </View>
                                        <Text style={[styles.mobileLabel, { color: theme.textSecondary }]}>
                                            {item.label}
                                        </Text>
                                    </View>
                                    <Text style={[styles.mobileValue, { color: toneColor }]} numberOfLines={2}>
                                        {item.value}
                                    </Text>
                                </View>
                            );
                        })}

                        {coreMatches.length > 0 ? (
                            <View style={[styles.subBlock, { borderColor: theme.border }]}>
                                <View style={styles.subBlockHeader}>
                                    <Text style={[styles.subCaption, { color: theme.textSecondary }]}>
                                        CRM CORE FIELD MATCH
                                    </Text>
                                    {matchCounts.comparable > 0 ? (
                                        <View
                                            style={[
                                                styles.statusPill,
                                                {
                                                    backgroundColor:
                                                        matchCounts.differs > 0
                                                            ? 'rgba(217,119,6,0.14)'
                                                            : 'rgba(22,163,74,0.12)',
                                                },
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.statusPillText,
                                                    {
                                                        color:
                                                            matchCounts.differs > 0 ? '#B45309' : '#15803D',
                                                    },
                                                ]}
                                            >
                                                {matchCounts.differs > 0
                                                    ? `${matchCounts.matched}/${matchCounts.comparable} Matched · ${matchCounts.differs} Differs`
                                                    : `${matchCounts.matched}/${matchCounts.comparable} Matched`}
                                            </Text>
                                        </View>
                                    ) : null}
                                </View>

                                {coreMatches.map((row, idx) => {
                                    const badgeBg =
                                        row.status === 'MATCHED'
                                            ? 'rgba(22,163,74,0.12)'
                                            : row.status === 'DIFFERS'
                                            ? 'rgba(217,119,6,0.14)'
                                            : 'rgba(148,163,184,0.14)';
                                    const badgeColor =
                                        row.status === 'MATCHED'
                                            ? '#15803D'
                                            : row.status === 'DIFFERS'
                                            ? '#B45309'
                                            : '#64748B';
                                    const badgeLabel =
                                        row.status === 'MATCHED'
                                            ? 'Matched'
                                            : row.status === 'DIFFERS'
                                            ? 'Differs'
                                            : 'Not in CRM';

                                    return (
                                        <View
                                            key={row.key || idx}
                                            style={[
                                                styles.matchCompareRow,
                                                idx < coreMatches.length - 1 && {
                                                    borderBottomWidth: 1,
                                                    borderBottomColor: theme.border,
                                                },
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.matchFieldTitle, { color: theme.text }]}>
                                                    {row.label}
                                                </Text>
                                                <Text style={[styles.matchFieldSub, { color: theme.textSecondary }]}>
                                                    CRM: {row.crmValue || '—'} · Portal: {row.authorityValue}
                                                </Text>
                                            </View>
                                            <View style={[styles.statusPill, { backgroundColor: badgeBg }]}>
                                                <Text style={[styles.statusPillText, { color: badgeColor }]}>
                                                    {badgeLabel}
                                                </Text>
                                            </View>
                                        </View>
                                    );
                                })}
                            </View>
                        ) : null}

                        {liveData.isProvisional && liveData.disclaimer ? (
                            <View style={styles.provisionalBanner}>
                                <Text style={styles.provisionalText}>
                                    Provisional Note: {liveData.disclaimer}
                                </Text>
                            </View>
                        ) : null}

                        <View
                            style={[
                                styles.ownerAlignCard,
                                {
                                    backgroundColor: ownerDisplayName
                                        ? 'rgba(22,163,74,0.06)'
                                        : 'rgba(217,119,6,0.06)',
                                    borderColor: ownerDisplayName
                                        ? 'rgba(22,163,74,0.25)'
                                        : 'rgba(217,119,6,0.25)',
                                },
                            ]}
                        >
                            <View style={styles.subBlockHeader}>
                                <Text style={[styles.subCaption, { color: theme.text }]}>CRM OWNER ALIGNMENT</Text>
                                <Text
                                    style={{
                                        fontSize: 11,
                                        fontWeight: '800',
                                        color: ownerDisplayName ? '#15803D' : '#B45309',
                                    }}
                                >
                                    {ownerDisplayName
                                        ? `${ownerDisplayName}${ownerPhone ? ` · ${ownerPhone}` : ''}`
                                        : 'No Owner Linked'}
                                </Text>
                            </View>
                            {onManageOwners ? (
                                <TouchableOpacity onPress={onManageOwners} style={styles.alignOwnerBtn}>
                                    <Ionicons name="people-outline" size={14} color="#FFFFFF" />
                                    <Text style={styles.alignOwnerBtnText}>Manage / Link Owners</Text>
                                </TouchableOpacity>
                            ) : null}
                        </View>

                        {liveData.snapshotContentHash ? (
                            <Text style={[styles.hashFooter, { color: theme.textLight }]}>
                                SHA-256: {liveData.snapshotContentHash.slice(0, 16)}...
                            </Text>
                        ) : null}
                    </>
                )}
            </DetailCard>

            {/* Card 2: Government Authority Verification Workspace */}
            <DetailCard>
                <DetailSectionHeader
                    title="Authority Verification"
                    icon="business-outline"
                    color="#4F46E5"
                    rightElement={
                        history.length > 0 ? (
                            <TouchableOpacity
                                onPress={() => setShowHistoryModal(true)}
                                style={[styles.historyPillBtn, { borderColor: theme.border }]}
                            >
                                <Ionicons name="time-outline" size={13} color={theme.text} />
                                <Text style={[styles.historyPillText, { color: theme.text }]}>
                                    History ({history.length})
                                </Text>
                            </TouchableOpacity>
                        ) : undefined
                    }
                />

                {loading ? (
                    <ActivityIndicator size="small" color="#4F46E5" style={{ marginVertical: 14 }} />
                ) : (
                    <>
                        {/* Mode Switcher */}
                        <View style={styles.modeRow}>
                            <TouchableOpacity
                                onPress={() => {
                                    setHasExplicitModeSelection(true);
                                    setVerificationMode('fixture');
                                }}
                                style={[
                                    styles.modeBtn,
                                    {
                                        borderColor: verificationMode === 'fixture' ? '#EA580C' : theme.border,
                                        backgroundColor:
                                            verificationMode === 'fixture'
                                                ? 'rgba(234,88,12,0.12)'
                                                : 'transparent',
                                    },
                                ]}
                            >
                                <Ionicons
                                    name="flask-outline"
                                    size={14}
                                    color={verificationMode === 'fixture' ? '#EA580C' : theme.textSecondary}
                                />
                                <Text
                                    style={[
                                        styles.modeBtnText,
                                        {
                                            color:
                                                verificationMode === 'fixture' ? '#EA580C' : theme.textSecondary,
                                        },
                                    ]}
                                >
                                    Demo Mode
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                onPress={() => {
                                    setHasExplicitModeSelection(true);
                                    setVerificationMode('live');
                                }}
                                style={[
                                    styles.modeBtn,
                                    {
                                        borderColor: verificationMode === 'live' ? '#4F46E5' : theme.border,
                                        backgroundColor:
                                            verificationMode === 'live'
                                                ? 'rgba(79,70,229,0.12)'
                                                : 'transparent',
                                    },
                                ]}
                            >
                                <Ionicons
                                    name="radio-outline"
                                    size={14}
                                    color={verificationMode === 'live' ? '#4F46E5' : theme.textSecondary}
                                />
                                <Text
                                    style={[
                                        styles.modeBtnText,
                                        {
                                            color:
                                                verificationMode === 'live' ? '#4F46E5' : theme.textSecondary,
                                        },
                                    ]}
                                >
                                    Live Portal
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {/* Status Banner */}
                        {verificationMode === 'fixture' ? (
                            <View style={styles.warnBanner}>
                                <Ionicons name="warning-outline" size={15} color="#EA580C" />
                                <Text style={[styles.bannerText, { color: theme.text }]}>
                                    Demonstration Fixture Mode: Simulated data for operational verification only; cannot overwrite live CRM inventory.
                                </Text>
                            </View>
                        ) : !isLiveActive ? (
                            <View style={styles.errorBanner}>
                                <Ionicons name="ban-outline" size={15} color="#EF4444" />
                                <Text style={[styles.bannerText, { color: theme.text }]}>
                                    Live portal access inactive for {selectedAuthority} (Permission: {sourceSetting?.permissionStatus || 'NOT_OBTAINED'}, Review: {sourceSetting?.reviewStatus || 'NOT_REQUESTED'}).
                                </Text>
                            </View>
                        ) : selectedAuthority === 'GMADA' ? (
                            <View style={styles.infoBanner}>
                                <Ionicons name="lock-closed-outline" size={15} color="#0284C7" />
                                <Text style={[styles.bannerText, { color: theme.text }]}>
                                    GMADA IPMS connected — ledger queries require citizen allotment credentials.
                                </Text>
                            </View>
                        ) : (
                            <View style={styles.successBanner}>
                                <Ionicons name="checkmark-circle-outline" size={15} color="#16A34A" />
                                <Text style={[styles.bannerText, { color: theme.text }]}>
                                    Live authorized read-only verification enabled for {selectedAuthority}.
                                </Text>
                            </View>
                        )}

                        {/* Authority Selector Pills */}
                        <View
                            style={[
                                styles.authTabsWrap,
                                { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9' },
                            ]}
                        >
                            {AUTHORITIES.map((auth) => {
                                const selected = selectedAuthority === auth.code;
                                return (
                                    <TouchableOpacity
                                        key={auth.code}
                                        onPress={() => setSelectedAuthority(auth.code as any)}
                                        style={[
                                            styles.authTabBtn,
                                            selected && {
                                                backgroundColor: theme.card,
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.authTabText,
                                                { color: selected ? auth.color : theme.textSecondary },
                                            ]}
                                        >
                                            {auth.code}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* Summary Status Rows */}
                        <DetailInfoRow
                            label="Status"
                            value={verifiedFacts.lastVerifiedAt ? 'VERIFIED' : 'UNVERIFIED'}
                            icon="checkmark-circle-outline"
                            iconColor={verifiedFacts.lastVerifiedAt ? '#16A34A' : '#64748B'}
                        />
                        <DetailInfoRow
                            label="Link Eligibility"
                            value={existingLink?.matchEligibility || 'NOT CONFIGURED'}
                            icon="link-outline"
                            iconColor="#2563EB"
                        />
                        <DetailInfoRow
                            label="Last Verified"
                            value={
                                verifiedFacts.lastVerifiedAt
                                    ? new Date(verifiedFacts.lastVerifiedAt).toLocaleDateString('en-IN')
                                    : 'Never'
                            }
                            icon="calendar-outline"
                            iconColor="#8B5CF6"
                        />

                        {/* Identity Mapping Form */}
                        <View style={styles.formSection}>
                            <Text style={[styles.formSectionTitle, { color: theme.text }]}>
                                Identity Mapping ({selectedAuthority})
                            </Text>

                            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                                Property / Plot ID *
                            </Text>
                            <TextInput
                                value={linkData.propertyId}
                                onChangeText={(v) =>
                                    setLinkData((prev) => ({
                                        ...prev,
                                        propertyId: v,
                                        propertyCategory: '',
                                        propertyType: '',
                                        targetedPlotId: '',
                                    }))
                                }
                                placeholder="e.g. 101 or P-14"
                                placeholderTextColor={theme.textLight}
                                style={[
                                    styles.textInput,
                                    {
                                        color: theme.text,
                                        borderColor: theme.border,
                                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                    },
                                ]}
                            />

                            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                                Sector Number *
                            </Text>
                            <TextInput
                                value={linkData.sectorNumber}
                                onChangeText={(v) =>
                                    setLinkData((prev) => ({
                                        ...prev,
                                        sectorNumber: v,
                                        propertyCategory: '',
                                        propertyType: '',
                                        targetedPlotId: '',
                                    }))
                                }
                                placeholder="e.g. 14"
                                placeholderTextColor={theme.textLight}
                                style={[
                                    styles.textInput,
                                    {
                                        color: theme.text,
                                        borderColor: theme.border,
                                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                    },
                                ]}
                            />

                            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                                Phase / Urban Estate {selectedAuthority === 'HSVP' ? '*' : ''}
                            </Text>
                            <TextInput
                                value={linkData.urbanEstate || linkData.phaseCode}
                                onChangeText={(v) =>
                                    setLinkData((prev) => ({
                                        ...prev,
                                        urbanEstate: v,
                                        phaseCode: selectedAuthority === 'HSVP' ? '' : v,
                                        propertyCategory: '',
                                        propertyType: '',
                                        targetedPlotId: '',
                                    }))
                                }
                                placeholder="e.g. PANCHKULA"
                                placeholderTextColor={theme.textLight}
                                style={[
                                    styles.textInput,
                                    {
                                        color: theme.text,
                                        borderColor: theme.border,
                                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                    },
                                ]}
                            />

                            {!isIdentityComplete ? (
                                <Text style={styles.incompleteWarn}>
                                    Plot/Property ID, Sector{selectedAuthority === 'HSVP' ? ', and Urban Estate' : ''} are required to run verification.
                                </Text>
                            ) : null}

                            <View style={styles.actionRow}>
                                <TouchableOpacity
                                    onPress={handleSaveLink}
                                    disabled={isSavingLink}
                                    style={[styles.secondaryBtn, { borderColor: theme.border }]}
                                >
                                    <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                                        {isSavingLink ? 'Saving...' : 'Save Link'}
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    onPress={() => handleRunVerification()}
                                    disabled={verifyDisabled}
                                    style={[
                                        styles.primaryBtn,
                                        {
                                            backgroundColor: verifyDisabled
                                                ? '#94A3B8'
                                                : isLive
                                                ? '#0284C7'
                                                : '#4F46E5',
                                        },
                                    ]}
                                >
                                    {isRunningVerification ? (
                                        <ActivityIndicator size="small" color="#FFFFFF" />
                                    ) : (
                                        <Ionicons
                                            name={isLive ? 'radio-outline' : 'play'}
                                            size={15}
                                            color="#FFFFFF"
                                        />
                                    )}
                                    <Text style={styles.primaryBtnText}>
                                        {isRunningVerification
                                            ? 'Verifying...'
                                            : isLive
                                            ? 'Verify Record (Live)'
                                            : 'Verify Record (Demo)'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>

                        {/* Run Results & Proposed Changes */}
                        {runItem ? (
                            <View style={[styles.runResultsBox, { borderColor: theme.border }]}>
                                <View style={styles.subBlockHeader}>
                                    <Text style={[styles.formSectionTitle, { color: theme.text }]}>
                                        Proposed Changes
                                    </Text>
                                    <View
                                        style={[
                                            styles.statusPill,
                                            {
                                                backgroundColor:
                                                    runItem.isSynthetic ||
                                                    runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                                    runItem.provenance === 'DEMONSTRATION'
                                                        ? 'rgba(234,88,12,0.12)'
                                                        : 'rgba(217,119,6,0.14)',
                                            },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.statusPillText,
                                                {
                                                    color:
                                                        runItem.isSynthetic ||
                                                        runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                                        runItem.provenance === 'DEMONSTRATION'
                                                            ? '#EA580C'
                                                            : '#D97706',
                                                },
                                            ]}
                                        >
                                            {runItem.isSynthetic ||
                                            runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                            runItem.provenance === 'DEMONSTRATION'
                                                ? 'DEMO FIXTURE'
                                                : 'LIVE · REVIEW'}
                                        </Text>
                                    </View>
                                </View>

                                <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                                    Match: {runItem.matchStatus || '—'} · Review: {runItem.reviewerDecision || 'PENDING'}
                                </Text>

                                {runItem.status !== 'SUCCEEDED' ? (
                                    <View style={styles.ambiguousBox}>
                                        <Text style={[styles.ambiguousTitle, { color: runItem.status === 'AMBIGUOUS' ? '#D97706' : '#EF4444' }]}>
                                            {runItem.status === 'AMBIGUOUS'
                                                ? 'Multiple Records Found — Select Property'
                                                : `Verification ${runItem.status}`}
                                        </Text>
                                        <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                                            {runItem.errorMessage || `Status: ${runItem.status}`}
                                        </Text>
                                        {runItem.status === 'FAILED' &&
                                        (runItem.errorDetails?.code === 'PORTAL_AUTHORITY_QUOTA_BLOCKED' ||
                                            /request quota or interval/i.test(String(runItem.errorMessage || ''))) &&
                                        (() => {
                                            const qDetails = runItem.errorDetails?.details || {};
                                            const qReason = qDetails.reason || '';
                                            const isShortCooldown =
                                                !qReason ||
                                                qReason === 'MINIMUM_INTERVAL_VIOLATED' ||
                                                qReason === 'PER_MINUTE_LIMIT_EXCEEDED';
                                            const canRetryNow = !isRunningVerification && (!isShortCooldown || quotaCooldownSecs === 0);
                                            return (
                                                <View style={styles.quotaCooldownBox}>
                                                    <Text style={[styles.quotaCooldownText, { color: theme.text }]}>
                                                        {quotaCooldownSecs > 0
                                                            ? `Cooldown active: retry in ${quotaCooldownSecs}s`
                                                            : 'Portal cooldown complete — ready to verify'}
                                                    </Text>
                                                    <View style={styles.quotaActionRow}>
                                                        {isShortCooldown && quotaCooldownSecs > 0 ? (
                                                            <TouchableOpacity
                                                                onPress={() => setQuotaAutoRetry((prev) => !prev)}
                                                                style={[
                                                                    styles.quotaAutoBtn,
                                                                    quotaAutoRetry && { backgroundColor: '#D97706' },
                                                                ]}
                                                            >
                                                                <Text
                                                                    style={[
                                                                        styles.quotaAutoBtnText,
                                                                        quotaAutoRetry && { color: '#FFFFFF' },
                                                                    ]}
                                                                >
                                                                    {quotaAutoRetry
                                                                        ? `Auto-Retry Armed (${quotaCooldownSecs}s) · Cancel`
                                                                        : `Auto-Retry in ${quotaCooldownSecs}s`}
                                                                </Text>
                                                            </TouchableOpacity>
                                                        ) : null}
                                                        <TouchableOpacity
                                                            disabled={!canRetryNow}
                                                            onPress={() => handleRunVerification()}
                                                            style={[
                                                                styles.quotaRetryBtn,
                                                                { backgroundColor: canRetryNow ? '#0284C7' : '#94A3B8' },
                                                            ]}
                                                        >
                                                            <Text style={styles.quotaRetryBtnText}>
                                                                {quotaCooldownSecs > 0 && isShortCooldown
                                                                    ? `Wait ${quotaCooldownSecs}s`
                                                                    : 'Retry Verification'}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    </View>
                                                </View>
                                            );
                                        })()}
                                        {runItem.status === 'AMBIGUOUS' &&
                                        Array.isArray(runItem.ambiguousCandidates) &&
                                        runItem.ambiguousCandidates.length > 0 ? (
                                            <View style={{ gap: 8, marginTop: 8 }}>
                                                {runItem.ambiguousCandidates.map((cand: any, idx: number) => (
                                                    <View
                                                        key={cand.targetedPlotId || idx}
                                                        style={[styles.candidateCard, { borderColor: theme.border }]}
                                                    >
                                                        <View style={{ flex: 1 }}>
                                                            <Text style={[styles.candidateTitle, { color: theme.text }]}>
                                                                {[cand.propertyCategory, cand.propertyType]
                                                                    .filter(Boolean)
                                                                    .join(' · ') || `Plot ${cand.propertyId || idx + 1}`}
                                                            </Text>
                                                            <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                                                                {cand.urbanEstate || cand.estateOffice || selectedAuthority} · Sec{' '}
                                                                {cand.sectorNumber || linkData.sectorNumber} · Plot{' '}
                                                                {cand.propertyId || linkData.propertyId}
                                                            </Text>
                                                        </View>
                                                        <TouchableOpacity
                                                            disabled={isRunningVerification}
                                                            onPress={() =>
                                                                handleRunVerification({
                                                                    propertyCategory: cand.propertyCategory || '',
                                                                    propertyType: cand.propertyType || '',
                                                                    targetedPlotId: cand.targetedPlotId || '',
                                                                })
                                                            }
                                                            style={styles.selectCandidateBtn}
                                                        >
                                                            <Text style={styles.selectCandidateText}>Select</Text>
                                                        </TouchableOpacity>
                                                    </View>
                                                ))}
                                            </View>
                                        ) : null}
                                    </View>
                                ) : !runItem.proposedChanges || runItem.proposedChanges.length === 0 ? (
                                    <Text style={[styles.metaLine, { color: theme.textSecondary, marginTop: 8 }]}>
                                        No discrepancies found between CRM records and retrieved authority facts.
                                    </Text>
                                ) : (
                                    <View style={{ gap: 8, marginTop: 8 }}>
                                        {runItem.proposedChanges.map((pc: any) => {
                                            const checked = Boolean(selectedFields[pc.field]);
                                            const label = getAuthorityFieldLabel(pc.field);
                                            const hasCurrent =
                                                pc.currentValue !== null &&
                                                pc.currentValue !== undefined &&
                                                pc.currentValue !== '';
                                            const coreMatch = !hasCurrent
                                                ? getCoreComparisonForField(
                                                      pc.field,
                                                      inventory,
                                                      pc.proposedValue,
                                                      getLookupValue
                                                  )
                                                : null;

                                            return (
                                                <TouchableOpacity
                                                    key={pc.field}
                                                    disabled={runItem.reviewerDecision !== 'PENDING'}
                                                    onPress={() =>
                                                        setSelectedFields((prev) => ({
                                                            ...prev,
                                                            [pc.field]: !prev[pc.field],
                                                        }))
                                                    }
                                                    style={[styles.changeRow, { borderColor: theme.border }]}
                                                >
                                                    <Ionicons
                                                        name={checked ? 'checkbox' : 'square-outline'}
                                                        size={20}
                                                        color={checked ? '#4F46E5' : theme.textLight}
                                                    />
                                                    <View style={{ flex: 1 }}>
                                                        <View style={styles.subBlockHeader}>
                                                            <Text style={[styles.changeFieldTitle, { color: theme.text }]}>
                                                                {label}
                                                            </Text>
                                                            <Text
                                                                style={{
                                                                    fontSize: 10,
                                                                    fontWeight: '800',
                                                                    color: pc.changeType === 'NEW' ? '#0284C7' : '#EA580C',
                                                                }}
                                                            >
                                                                {pc.changeType}
                                                            </Text>
                                                        </View>
                                                        <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                                                            CRM:{' '}
                                                            {hasCurrent
                                                                ? String(pc.currentValue)
                                                                : coreMatch?.crmValue || '—'}
                                                        </Text>
                                                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#16A34A' }}>
                                                            Authority: {String(pc.proposedValue ?? '—')}
                                                        </Text>
                                                    </View>
                                                </TouchableOpacity>
                                            );
                                        })}

                                        {runItem.reviewerDecision === 'PENDING' ? (
                                            <View style={styles.actionRow}>
                                                <TouchableOpacity
                                                    disabled={isSubmittingReview}
                                                    onPress={() => handleSubmitReview('REJECT')}
                                                    style={[styles.secondaryBtn, { borderColor: '#EF4444' }]}
                                                >
                                                    <Text style={[styles.secondaryBtnText, { color: '#EF4444' }]}>
                                                        Reject All
                                                    </Text>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    disabled={isSubmittingReview}
                                                    onPress={() => handleSubmitReview('APPROVE')}
                                                    style={[styles.primaryBtn, { backgroundColor: '#16A34A' }]}
                                                >
                                                    <Text style={styles.primaryBtnText}>Approve Selected</Text>
                                                </TouchableOpacity>
                                            </View>
                                        ) : null}

                                        {['APPROVED', 'PARTIAL'].includes(runItem.reviewerDecision) && !runItem.applied ? (
                                            <TouchableOpacity
                                                disabled={
                                                    isApplying ||
                                                    !canApproveAuthority ||
                                                    Boolean(
                                                        runItem.isSynthetic ||
                                                            runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                                            activeRun?.isFixtureMode ||
                                                            activeRun?.provenance === 'SYNTHETIC_FIXTURE' ||
                                                            sourceSetting?.accessMode === 'PUBLIC_READ_ONLY'
                                                    )
                                                }
                                                onPress={handleApplyChanges}
                                                style={[
                                                    styles.applyBtn,
                                                    {
                                                        backgroundColor:
                                                            runItem.isSynthetic ||
                                                            runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                                            activeRun?.isFixtureMode ||
                                                            activeRun?.provenance === 'SYNTHETIC_FIXTURE' ||
                                                            sourceSetting?.accessMode === 'PUBLIC_READ_ONLY' ||
                                                            !canApproveAuthority
                                                                ? '#94A3B8'
                                                                : '#4F46E5',
                                                    },
                                                ]}
                                            >
                                                <Text style={styles.primaryBtnText}>
                                                    {runItem.isSynthetic ||
                                                    runItem.provenance === 'SYNTHETIC_FIXTURE' ||
                                                    activeRun?.isFixtureMode ||
                                                    activeRun?.provenance === 'SYNTHETIC_FIXTURE'
                                                        ? 'Apply Blocked (Demo Data)'
                                                        : sourceSetting?.accessMode === 'PUBLIC_READ_ONLY'
                                                        ? 'Apply Blocked (Read-Only Mode)'
                                                        : isApplying
                                                        ? 'Applying...'
                                                        : 'Apply Approved Changes to CRM'}
                                                </Text>
                                            </TouchableOpacity>
                                        ) : null}

                                        {runItem.applied ? (
                                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#16A34A', marginTop: 4 }}>
                                                ✓ Changes Applied to CRM
                                            </Text>
                                        ) : null}
                                    </View>
                                )}
                            </View>
                        ) : null}
                    </>
                )}
            </DetailCard>

            {/* Verification & Snapshot History Modal */}
            <Modal visible={showHistoryModal} transparent animationType="slide" onRequestClose={() => setShowHistoryModal(false)}>
                <View style={styles.modalBackdrop}>
                    <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>
                                Verification History
                            </Text>
                            <TouchableOpacity onPress={() => setShowHistoryModal(false)}>
                                <Ionicons name="close" size={22} color={theme.text} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
                            {history.length === 0 ? (
                                <Text style={[styles.metaLine, { color: theme.textSecondary, textAlign: 'center' }]}>
                                    No historical snapshots found.
                                </Text>
                            ) : (
                                history.map((snap, idx) => {
                                    const demo =
                                        snap.isSynthetic ||
                                        snap.provenance === 'SYNTHETIC_FIXTURE' ||
                                        snap.provenance === 'DEMONSTRATION';
                                    return (
                                        <View
                                            key={snap._id || idx}
                                            style={[styles.snapshotCard, { borderColor: theme.border }]}
                                        >
                                            <View style={styles.subBlockHeader}>
                                                <Text style={{ fontSize: 13, fontWeight: '800', color: '#4F46E5' }}>
                                                    {snap.authorityCode} Snapshot
                                                </Text>
                                                <View
                                                    style={[
                                                        styles.statusPill,
                                                        {
                                                            backgroundColor: demo
                                                                ? 'rgba(234,88,12,0.12)'
                                                                : 'rgba(22,163,74,0.12)',
                                                        },
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.statusPillText,
                                                            { color: demo ? '#EA580C' : '#16A34A' },
                                                        ]}
                                                    >
                                                        {demo ? 'DEMO' : 'LIVE'}
                                                    </Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
                                                {formatSyncTimestamp(snap.observedAt || snap.createdAt)}
                                            </Text>
                                            <Text style={[styles.metaLine, { color: theme.text }]}>
                                                Status: {snap.matchStatus || snap.status || 'MATCHED'} · Quality:{' '}
                                                {snap.dataQualityStatus || 'COMPLETE'} · Sealed:{' '}
                                                {snap.isSealed ? 'Yes' : 'No'}
                                            </Text>
                                            {snap.contentHash ? (
                                                <Text style={[styles.hashFooter, { color: theme.textLight }]}>
                                                    SHA-256: {snap.contentHash}
                                                </Text>
                                            ) : null}
                                        </View>
                                    );
                                })
                            )}
                        </ScrollView>
                    </View>
                </View>
            </Modal>
        </>
    );
};

const styles = StyleSheet.create({
    statusPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
    },
    statusPillText: {
        fontSize: 10.5,
        fontWeight: '800',
    },
    dashedNotice: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
    },
    noticeText: {
        fontSize: 12.5,
        lineHeight: 18,
    },
    syncBanner: {
        paddingHorizontal: 11,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
        gap: 8,
    },
    syncText: {
        fontSize: 12,
        fontWeight: '700',
    },
    mobileRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
        gap: 12,
    },
    mobileLabelGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
    },
    mobileIconBadge: {
        width: 24,
        height: 24,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
    },
    mobileLabel: {
        fontSize: 13,
        fontWeight: '600',
    },
    mobileValue: {
        fontSize: 13.5,
        fontWeight: '700',
        textAlign: 'right',
        flex: 1,
    },
    subBlock: {
        marginTop: 12,
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        gap: 6,
    },
    subBlockHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    subCaption: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    matchCompareRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingVertical: 6,
    },
    matchFieldTitle: {
        fontSize: 12.5,
        fontWeight: '700',
    },
    matchFieldSub: {
        fontSize: 11.5,
        marginTop: 2,
    },
    provisionalBanner: {
        marginTop: 10,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(217,119,6,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(217,119,6,0.25)',
    },
    provisionalText: {
        fontSize: 11.5,
        color: '#B45309',
    },
    ownerAlignCard: {
        marginTop: 10,
        padding: 11,
        borderRadius: 12,
        borderWidth: 1,
        gap: 8,
    },
    alignOwnerBtn: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#2563EB',
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 8,
    },
    alignOwnerBtnText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '800',
    },
    hashFooter: {
        marginTop: 8,
        fontSize: 10.5,
        fontFamily: 'monospace',
    },
    historyPillBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    historyPillText: {
        fontSize: 11.5,
        fontWeight: '700',
    },
    modeRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 10,
    },
    modeBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
    },
    modeBtnText: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    warnBanner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(234,88,12,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(234,88,12,0.25)',
        marginBottom: 10,
    },
    errorBanner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(239,68,68,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(239,68,68,0.25)',
        marginBottom: 10,
    },
    infoBanner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(2,132,199,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(2,132,199,0.25)',
        marginBottom: 10,
    },
    successBanner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(22,163,74,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(22,163,74,0.25)',
        marginBottom: 10,
    },
    bannerText: {
        flex: 1,
        fontSize: 11.5,
        lineHeight: 16,
    },
    authTabsWrap: {
        flexDirection: 'row',
        padding: 4,
        borderRadius: 10,
        gap: 4,
        marginBottom: 8,
    },
    authTabBtn: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 8,
        alignItems: 'center',
    },
    authTabText: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    formSection: {
        marginTop: 12,
        gap: 6,
    },
    formSectionTitle: {
        fontSize: 13.5,
        fontWeight: '800',
        marginBottom: 2,
    },
    inputLabel: {
        fontSize: 11,
        fontWeight: '700',
        marginTop: 4,
    },
    textInput: {
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 13.5,
        fontWeight: '600',
    },
    incompleteWarn: {
        fontSize: 11.5,
        color: '#B45309',
        fontWeight: '600',
        marginTop: 4,
    },
    actionRow: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 8,
    },
    secondaryBtn: {
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    secondaryBtnText: {
        fontSize: 13,
        fontWeight: '800',
    },
    primaryBtn: {
        flex: 1,
        flexDirection: 'row',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    primaryBtnText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '800',
    },
    runResultsBox: {
        marginTop: 14,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    metaLine: {
        fontSize: 12,
        marginTop: 2,
    },
    ambiguousBox: {
        marginTop: 8,
    },
    ambiguousTitle: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    quotaCooldownBox: {
        marginTop: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: 'rgba(217, 119, 6, 0.10)',
        borderWidth: 1,
        borderColor: 'rgba(217, 119, 6, 0.25)',
        gap: 8,
    },
    quotaCooldownText: {
        fontSize: 12,
        fontWeight: '700',
    },
    quotaActionRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    quotaAutoBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: '#D97706',
    },
    quotaAutoBtnText: {
        fontSize: 11.5,
        fontWeight: '800',
        color: '#D97706',
    },
    quotaRetryBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    quotaRetryBtnText: {
        fontSize: 11.5,
        fontWeight: '800',
        color: '#FFFFFF',
    },
    candidateCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        gap: 8,
    },
    candidateTitle: {
        fontSize: 12.5,
        fontWeight: '700',
    },
    selectCandidateBtn: {
        backgroundColor: '#0284C7',
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 8,
    },
    selectCandidateText: {
        color: '#FFFFFF',
        fontSize: 11.5,
        fontWeight: '800',
    },
    changeRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    changeFieldTitle: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    applyBtn: {
        marginTop: 6,
        paddingVertical: 12,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        justifyContent: 'flex-end',
    },
    modalSheet: {
        maxHeight: '80%',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        borderTopWidth: 1,
    },
    modalHeader: {
        padding: 16,
        borderBottomWidth: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: '800',
    },
    snapshotCard: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        gap: 4,
    },
});

export default AuthorityVerificationSection;
