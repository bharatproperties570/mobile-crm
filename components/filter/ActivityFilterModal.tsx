import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useUsers } from '@/context/UserContext';
import { useLookup } from '@/context/LookupContext';
import { useFormTheme } from '@/components/form/FormPrimitives';
import { getProjects } from '@/services/projects.service';
import {
    BuiltinPreset,
    FilterChipGroup,
    FilterDateSection,
    FilterModalShell,
    FilterOption,
    FilterSearchableMultiSelect,
    FilterSection,
    SavedCustomView,
} from '@/components/filter/EnterpriseFilterPrimitives';
import {
    ACTIVITY_DATE_PRESETS,
    ACTIVITY_ENTITY_TYPE_OPTIONS,
    ACTIVITY_ORIGIN_OPTIONS,
    ACTIVITY_OMNICHANNEL_STATUS_OPTIONS,
    ACTIVITY_PRIORITY_OPTIONS,
    ACTIVITY_SENTIMENT_OPTIONS,
    ACTIVITY_STATUS_OPTIONS,
    ActivityFilters,
    BUILT_IN_ACTIVITY_PRESETS,
    DRAWER_ACTIONABLE_TYPES,
    DRAWER_OMNICHANNEL_TYPES,
    EMPTY_ACTIVITY_FILTERS,
    countActiveActivityFilters,
    getIstActivityPresetDateRange,
    sanitizeActivityFilters,
} from '@/utils/activityFilterUtils';
import {
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_activity_saved_filter_views_v1';

const DEFAULT_OUTCOMES = [
    'Connected',
    'Interested',
    'Follow Up Required',
    'Site Visit Scheduled',
    'Callback Requested',
    'Not Reachable',
    'No Answer',
    'Busy',
    'Not Interested',
    'Deal Closed',
];

const DEFAULT_PURPOSES = [
    'Initial Inquiry',
    'Requirement Discovery',
    'Price Negotiation',
    'Property Showing',
    'Feedback Collection',
    'Documentation',
    'Closure Discussion',
    'Payment Follow-up',
];

interface ActivityFilterModalProps {
    visible: boolean;
    filters: ActivityFilters;
    facets?: any;
    projects?: any[];
    users?: any[];
    teams?: any[];
    totalRecords?: number;
    onApply: (next: ActivityFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

function mergeFacetOptions(facetList: any[] = [], extraList: (string | FilterOption)[] = []): FilterOption[] {
    const map = new Map<string, FilterOption>();
    const put = (raw: any) => {
        if (!raw) return;
        const value =
            typeof raw === 'object'
                ? String(raw.value ?? raw._id ?? raw.id ?? raw.name ?? raw.lookup_value ?? raw.label ?? '')
                : String(raw);
        const label =
            typeof raw === 'object'
                ? String(raw.label ?? raw.fullName ?? raw.name ?? raw.lookup_value ?? value)
                : String(raw);
        if (!value || !label || value.toLowerCase() === 'unknown') return;
        const key = value.toLowerCase();
        const count = typeof raw === 'object' && typeof raw.count === 'number' ? raw.count : null;
        const toneColor = typeof raw === 'object' ? raw.toneColor : undefined;
        const existing = map.get(key);
        if (!existing) {
            map.set(key, {
                value,
                label,
                sublabel: count !== null ? `${count} records` : undefined,
                toneColor,
            });
        } else {
            if (!existing.toneColor && toneColor) existing.toneColor = toneColor;
            if (!existing.sublabel && count !== null) existing.sublabel = `${count} records`;
        }
    };
    (Array.isArray(facetList) ? facetList : []).forEach(put);
    (Array.isArray(extraList) ? extraList : []).forEach(put);
    return Array.from(map.values());
}

export default function ActivityFilterModal({
    visible,
    filters,
    facets,
    projects: projectsProp,
    users: usersProp,
    teams: teamsProp,
    totalRecords,
    onApply,
    onReset,
    onClose,
}: ActivityFilterModalProps) {
    const ft = useFormTheme();
    const userCtx = (useUsers() as any) || {};

    let lookupCtx: any = {};
    try {
        // Optional when component renders in isolated test harnesses without LookupProvider
        // eslint-disable-next-line react-hooks/rules-of-hooks
        lookupCtx = useLookup() || {};
    } catch {
        lookupCtx = {};
    }

    const [draft, setDraft] = useState<ActivityFilters>(() => sanitizeActivityFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [projectsList, setProjectsList] = useState<any[]>(projectsProp || []);
    const [showOmnichannelTypes, setShowOmnichannelTypes] = useState(false);

    const { savedViews, saveView, deleteView } = useSavedFilterViews<ActivityFilters>(
        SAVED_VIEWS_KEY,
        sanitizeActivityFilters
    );

    useEffect(() => {
        if (!visible) return;
        const sanitized = sanitizeActivityFilters(filters);
        setDraft(sanitized);
        setActivePresetId('');

        const hasOmniSelected =
            sanitized.activityType.some((t) => DRAWER_OMNICHANNEL_TYPES.includes(t)) ||
            sanitized.status.some((s) => ['Sent', 'Failed'].includes(s));
        if (hasOmniSelected) setShowOmnichannelTypes(true);

        if (!projectsProp || projectsProp.length === 0) {
            let active = true;
            getProjects({ view: 'compact', limit: '300' })
                .then((res) => {
                    if (!active) return;
                    const list = res?.records || res?.data || res?.projects || (Array.isArray(res) ? res : []);
                    setProjectsList(Array.isArray(list) ? list : []);
                })
                .catch(() => {});
            return () => {
                active = false;
            };
        } else {
            setProjectsList(projectsProp);
        }
    }, [visible, filters, projectsProp]);

    const patch = (next: Partial<ActivityFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const rawUsers = usersProp ?? userCtx.users ?? [];
    const rawTeams = teamsProp ?? userCtx.teams ?? [];

    const teamOptions = useMemo<FilterOption[]>(() => {
        const base = toTeamOptions(rawTeams);
        const facetTeams = Array.isArray(facets?.teams) ? facets.teams : [];
        return mergeFacetOptions(
            [...facetTeams, ...base, { value: 'unassigned', label: 'No Team' }],
            []
        );
    }, [facets?.teams, rawTeams]);

    const assignedUserOptions = useMemo<FilterOption[]>(() => {
        const base = toUserOptions(rawUsers);
        const facetUsers = Array.isArray(facets?.assignedUsers) ? facets.assignedUsers : [];
        return mergeFacetOptions(
            [...facetUsers, ...base, { value: 'unassigned', label: 'Unassigned (No RM)' }],
            []
        );
    }, [facets?.assignedUsers, rawUsers]);

    const creatorUserOptions = useMemo<FilterOption[]>(() => {
        const base = toUserOptions(rawUsers);
        const facetCreators = Array.isArray(facets?.createdByUsers) ? facets.createdByUsers : [];
        return mergeFacetOptions([...facetCreators, ...base], []);
    }, [facets?.createdByUsers, rawUsers]);

    const outcomeOptions = useMemo<FilterOption[]>(() => {
        const configured: string[] = [];
        const masterActs =
            lookupCtx?.propertyConfig?.activityMasterFields?.activities ||
            lookupCtx?.masterFields?.activities ||
            [];
        if (Array.isArray(masterActs)) {
            masterActs.forEach((act: any) => {
                (act?.purposes || []).forEach((p: any) => {
                    (p?.outcomes || []).forEach((o: any) => {
                        const lbl = typeof o === 'string' ? o : o?.label || o?.name;
                        if (lbl) configured.push(String(lbl));
                    });
                });
            });
        }
        const actMaster = lookupCtx?.propertyConfig?.activityOutcomes || lookupCtx?.masterFields?.outcomes;
        if (Array.isArray(actMaster)) {
            actMaster.forEach((o: any) => {
                const lbl = typeof o === 'string' ? o : o?.label || o?.lookup_value || o?.name;
                if (lbl) configured.push(String(lbl));
            });
        }
        return mergeFacetOptions(facets?.outcomes || [], [...configured, ...DEFAULT_OUTCOMES]);
    }, [facets?.outcomes, lookupCtx]);

    const purposeOptions = useMemo<FilterOption[]>(() => {
        const configured: string[] = [];
        const masterActs =
            lookupCtx?.propertyConfig?.activityMasterFields?.activities ||
            lookupCtx?.masterFields?.activities ||
            [];
        if (Array.isArray(masterActs)) {
            masterActs.forEach((act: any) => {
                (act?.purposes || []).forEach((p: any) => {
                    const name = typeof p === 'string' ? p : p?.name || p?.label;
                    if (name) configured.push(String(name));
                });
            });
        }
        return mergeFacetOptions(facets?.purposes || [], [...configured, ...DEFAULT_PURPOSES]);
    }, [facets?.purposes, lookupCtx]);

    const projectOptions = useMemo<FilterOption[]>(() => {
        const fromList = (Array.isArray(projectsList) ? projectsList : [])
            .map((p: any) => p?.name || p?.projectName)
            .filter(Boolean)
            .map((n: any) => ({ value: String(n), label: String(n) }));
        return mergeFacetOptions(facets?.projects || [], fromList);
    }, [facets?.projects, projectsList]);

    const includesOmnichannel = useMemo(() => {
        const lower = (draft.origin || []).map((o) => String(o).toLowerCase());
        return (
            showOmnichannelTypes ||
            lower.includes('all') ||
            lower.includes('system automated') ||
            lower.includes('mobile sync')
        );
    }, [draft.origin, showOmnichannelTypes]);

    const statusOptions = useMemo<FilterOption[]>(() => {
        const base = includesOmnichannel
            ? [...ACTIVITY_STATUS_OPTIONS, ...ACTIVITY_OMNICHANNEL_STATUS_OPTIONS]
            : ACTIVITY_STATUS_OPTIONS;
        return mergeFacetOptions(facets?.statuses || [], base);
    }, [facets?.statuses, includesOmnichannel]);

    const activityTypeOptions = useMemo<FilterOption[]>(() => {
        const base = (includesOmnichannel
            ? [...DRAWER_ACTIONABLE_TYPES, ...DRAWER_OMNICHANNEL_TYPES]
            : DRAWER_ACTIONABLE_TYPES
        ).map((t) => ({ value: t, label: t }));
        return mergeFacetOptions(facets?.types || [], base);
    }, [facets?.types, includesOmnichannel]);

    const entityTypeOptions = useMemo<FilterOption[]>(() => {
        const base = includesOmnichannel
            ? [
                  ...ACTIVITY_ENTITY_TYPE_OPTIONS,
                  { value: 'WhatsAppGroup', label: 'WhatsApp Group' },
                  { value: 'General', label: 'General' },
              ]
            : ACTIVITY_ENTITY_TYPE_OPTIONS;
        return mergeFacetOptions(facets?.entityTypes || [], base);
    }, [facets?.entityTypes, includesOmnichannel]);

    const activeCount = useMemo(() => countActiveActivityFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<ActivityFilters> | SavedCustomView<ActivityFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeActivityFilters({ ...EMPTY_ACTIVITY_FILTERS, ...(preset.filters || {}) }));
    };

    const handleDatePreset = (preset: string) => {
        const nextPreset = draft.datePreset === preset ? '' : preset;
        if (!nextPreset) {
            patch({ datePreset: '', startDate: '', endDate: '' });
            return;
        }
        const range = getIstActivityPresetDateRange(nextPreset);
        patch({
            datePreset: nextPreset,
            startDate: range.from || '',
            endDate: range.to || '',
        });
    };

    if (!visible) return null;

    return (
        <FilterModalShell
            visible={visible}
            title="Activity Filters"
            subtitle={totalRecords !== undefined ? `${totalRecords} activities in current scope` : 'Enterprise Web-CRM filter engine'}
            activeCount={activeCount}
            builtinPresets={BUILT_IN_ACTIVITY_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('');
                setDraft({ ...EMPTY_ACTIVITY_FILTERS });
                onReset();
            }}
            onApply={() => {
                onApply(sanitizeActivityFilters(draft));
                onClose();
            }}
            onClose={onClose}
        >
            <FilterSection title="Activity Origin">
                <FilterChipGroup
                    label="Channel / Sync Origin"
                    options={ACTIVITY_ORIGIN_OPTIONS}
                    selected={draft.origin}
                    multi
                    onChange={(next) => {
                        const prevHasAll = draft.origin.includes('All');
                        const nextHasAll = next.includes('All');
                        if (nextHasAll && !prevHasAll) {
                            patch({ origin: ['All'] });
                        } else if (nextHasAll && next.length > 1) {
                            patch({ origin: next.filter((v: string) => v !== 'All') });
                        } else {
                            patch({ origin: next });
                        }
                    }}
                />
            </FilterSection>

            <FilterSection title="Activity Type">
                <FilterChipGroup
                    label="Actionable & Logged Types"
                    options={activityTypeOptions}
                    selected={draft.activityType}
                    multi
                    onChange={(next) => patch({ activityType: next })}
                />
                <TouchableOpacity
                    onPress={() => setShowOmnichannelTypes((prev) => !prev)}
                    style={[styles.toggleOmniBtn, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                    accessibilityRole="button"
                >
                    <Ionicons
                        name={showOmnichannelTypes ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color={ft.accentBlue}
                    />
                    <Text style={[styles.toggleOmniText, { color: ft.accentBlue }]}>
                        {showOmnichannelTypes
                            ? 'Hide Omnichannel & System Types'
                            : 'Show Omnichannel & System Types (WhatsApp, Marketing, System)'}
                    </Text>
                </TouchableOpacity>
            </FilterSection>

            <FilterSection title="Status (Dynamic SLA) & Priority">
                <FilterChipGroup
                    label="Activity Status"
                    options={statusOptions}
                    selected={draft.status}
                    multi
                    onChange={(next) => patch({ status: next })}
                />
                <FilterChipGroup
                    label="Priority"
                    options={ACTIVITY_PRIORITY_OPTIONS}
                    selected={draft.priority}
                    multi
                    onChange={(next) => patch({ priority: next })}
                />
            </FilterSection>

            <FilterSection title="Related CRM Module & Project">
                <FilterChipGroup
                    label="Related CRM Module"
                    options={entityTypeOptions}
                    selected={draft.entityType}
                    multi
                    onChange={(next) => patch({ entityType: next })}
                />
                {projectOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Project"
                        placeholder="All Projects..."
                        options={projectOptions}
                        selected={draft.project}
                        onChange={(next) => patch({ project: next })}
                    />
                )}
            </FilterSection>

            <FilterSection title="Team & Assignment">
                <FilterSearchableMultiSelect
                    label="Assigned Team"
                    placeholder="All Teams..."
                    options={teamOptions}
                    selected={draft.teams}
                    onChange={(next) => patch({ teams: next })}
                />
                <FilterSearchableMultiSelect
                    label="Assigned To (RM / Staff)"
                    placeholder="All Assigned Users..."
                    options={assignedUserOptions}
                    selected={draft.assignedTo}
                    onChange={(next) => patch({ assignedTo: next })}
                />
                <FilterSearchableMultiSelect
                    label="Created By"
                    placeholder="Any Creator..."
                    options={creatorUserOptions}
                    selected={draft.createdBy}
                    onChange={(next) => patch({ createdBy: next })}
                />
            </FilterSection>

            <FilterSection title="Outcome, Purpose & Sentiment">
                <FilterSearchableMultiSelect
                    label="Outcome / Feedback"
                    placeholder="All Outcomes..."
                    options={outcomeOptions}
                    selected={draft.outcome}
                    onChange={(next) => patch({ outcome: next })}
                />
                <FilterSearchableMultiSelect
                    label="Purpose / Agenda"
                    placeholder="All Purposes..."
                    options={purposeOptions}
                    selected={draft.purpose}
                    onChange={(next) => patch({ purpose: next })}
                />
                <FilterChipGroup
                    label="Outcome Sentiment"
                    options={ACTIVITY_SENTIMENT_OPTIONS}
                    selected={draft.sentiment}
                    multi={false}
                    onChange={(next) => patch({ sentiment: next })}
                />
            </FilterSection>

            <FilterSection title="Scheduled Date (IST) & Created Range">
                <FilterDateSection
                    label="Scheduled Due Date (IST)"
                    presets={ACTIVITY_DATE_PRESETS}
                    datePreset={draft.datePreset}
                    dateFrom={draft.startDate}
                    dateTo={draft.endDate}
                    onSelectPreset={handleDatePreset}
                    onFromChange={(v) => patch({ datePreset: 'custom', startDate: v })}
                    onToChange={(v) => patch({ datePreset: 'custom', endDate: v })}
                />
                <Text style={[styles.subLabel, { color: ft.mutedText }]}>Created Date Bounds</Text>
                <View style={styles.row2}>
                    <TextInput
                        style={[styles.dateInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText }]}
                        placeholder="Created From (YYYY-MM-DD)"
                        placeholderTextColor={ft.mutedText}
                        value={draft.createdFrom}
                        onChangeText={(v) => patch({ createdFrom: v })}
                    />
                    <TextInput
                        style={[styles.dateInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText }]}
                        placeholder="Created To (YYYY-MM-DD)"
                        placeholderTextColor={ft.mutedText}
                        value={draft.createdTo}
                        onChangeText={(v) => patch({ createdTo: v })}
                    />
                </View>
            </FilterSection>

            <FilterSection title="Workflow Flags">
                <View style={styles.flagsWrap}>
                    {[
                        { key: 'googleSyncedOnly' as const, label: 'Google Calendar Synced' },
                        { key: 'rentalBatchOnly' as const, label: 'Rental Tour Batch' },
                        { key: 'starredOnly' as const, label: 'Starred Only' },
                    ].map((flag) => {
                        const active = draft[flag.key] === 'true';
                        return (
                            <TouchableOpacity
                                key={flag.key}
                                onPress={() => patch({ [flag.key]: active ? '' : 'true' })}
                                style={[
                                    styles.flagPill,
                                    {
                                        backgroundColor: active ? ft.accentSoft : ft.subBoxBg,
                                        borderColor: active ? ft.accentBlue : ft.cardBorder,
                                    },
                                ]}
                            >
                                <Ionicons
                                    name={active ? 'checkbox' : 'square-outline'}
                                    size={15}
                                    color={active ? ft.accentBlue : ft.mutedText}
                                />
                                <Text
                                    style={[
                                        styles.flagText,
                                        { color: active ? ft.accentBlue : ft.secondaryText },
                                        active && { fontWeight: '800' },
                                    ]}
                                >
                                    {flag.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            </FilterSection>
        </FilterModalShell>
    );
}

const styles = StyleSheet.create({
    toggleOmniBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 4,
    },
    toggleOmniText: { fontSize: 12, fontWeight: '700', flex: 1 },
    subLabel: { fontSize: 11.5, fontWeight: '700', marginTop: 6, marginBottom: 6 },
    row2: { flexDirection: 'row', gap: 8 },
    dateInput: {
        flex: 1,
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 11,
        paddingVertical: 8,
        fontSize: 12.5,
    },
    flagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    flagPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
    },
    flagText: { fontSize: 12.5, fontWeight: '600' },
});
