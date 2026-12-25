import React, { useEffect, useMemo, useState } from 'react';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    ScrollView,
    TextInput,
    StyleSheet,
    Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import {
    BOOKING_BUILTIN_VIEWS,
    BOOKING_CLOSING_STATUS_OPTIONS,
    BOOKING_COMMISSION_STATUS_OPTIONS,
    BOOKING_DATE_FIELD_OPTIONS,
    BOOKING_DATE_PRESET_OPTIONS,
    BOOKING_DEAL_LINK_OPTIONS,
    BOOKING_HEALTH_OPTIONS,
    BOOKING_PAYMENT_STATUS_OPTIONS,
    BOOKING_SORT_OPTIONS,
    BOOKING_STATUS_OPTIONS,
    BookingFilters,
    BookingSavedView,
    BookingSortConfig,
    DEFAULT_BOOKING_FILTERS,
    DEFAULT_BOOKING_SORT,
    RENTAL_TENANCY_STATUS_OPTIONS,
    countActiveBookingFilters,
    getIstBookingPresetDateRange,
    sanitizeBookingFilters,
} from '@/utils/bookingFilterUtils';

const SAVED_VIEWS_KEY = '@crm_booking_saved_views_v1';

interface BookingFilterModalProps {
    visible: boolean;
    onClose: () => void;
    filters: BookingFilters;
    sortConfig: BookingSortConfig;
    onApply: (filters: BookingFilters, sort: BookingSortConfig) => void;
    onReset: () => void;
    facets?: any;
    projects?: any[];
    users?: any[];
    teams?: any[];
}

const toggleArrayValue = (arr: string[] = [], val: string): string[] => {
    const str = String(val);
    return arr.includes(str) ? arr.filter((v) => v !== str) : [...arr, str];
};

