import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useLookup } from '@/context/LookupContext';
import { useUsers } from '@/context/UserContext';
import { useFormTheme } from '@/components/form/FormPrimitives';
import {
    BuiltinPreset,
    FilterChipGroup,
    FilterDateSection,
    FilterModalShell,
    FilterOption,
    FilterRangeRow,
    FilterSearchableMultiSelect,
    FilterSection,
    SavedCustomView,
} from '@/components/filter/EnterpriseFilterPrimitives';
import {
    BUILT_IN_LEAD_PRESETS,
    EMPTY_LEAD_FILTERS,
    LEAD_ACTIVITY_OPTIONS,
    LEAD_CLASSIFICATION_OPTIONS,
    LEAD_CONSENT_OPTIONS,
    LEAD_CRM_LINKAGE_OPTIONS,
    LEAD_DATE_PRESETS,
    LEAD_REACHABILITY_OPTIONS,
    LEAD_SCORE_BAND_OPTIONS,
    LEAD_TIMELINE_OPTIONS,
    LeadFilters,
    countActiveLeadFilters,
    sanitizeLeadFilters,
} from '@/utils/leadFilterUtils';
import {
    filterCascadingLookups,
    toLookupOptions,
    toProjectNameOptions,
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_lead_saved_filter_views_v1';

interface LeadFilterModalProps {
    visible: boolean;
    filters: LeadFilters;
    projects?: any[];
    users?: any[];
    teams?: any[];
    onApply: (next: LeadFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

const VISIBLE_TO_OPTIONS: FilterOption[] = [
    { value: 'Public', label: 'Public' },
    { value: 'Team', label: 'Team' },
    { value: 'Private', label: 'Private' },
    { value: 'Everyone', label: 'Everyone' },
];

const BUDGET_RANGE_UNITS: FilterOption[] = [
    { value: '5000000', label: 'Up to 50L' },
    { value: '10000000', label: 'Up to 1Cr' },
];

export default function LeadFilterModal({
    visible,
    filters,
    projects = [],
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: LeadFilterModalProps) {
    const ft = useFormTheme();
    const lookupCtx = (useLookup() as any) || {};
    const userCtx = (useUsers() as any) || {};
    const getByType = (t: string): any[] =>
        typeof lookupCtx.getLookupsByType === 'function' ? (lookupCtx.getLookupsByType(t) || []) : [];
    const propertyConfig = lookupCtx.propertyConfig || {};

    const [draft, setDraft] = useState<LeadFilters>(() => sanitizeLeadFilters(filters));
    const [activePresetId, setActivePresetId] = useState<string>('');
    const { savedViews, saveView, deleteView } = useSavedFilterViews<LeadFilters>(SAVED_VIEWS_KEY, sanitizeLeadFilters);

    useEffect(() => {
        if (visible) {
            setDraft(sanitizeLeadFilters(filters));
            setActivePresetId('');
        }
    }, [visible, filters]);

    const patch = (next: Partial<LeadFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const intentOptions = useMemo(
        () => toLookupOptions(getByType('Intent'), { fallbackLabels: ['Buy', 'Rent', 'Lease'] }),
        [lookupCtx.lookups]
    );
    const stageOptions = useMemo(
        () =>
            toLookupOptions(getByType('Stage'), {
                fallbackLabels: ['Incoming', 'Prospect', 'Opportunity', 'Negotiation', 'Closed'],
            }),
        [lookupCtx.lookups]
    );
    const statusOptions = useMemo(
        () =>
            toLookupOptions(getByType('Lead Status'), {
                fallbackLabels: ['Hot', 'Warm', 'Cold', 'Active', 'New', 'Stalled'],
            }),
        [lookupCtx.lookups]
    );

    const categoryOptions = useMemo(() => {
        const cfgCats = Object.keys(propertyConfig || {}).map((name) => ({ lookup_value: name }));
        return toLookupOptions(
            cfgCats.length > 0 ? cfgCats : getByType('Category'),
            { fallbackLabels: ['Residential', 'Commercial', 'Industrial', 'Agricultural'] }
        );
    }, [propertyConfig, lookupCtx.lookups]);

    const subCategoryOptions = useMemo(() => {
        const selectedCats = draft.category;
        if (propertyConfig && selectedCats.length > 0) {
            const matched: string[] = [];
            selectedCats.forEach((cat) => {
                const subMap = propertyConfig[cat]?.subCategories || propertyConfig[cat]?.subTypes;
                if (Array.isArray(subMap)) {
                    subMap.forEach((s: any) => matched.push(typeof s === 'string' ? s : s?.name || s?.lookup_value || ''));
                } else if (subMap && typeof subMap === 'object') {
                    Object.keys(subMap).forEach((k) => matched.push(k));
                }
            });
            if (matched.length > 0) return toLookupOptions([], { fallbackLabels: matched });
        }
        return toLookupOptions(filterCascadingLookups(getByType('SubCategory'), selectedCats));
    }, [propertyConfig, draft.category, lookupCtx.lookups]);

    const unitTypeOptions = useMemo(() => toLookupOptions(getByType('UnitType')), [lookupCtx.lookups]);
    const sizeTypeOptions = useMemo(() => toLookupOptions(getByType('Size')), [lookupCtx.lookups]);
    const sourceOptions = useMemo(() => toLookupOptions(getByType('Source')), [lookupCtx.lookups]);
    const subSourceOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('SubSource'), draft.source)),
        [draft.source, lookupCtx.lookups]
    );
    const campaignOptions = useMemo(() => toLookupOptions(getByType('Campaign')), [lookupCtx.lookups]);
    const cityOptions = useMemo(() => toLookupOptions(getByType('City')), [lookupCtx.lookups]);
    const projectOptions = useMemo(() => toProjectNameOptions(projects), [projects]);
    const directionOptions = useMemo(() => toLookupOptions(getByType('Direction')), [lookupCtx.lookups]);
    const facingOptions = useMemo(() => toLookupOptions(getByType('Facing')), [lookupCtx.lookups]);
    const roadWidthOptions = useMemo(() => toLookupOptions(getByType('RoadWidth')), [lookupCtx.lookups]);
    const fundingOptions = useMemo(
        () => toLookupOptions(getByType('FundingType'), { fallbackLabels: ['Self Funded', 'Home Loan', 'Part Loan'] }),
        [lookupCtx.lookups]
    );
    const tagOptions = useMemo(() => toLookupOptions(getByType('Tag')), [lookupCtx.lookups]);

    const userOptions = useMemo(
        () => toUserOptions(usersProp ?? userCtx.users ?? []),
        [usersProp, userCtx.users]
    );
    const teamOptions = useMemo(
        () => toTeamOptions(teamsProp ?? userCtx.teams ?? []),
        [teamsProp, userCtx.teams]
    );

    const activeCount = useMemo(() => countActiveLeadFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<LeadFilters> | SavedCustomView<LeadFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeLeadFilters({ ...EMPTY_LEAD_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Lead Filters"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_LEAD_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_LEAD_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeLeadFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Pipeline & Intent"
                icon="git-branch-outline"
                count={(draft.intent ? 1 : 0) + (draft.stage.length ? 1 : 0) + (draft.status.length ? 1 : 0)}
            >
                <FilterChipGroup
                    label="Requirement Intent"
                    options={intentOptions}
                    selected={draft.intent}
                    multi={false}
                    onChange={(v: string) => patch({ intent: v })}
                />
                <FilterChipGroup
                    label="Lead Stage"
                    options={stageOptions}
                    selected={draft.stage}
                    multi
                    onChange={(v: string[]) => patch({ stage: v })}
                />
                <FilterChipGroup
                    label="Lead Status"
                    options={statusOptions}
                    selected={draft.status}
                    multi
                    onChange={(v: string[]) => patch({ status: v })}
                />
            </FilterSection>

            <FilterSection
                title="Property & Budget Specs"
                icon="business-outline"
                count={
                    (draft.category.length ? 1 : 0) +
                    (draft.subCategory.length ? 1 : 0) +
                    (draft.unitType.length ? 1 : 0) +
                    (draft.sizeType.length ? 1 : 0) +
                    (draft.minSize || draft.maxSize ? 1 : 0) +
                    (draft.budgetMin || draft.budgetMax ? 1 : 0)
                }
            >
                <FilterChipGroup
                    label="Category"
                    options={categoryOptions}
                    selected={draft.category}
                    multi
                    onChange={(v: string[]) => patch({ category: v, subCategory: [] })}
                />
                {subCategoryOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Sub-Category"
                        options={subCategoryOptions}
                        selected={draft.subCategory}
                        onChange={(v) => patch({ subCategory: v })}
                    />
                )}
                {unitTypeOptions.length > 0 && (
                    <FilterChipGroup
                        label="Unit Type"
                        options={unitTypeOptions}
                        selected={draft.unitType}
                        multi
                        onChange={(v: string[]) => patch({ unitType: v })}
                    />
                )}
                {sizeTypeOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Size / Configuration"
                        options={sizeTypeOptions}
                        selected={draft.sizeType}
                        onChange={(v) => patch({ sizeType: v })}
                    />
                )}
                <FilterRangeRow
                    label="Size Range (Sq.Ft / Sq.Yd)"
                    minValue={draft.minSize}
                    maxValue={draft.maxSize}
                    onMinChange={(v) => patch({ minSize: v })}
                    onMaxChange={(v) => patch({ maxSize: v })}
                    minPlaceholder="Min Size"
                    maxPlaceholder="Max Size"
                />
                <FilterRangeRow
                    label="Budget Range (INR ₹)"
                    minValue={draft.budgetMin}
                    maxValue={draft.budgetMax}
                    onMinChange={(v) => patch({ budgetMin: v })}
                    onMaxChange={(v) => patch({ budgetMax: v })}
                    minPlaceholder="Min Budget (₹)"
                    maxPlaceholder="Max Budget (₹)"
                    unitOptions={BUDGET_RANGE_UNITS}
                    selectedUnit={draft.budgetMax}
                    onUnitChange={(u) => patch({ budgetMax: draft.budgetMax === u ? '' : u })}
                />
            </FilterSection>

            <FilterSection
                title="Location, Project & Orientation"
                icon="location-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.project.length ? 1 : 0) +
                    (draft.locCity.length ? 1 : 0) +
                    (draft.location ? 1 : 0) +
                    (draft.direction.length ? 1 : 0) +
                    (draft.facing.length ? 1 : 0) +
                    (draft.roadWidth.length ? 1 : 0)
                }
            >
                {projectOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Preferred Projects"
                        options={projectOptions}
                        selected={draft.project}
                        onChange={(v) => patch({ project: v })}
                    />
                )}
                {cityOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Preferred Cities"
                        options={cityOptions}
                        selected={draft.locCity}
                        onChange={(v) => patch({ locCity: v })}
                    />
                )}
                <View style={styles.textFieldWrap}>
                    <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>Sector / Locality Keyword</Text>
                    <TextInput
                        value={draft.location}
                        onChangeText={(v) => patch({ location: v })}
                        placeholder="e.g. Sector 29, Alpha, Model Town..."
                        placeholderTextColor={ft.mutedText}
                        style={[styles.textInput, { color: ft.primaryText, borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                    />
                </View>
                <FilterChipGroup label="Direction" options={directionOptions} selected={draft.direction} multi onChange={(v: string[]) => patch({ direction: v })} />
                <FilterChipGroup label="Facing" options={facingOptions} selected={draft.facing} multi onChange={(v: string[]) => patch({ facing: v })} />
                <FilterChipGroup label="Road Width" options={roadWidthOptions} selected={draft.roadWidth} multi onChange={(v: string[]) => patch({ roadWidth: v })} />
            </FilterSection>

            <FilterSection
                title="Source & Attribution"
                icon="megaphone-outline"
                collapsible
                defaultExpanded={false}
                count={(draft.source.length ? 1 : 0) + (draft.subSource.length ? 1 : 0) + (draft.campaign.length ? 1 : 0)}
            >
                <FilterSearchableMultiSelect label="Source" options={sourceOptions} selected={draft.source} onChange={(v) => patch({ source: v, subSource: [] })} />
                {subSourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Sub-Source" options={subSourceOptions} selected={draft.subSource} onChange={(v) => patch({ subSource: v })} />
                )}
                {campaignOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Campaign" options={campaignOptions} selected={draft.campaign} onChange={(v) => patch({ campaign: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Lead Intelligence & Qualification"
                icon="sparkles-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.scoreBand.length ? 1 : 0) +
                    (draft.leadClassification.length ? 1 : 0) +
                    (draft.timeline.length ? 1 : 0) +
                    (draft.funding.length ? 1 : 0) +
                    (draft.tags.length ? 1 : 0)
                }
            >
                <FilterChipGroup label="Score Band" options={LEAD_SCORE_BAND_OPTIONS} selected={draft.scoreBand} multi onChange={(v: string[]) => patch({ scoreBand: v })} />
                <FilterChipGroup label="Classification" options={LEAD_CLASSIFICATION_OPTIONS} selected={draft.leadClassification} multi onChange={(v: string[]) => patch({ leadClassification: v })} />
                <FilterChipGroup label="Purchase Timeline" options={LEAD_TIMELINE_OPTIONS} selected={draft.timeline} multi onChange={(v: string[]) => patch({ timeline: v })} />
                <FilterChipGroup label="Funding Mode" options={fundingOptions} selected={draft.funding} multi onChange={(v: string[]) => patch({ funding: v })} />
                {tagOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Tags" options={tagOptions} selected={draft.tags} onChange={(v) => patch({ tags: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Assignment, Activity & Compliance"
                icon="shield-checkmark-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.assignedTo.length ? 1 : 0) +
                    (draft.teams.length ? 1 : 0) +
                    (draft.visibleTo.length ? 1 : 0) +
                    (draft.activityFilter ? 1 : 0) +
                    (draft.reachability.length ? 1 : 0) +
                    (draft.consentOptOut.length ? 1 : 0) +
                    (draft.crmLinkage.length ? 1 : 0) +
                    (draft.atRisk ? 1 : 0) +
                    (draft.nri ? 1 : 0) +
                    (draft.showDormant ? 1 : 0) +
                    (draft.datePreset || draft.createdFrom || draft.createdTo ? 1 : 0)
                }
            >
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.teams} onChange={(v) => patch({ teams: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned Agent" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
                <FilterChipGroup label="Visibility" options={VISIBLE_TO_OPTIONS} selected={draft.visibleTo} multi onChange={(v: string[]) => patch({ visibleTo: v })} />
                <FilterChipGroup label="Activity Health" options={LEAD_ACTIVITY_OPTIONS} selected={draft.activityFilter} multi={false} onChange={(v: string) => patch({ activityFilter: v })} />
                <FilterChipGroup label="Reachability" options={LEAD_REACHABILITY_OPTIONS} selected={draft.reachability} multi onChange={(v: string[]) => patch({ reachability: v })} />
                <FilterChipGroup label="Consent / Opt-Out" options={LEAD_CONSENT_OPTIONS} selected={draft.consentOptOut} multi onChange={(v: string[]) => patch({ consentOptOut: v })} />
                <FilterChipGroup label="CRM Linkage" options={LEAD_CRM_LINKAGE_OPTIONS} selected={draft.crmLinkage} multi onChange={(v: string[]) => patch({ crmLinkage: v })} />

                <View style={[styles.toggleRow, { borderColor: ft.cardBorder }]}>
                    <Text style={[styles.toggleLabel, { color: ft.primaryText }]}>At Risk SLA Leads Only</Text>
                    <Switch value={draft.atRisk === 'true'} onValueChange={(v) => patch({ atRisk: v ? 'true' : '' })} />
                </View>
                <View style={[styles.toggleRow, { borderColor: ft.cardBorder }]}>
                    <Text style={[styles.toggleLabel, { color: ft.primaryText }]}>NRI Leads Only</Text>
                    <Switch value={draft.nri === 'true'} onValueChange={(v) => patch({ nri: v ? 'true' : '' })} />
                </View>
                <View style={[styles.toggleRow, { borderColor: ft.cardBorder }]}>
                    <Text style={[styles.toggleLabel, { color: ft.primaryText }]}>Include Dormant Leads</Text>
                    <Switch value={draft.showDormant} onValueChange={(v) => patch({ showDormant: v })} />
                </View>

                <FilterDateSection
                    presets={LEAD_DATE_PRESETS}
                    datePreset={draft.datePreset}
                    dateFrom={draft.createdFrom}
                    dateTo={draft.createdTo}
                    onSelectPreset={(p) => patch({ datePreset: p, createdFrom: '', createdTo: '' })}
                    onFromChange={(v) => patch({ createdFrom: v, datePreset: '' })}
                    onToChange={(v) => patch({ createdTo: v, datePreset: '' })}
                />
            </FilterSection>
        </FilterModalShell>
    );
}

const styles = StyleSheet.create({
    textFieldWrap: { gap: 6 },
    fieldLabel: { fontSize: 12, fontWeight: '700' },
    textInput: {
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 13.5,
        fontWeight: '600',
    },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 8,
        borderTopWidth: 1,
    },
    toggleLabel: { fontSize: 13, fontWeight: '700' },
});