export default function BookingFilterModal({
    visible,
    onClose,
    filters,
    sortConfig,
    onApply,
    onReset,
    facets,
    projects = [],
    users = [],
    teams = [],
}: BookingFilterModalProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme?.background === '#121212' || theme?.background === '#0F172A';
    const pageBg = isDark ? (theme?.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme?.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F1F5F9';
    const inputBg = isDark ? (theme?.inputBg || '#282828') : '#FFFFFF';
    const primaryText = isDark ? (theme?.text || '#FFFFFF') : '#0F172A';
    const mutedText = isDark ? (theme?.textMuted || theme?.textLight || '#94A3B8') : (theme?.textLight || theme?.textMuted || '#64748B');
    const accentBlue = isDark ? '#60A5FA' : '#2563EB';

    const [draft, setDraft] = useState<BookingFilters>(() => sanitizeBookingFilters(filters));
    const [draftSort, setDraftSort] = useState<BookingSortConfig>(sortConfig || DEFAULT_BOOKING_SORT);
    const [customViews, setCustomViews] = useState<BookingSavedView[]>([]);
    const [showSaveViewInput, setShowSaveViewInput] = useState(false);
    const [newViewName, setNewViewName] = useState('');
    const [projectSearch, setProjectSearch] = useState('');

    useEffect(() => {
        if (visible) {
            setDraft(sanitizeBookingFilters(filters));
            setDraftSort(sortConfig || DEFAULT_BOOKING_SORT);
            AsyncStorage.getItem(SAVED_VIEWS_KEY)
                .then((raw) => {
                    if (!raw) return;
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) setCustomViews(parsed.filter((v) => v?.id && v?.name));
                })
                .catch(() => {});
        }
    }, [visible, filters, sortConfig]);

    const statusCountMap = useMemo(() => {
        const m: Record<string, number> = {};
        for (const row of facets?.statuses || []) m[row.value] = row.count;
        return m;
    }, [facets]);

    const rentalCountMap = useMemo(() => {
        const m: Record<string, number> = {};
        for (const row of facets?.rentalStatuses || []) m[row.value] = row.count;
        return m;
    }, [facets]);

    const healthCountMap = useMemo(() => {
        const m: Record<string, number> = {};
        for (const row of facets?.healths || []) m[row.value] = row.count;
        return m;
    }, [facets]);

    const projectOptions = useMemo(() => {
        const map = new Map<string, { value: string; label: string; count?: number }>();
        for (const row of facets?.projects || []) {
            if (row?.value) map.set(String(row.value), { value: String(row.value), label: row.label || row.value, count: row.count });
        }
        for (const p of projects || []) {
            const name = p?.name || p?.projectName;
            if (name && !map.has(name)) {
                map.set(name, { value: name, label: name });
            }
        }
        const q = projectSearch.trim().toLowerCase();
        const all = Array.from(map.values());
        return q ? all.filter((p) => p.label.toLowerCase().includes(q)) : all;
    }, [facets, projects, projectSearch]);

    const agentOptions = useMemo(() => {
        const map = new Map<string, { value: string; label: string; count?: number }>();
        map.set('unassigned', { value: 'unassigned', label: 'Unassigned Agent' });
        for (const row of facets?.salesAgents || []) {
            if (row?.value) map.set(String(row.value), { value: String(row.value), label: row.label || row.value, count: row.count });
        }
        for (const u of users || []) {
            const id = String(u?._id || u?.id || '');
            if (id && !map.has(id)) {
                map.set(id, { value: id, label: u.fullName || u.name || u.email || 'Team Member' });
            }
        }
        return Array.from(map.values());
    }, [facets, users]);

    const teamOptions = useMemo(() => {
        const map = new Map<string, { value: string; label: string; count?: number }>();
        map.set('unassigned', { value: 'unassigned', label: 'No Team' });
        for (const row of facets?.teams || []) {
            if (row?.value) map.set(String(row.value), { value: String(row.value), label: row.label || row.value, count: row.count });
        }
        for (const t of teams || []) {
            const id = String(t?._id || t?.id || '');
            if (id && !map.has(id)) {
                map.set(id, { value: id, label: t.name || 'Team' });
            }
        }
        return Array.from(map.values());
    }, [facets, teams]);

    const savedViews = useMemo(() => [...BOOKING_BUILTIN_VIEWS, ...customViews], [customViews]);
    const activeDraftCount = countActiveBookingFilters(draft);

    const handleSaveCustomView = async () => {
        const clean = newViewName.trim();
        if (!clean) return;
        const created: BookingSavedView = {
            id: `custom_${Date.now()}`,
            name: clean,
            isSystem: false,
            filters: sanitizeBookingFilters(draft),
        };
        const nextCustom = [...customViews, created];
        setCustomViews(nextCustom);
        setDraft((prev) => ({ ...prev, view: created.id }));
        setNewViewName('');
        setShowSaveViewInput(false);
        AsyncStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(nextCustom)).catch(() => {});
    };

    const handleDeleteCustomView = async (viewId: string) => {
        const nextCustom = customViews.filter((v) => v.id !== viewId);
        setCustomViews(nextCustom);
        if (draft.view === viewId) setDraft((prev) => ({ ...prev, view: '' }));
        AsyncStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(nextCustom)).catch(() => {});
    };

    const handleSelectPreset = (presetVal: string) => {
        if (draft.datePreset === presetVal) {
            setDraft((prev) => ({ ...prev, datePreset: '', dateFrom: '', dateTo: '', view: '' }));
            return;
        }
        const range = getIstBookingPresetDateRange(presetVal);
        setDraft((prev) => ({
            ...prev,
            datePreset: presetVal,
            dateFrom: range.start || prev.dateFrom,
            dateTo: range.end || prev.dateTo,
            view: '',
        }));
    };

    const renderPill = (
        key: string,
        label: string,
        selected: boolean,
        onPress: () => void,
        toneColor = '#2563EB',
        count?: number
    ) => (
        <TouchableOpacity
            key={key}
            onPress={onPress}
            style={[
                styles.chip,
                {
                    backgroundColor: selected ? (isDark ? toneColor + '28' : toneColor + '16') : subBoxBg,
                    borderColor: selected ? toneColor : cardBorder,
                },
            ]}
        >
            <Text style={[styles.chipText, { color: selected ? (isDark ? '#93C5FD' : toneColor) : primaryText }]}>
                {label}
                {typeof count === 'number' ? ` (${count})` : ''}
            </Text>
        </TouchableOpacity>
    );

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={[styles.sheet, { backgroundColor: pageBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
                    {/* Pastel Action Header */}
                    <View style={[styles.navyHeader, { backgroundColor: isDark ? '#2563EB24' : '#2563EB15', borderBottomWidth: 1, borderBottomColor: '#2563EB30' }]}>
                        <View style={[styles.headerIconBox, { backgroundColor: '#2563EB' + (isDark ? '30' : '20') }]}>
                            <Ionicons name="options-outline" size={20} color="#2563EB" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <Text style={[styles.headerTitle, { color: primaryText }]}>Booking Filters & Sort</Text>
                                {activeDraftCount > 0 && (
                                    <View style={styles.countBadge}>
                                        <Text style={styles.countBadgeText}>{activeDraftCount}</Text>
                                    </View>
                                )}
                            </View>
                            <Text style={[styles.headerSubtitle, { color: mutedText }]}>
                                Filter Sale & Rental bookings, collections, commission & health
                            </Text>
                        </View>
                        <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: '#2563EB20' }]} accessibilityLabel="Close booking filters">
                            <Ionicons name="close" size={20} color="#2563EB" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                        {/* Saved Views & Presets */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={styles.sectionHeaderRow}>
                                <Text style={[styles.sectionTitle, { color: mutedText, marginBottom: 0 }]}>SAVED VIEWS & PRESETS</Text>
                                <TouchableOpacity onPress={() => setShowSaveViewInput((prev) => !prev)}>
                                    <Text style={{ color: accentBlue, fontSize: 12, fontWeight: '800' }}>+ Save View</Text>
                                </TouchableOpacity>
                            </View>

                            {showSaveViewInput && (
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                    <TextInput
                                        style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                        placeholder="View name (e.g. Pending Registry)"
                                        placeholderTextColor={mutedText}
                                        value={newViewName}
                                        onChangeText={setNewViewName}
                                    />
                                    <TouchableOpacity style={styles.smallSaveBtn} onPress={handleSaveCustomView}>
                                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Save</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            <View style={[styles.chipRow, { marginTop: 10 }]}>
                                {savedViews.map((v) => {
                                    const isActive =
                                        draft.view === v.id || (!draft.view && v.id === 'all_bookings' && activeDraftCount === 0);
                                    return (
                                        <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            {renderPill(
                                                v.id,
                                                v.name,
                                                isActive,
                                                () =>
                                                    setDraft(
                                                        sanitizeBookingFilters({
                                                            ...v.filters,
                                                            view: v.id === 'all_bookings' ? '' : v.id,
                                                        })
                                                    ),
                                                '#0284C7'
                                            )}
                                            {!v.isSystem && (
                                                <TouchableOpacity onPress={() => handleDeleteCustomView(v.id)} accessibilityLabel={`Delete ${v.name}`}>
                                                    <Ionicons name="trash-outline" size={14} color="#EF4444" />
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                    );
                                })}
                            </View>
                        </View>

                        {/* Sort Order */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>SORT ORDER</Text>
                            <View style={styles.chipRow}>
                                {BOOKING_SORT_OPTIONS.map((opt) =>
                                    renderPill(
                                        `${opt.sortBy}:${opt.sortOrder}`,
                                        opt.label,
                                        draftSort.sortBy === opt.sortBy && draftSort.sortOrder === opt.sortOrder,
                                        () => setDraftSort(opt),
                                        '#2563EB'
                                    )
                                )}
                            </View>
                        </View>

                        {/* Transaction Category */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>TRANSACTION CATEGORY</Text>
                            <View style={styles.chipRow}>
                                {[
                                    { value: '', label: 'All Post-Sales' },
                                    { value: 'Sale', label: 'Sale Portfolio' },
                                    { value: 'Rental', label: 'Rental / Lease' },
                                ].map((opt) =>
                                    renderPill(
                                        opt.value || 'all_type',
                                        opt.label,
                                        draft.type === opt.value,
                                        () => setDraft((prev) => ({ ...prev, type: opt.value, view: '' }))
                                    )
                                )}
                            </View>
                        </View>

                        {/* Sale Stage */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>SALE EXECUTION STAGE</Text>
                            <View style={styles.chipRow}>
                                {BOOKING_STATUS_OPTIONS.map((st) =>
                                    renderPill(
                                        st,
                                        st,
                                        draft.status.includes(st),
                                        () => setDraft((prev) => ({ ...prev, status: toggleArrayValue(prev.status, st), view: '' })),
                                        st === 'Cancelled' ? '#EF4444' : '#2563EB',
                                        statusCountMap[st]
                                    )
                                )}
                            </View>
                        </View>

                        {/* Rental Tenancy Stage */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>RENTAL TENANCY STAGE</Text>
                            <View style={styles.chipRow}>
                                {RENTAL_TENANCY_STATUS_OPTIONS.map((rst) =>
                                    renderPill(
                                        rst,
                                        rst,
                                        draft.rentalStatus.includes(rst),
                                        () => setDraft((prev) => ({ ...prev, rentalStatus: toggleArrayValue(prev.rentalStatus, rst), view: '' })),
                                        '#0D9488',
                                        rentalCountMap[rst]
                                    )
                                )}
                            </View>
                        </View>

                        {/* Payment & Collection Health */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>PAYMENT & COLLECTION HEALTH</Text>
                            <View style={styles.chipRow}>
                                {BOOKING_HEALTH_OPTIONS.map((hl) => {
                                    const clr = hl === 'Critical' ? '#EF4444' : hl === 'Delayed' ? '#F97316' : hl === 'At Risk' ? '#D97706' : '#10B981';
                                    return renderPill(
                                        hl,
                                        hl,
                                        draft.health.includes(hl),
                                        () => setDraft((prev) => ({ ...prev, health: toggleArrayValue(prev.health, hl), view: '' })),
                                        clr,
                                        healthCountMap[hl]
                                    );
                                })}
                            </View>
                        </View>

                        {/* Payment, Commission & Closing Readiness */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>PAYMENT COLLECTION STATUS</Text>
                            <View style={[styles.chipRow, { marginBottom: 14 }]}>
                                {BOOKING_PAYMENT_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value,
                                        opt.label,
                                        draft.paymentStatus.includes(opt.value),
                                        () => setDraft((prev) => ({ ...prev, paymentStatus: toggleArrayValue(prev.paymentStatus, opt.value), view: '' })),
                                        '#059669'
                                    )
                                )}
                            </View>

                            <Text style={[styles.sectionTitle, { color: mutedText }]}>COMMISSION SETTLEMENT</Text>
                            <View style={[styles.chipRow, { marginBottom: 14 }]}>
                                {BOOKING_COMMISSION_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value,
                                        opt.label,
                                        draft.commissionStatus.includes(opt.value),
                                        () => setDraft((prev) => ({ ...prev, commissionStatus: toggleArrayValue(prev.commissionStatus, opt.value), view: '' })),
                                        '#8B5CF6'
                                    )
                                )}
                            </View>

                            <Text style={[styles.sectionTitle, { color: mutedText }]}>CLOSING & REGISTRY READINESS</Text>
                            <View style={styles.chipRow}>
                                {BOOKING_CLOSING_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value,
                                        opt.label,
                                        draft.closingStatus.includes(opt.value),
                                        () => setDraft((prev) => ({ ...prev, closingStatus: toggleArrayValue(prev.closingStatus, opt.value), view: '' })),
                                        '#4F46E5'
                                    )
                                )}
                            </View>
                        </View>

                        {/* Booking Origin & Project */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>BOOKING ORIGIN</Text>
                            <View style={[styles.chipRow, { marginBottom: 14 }]}>
                                {BOOKING_DEAL_LINK_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value || 'all_origin',
                                        opt.label,
                                        draft.dealLink === opt.value,
                                        () => setDraft((prev) => ({ ...prev, dealLink: opt.value, view: '' }))
                                    )
                                )}
                            </View>

                            <Text style={[styles.sectionTitle, { color: mutedText }]}>PROJECT / SECTOR</Text>
                            <TextInput
                                style={[styles.input, { backgroundColor: inputBg, color: primaryText, borderColor: cardBorder, marginBottom: 10 }]}
                                placeholder="Filter projects..."
                                placeholderTextColor={mutedText}
                                value={projectSearch}
                                onChangeText={setProjectSearch}
                            />
                            <View style={styles.chipRow}>
                                {projectOptions.length === 0 ? (
                                    <Text style={{ color: mutedText, fontSize: 12 }}>No projects available</Text>
                                ) : (
                                    projectOptions.map((proj) =>
                                        renderPill(
                                            proj.value,
                                            proj.label,
                                            draft.project.includes(proj.value),
                                            () => setDraft((prev) => ({ ...prev, project: toggleArrayValue(prev.project, proj.value), view: '' })),
                                            '#0EA5E9',
                                            proj.count
                                        )
                                    )
                                )}
                            </View>
                        </View>

                        {/* Sales Agent & Team Scope */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>SALES AGENT (RM)</Text>
                            <View style={[styles.chipRow, { marginBottom: 14 }]}>
                                {agentOptions.map((ag) =>
                                    renderPill(
                                        ag.value,
                                        ag.label,
                                        draft.salesAgent.includes(ag.value),
                                        () => setDraft((prev) => ({ ...prev, salesAgent: toggleArrayValue(prev.salesAgent, ag.value), view: '' })),
                                        '#2563EB',
                                        ag.count
                                    )
                                )}
                            </View>

                            <Text style={[styles.sectionTitle, { color: mutedText }]}>TEAM SCOPE</Text>
                            <View style={styles.chipRow}>
                                {teamOptions.map((tm) =>
                                    renderPill(
                                        tm.value,
                                        tm.label,
                                        draft.teams.includes(tm.value),
                                        () => setDraft((prev) => ({ ...prev, teams: toggleArrayValue(prev.teams, tm.value), view: '' })),
                                        '#0284C7',
                                        tm.count
                                    )
                                )}
                            </View>
                        </View>

                        {/* Milestone Timeline & Value Range */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>MILESTONE TIMELINE (IST)</Text>
                            <View style={[styles.chipRow, { marginBottom: 10 }]}>
                                {BOOKING_DATE_FIELD_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value,
                                        opt.label,
                                        draft.dateField === opt.value,
                                        () => setDraft((prev) => ({ ...prev, dateField: opt.value, view: '' }))
                                    )
                                )}
                            </View>

                            <View style={[styles.chipRow, { marginBottom: 12 }]}>
                                {BOOKING_DATE_PRESET_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.value,
                                        opt.label,
                                        draft.datePreset === opt.value,
                                        () => handleSelectPreset(opt.value),
                                        '#0284C7'
                                    )
                                )}
                            </View>

                            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="From YYYY-MM-DD"
                                    placeholderTextColor={mutedText}
                                    value={draft.dateFrom}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, dateFrom: v, datePreset: '', view: '' }))}
                                />
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="To YYYY-MM-DD"
                                    placeholderTextColor={mutedText}
                                    value={draft.dateTo}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, dateTo: v, datePreset: '', view: '' }))}
                                />
                            </View>

                            <Text style={[styles.sectionTitle, { color: mutedText }]}>DEAL VALUE RANGE (₹)</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Min (e.g. 5000000)"
                                    placeholderTextColor={mutedText}
                                    keyboardType="numeric"
                                    value={draft.minValue}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, minValue: v.replace(/[^0-9]/g, ''), view: '' }))}
                                />
                                <Text style={{ color: mutedText, fontWeight: '700' }}>to</Text>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Max (e.g. 50000000)"
                                    placeholderTextColor={mutedText}
                                    keyboardType="numeric"
                                    value={draft.maxValue}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, maxValue: v.replace(/[^0-9]/g, ''), view: '' }))}
                                />
                            </View>
                        </View>
                    </ScrollView>

                    {/* Footer Actions */}
                    <View style={[styles.footer, { backgroundColor: cardBg, borderTopColor: cardBorder }]}>
                        <TouchableOpacity
                            style={[styles.resetBtn, { backgroundColor: subBoxBg, borderColor: cardBorder }]}
                            onPress={() => {
                                setDraft({ ...DEFAULT_BOOKING_FILTERS });
                                setDraftSort({ ...DEFAULT_BOOKING_SORT });
                                onReset();
                                onClose();
                            }}
                        >
                            <Text style={[styles.resetBtnText, { color: primaryText }]}>Reset All</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.applyBtn}
                            onPress={() => {
                                onApply(sanitizeBookingFilters(draft), draftSort);
                                onClose();
                            }}
                        >
                            <Text style={styles.applyBtnText}>
                                Apply Filters{activeDraftCount > 0 ? ` (${activeDraftCount})` : ''}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(11, 30, 61, 0.58)', justifyContent: 'flex-end' },
    sheet: { height: '88%', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
    navyHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        paddingVertical: 16,
        gap: 12,
    },
    headerIconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: { fontSize: 18, fontWeight: '800' },
    headerSubtitle: { fontSize: 11, fontWeight: '600', marginTop: 3 },
    countBadge: { backgroundColor: '#2563EB', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
    countBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    closeBtn: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
    },
    body: { padding: 16, gap: 12, paddingBottom: 24 },
    sectionCard: { borderRadius: 16, borderWidth: 1, padding: 14 },
    sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 10 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 9, borderWidth: 1 },
    chipText: { fontSize: 12, fontWeight: '700' },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13, fontWeight: '600' },
    smallSaveBtn: { backgroundColor: '#2563EB', paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
    footer: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: Platform.OS === 'ios' ? 28 : 16,
        borderTopWidth: 1,
        gap: 10,
    },
    resetBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
    resetBtnText: { fontSize: 14, fontWeight: '700' },
    applyBtn: { flex: 2, paddingVertical: 14, borderRadius: 12, backgroundColor: '#2563EB', alignItems: 'center' },
    applyBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
