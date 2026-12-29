import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useLookup } from '@/context/LookupContext';
import { useUsers } from '@/context/UserContext';
import { useFormTheme } from '@/components/form/FormPrimitives';
import { getDealBlocks } from '@/services/deals.service';
import { getProjects } from '@/services/projects.service';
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
    BUILT_IN_DEAL_PRESETS,
    DEAL_ACTIVITY_OPTIONS,
    DEAL_DATE_PRESETS,
    DEAL_PRICE_UNITS,
    DEAL_SCORE_BAND_OPTIONS,
    DEAL_SIZE_UNITS,
    DEAL_STAGE_OPTIONS,
    DEAL_VERIFICATION_OPTIONS,
    DealFilters,
    EMPTY_DEAL_FILTERS,
    countActiveDealFilters,
    sanitizeDealFilters,
} from '@/utils/dealFilterUtils';
import {
    filterCascadingLookups,
    toLookupOptions,
    toProjectNameOptions,
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_deal_saved_filter_views_v1';

const DEAL_INTENT_OPTIONS: FilterOption[] = [
    { value: 'Sell', label: 'For Sell' },
    { value: 'Rent', label: 'For Rent' },
    { value: 'Lease', label: 'For Lease' },
];

const HAS_LEADS_OPTIONS: FilterOption[] = [
    { value: 'with_leads', label: 'With Matched Leads' },
    { value: 'without_leads', label: 'No Leads Matched' },
];

const NEGOTIABLE_OPTIONS: FilterOption[] = [
    { value: 'true', label: 'Negotiable Only' },
    { value: 'fixed', label: 'Fixed Price' },
];

const PUBLISHED_OPTIONS: FilterOption[] = [
    { value: 'published', label: 'Live on Website' },
    { value: 'unpublished', label: 'Unpublished' },
];

const MANDATE_OPTIONS: FilterOption[] = [
    { value: 'Exclusive', label: 'Exclusive' },
    { value: 'Semi-Exclusive', label: 'Semi-Exclusive' },
    { value: 'Open', label: 'Open' },
];

const HEARTBEAT_OPTIONS: FilterOption[] = [
    { value: 'Active', label: 'Active' },
    { value: 'Paused', label: 'Paused' },
    { value: 'Overdue', label: 'Overdue' },
    { value: 'Expired', label: 'Expired' },
];

const TENANT_TYPE_OPTIONS: FilterOption[] = [
    { value: 'Family', label: 'Family' },
    { value: 'Bachelor', label: 'Bachelor' },
    { value: 'Corporate', label: 'Corporate' },
    { value: 'Any', label: 'Any' },
];

interface DealFilterModalProps {
    visible: boolean;
    filters: DealFilters;
    projects?: any[];
    users?: any[];
    teams?: any[];
    onApply: (next: DealFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function DealFilterModal({
    visible,
    filters,
    projects: projectsProp,
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: DealFilterModalProps) {
    const ft = useFormTheme();
    const lookupCtx = (useLookup() as any) || {};
    const userCtx = (useUsers() as any) || {};
    const getByType = (t: string): any[] =>
        typeof lookupCtx.getLookupsByType === 'function' ? (lookupCtx.getLookupsByType(t) || []) : [];
    const propertyConfig = lookupCtx.propertyConfig || {};

    const [draft, setDraft] = useState<DealFilters>(() => sanitizeDealFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [projectsList, setProjectsList] = useState<any[]>(projectsProp || []);
    const [dynamicBlocks, setDynamicBlocks] = useState<string[]>([]);
    const { savedViews, saveView, deleteView } = useSavedFilterViews<DealFilters>(SAVED_VIEWS_KEY, sanitizeDealFilters);

    useEffect(() => {
        if (!visible) return;
        setDraft(sanitizeDealFilters(filters));
        setActivePresetId('');
        if (!projectsProp || projectsProp.length === 0) {
            let active = true;
            getProjects({ view: 'compact', includeFacets: false, limit: '500' })
                .then((res) => {
                    if (!active) return;
                    const list = res?.records || res?.data || (Array.isArray(res) ? res : []);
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

    useEffect(() => {
        if (!visible || draft.project.length === 0) {
            setDynamicBlocks([]);
            return;
        }
        let active = true;
        getDealBlocks(draft.project)
            .then((blocks) => {
                if (active) setDynamicBlocks(Array.isArray(blocks) ? blocks : []);
            })
            .catch(() => {
                if (active) setDynamicBlocks([]);
            });
        return () => {
            active = false;
        };
    }, [visible, draft.project]);

    const patch = (next: Partial<DealFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const categoryOptions = useMemo(() => {
        const cfgCats = Object.keys(propertyConfig || {}).map((name) => ({ lookup_value: name }));
        return toLookupOptions(
            cfgCats.length > 0 ? cfgCats : getByType('Category'),
            { fallbackLabels: ['Residential', 'Commercial', 'Industrial', 'Agricultural'] }
        );
    }, [propertyConfig, lookupCtx.lookups]);

    const subCategoryOptions = useMemo(() => {
        if (propertyConfig && draft.category.length > 0) {
            const matched: string[] = [];
            draft.category.forEach((cat) => {
                const subMap = propertyConfig[cat]?.subCategories || propertyConfig[cat]?.subTypes;
                if (Array.isArray(subMap)) {
                    subMap.forEach((s: any) => matched.push(typeof s === 'string' ? s : s?.name || s?.lookup_value || ''));
                } else if (subMap && typeof subMap === 'object') {
                    Object.keys(subMap).forEach((k) => matched.push(k));
                }
            });
            if (matched.length > 0) return toLookupOptions([], { fallbackLabels: matched });
        }
        return toLookupOptions(filterCascadingLookups(getByType('SubCategory'), draft.category));
    }, [propertyConfig, draft.category, lookupCtx.lookups]);

    const unitTypeOptions = useMemo(() => toLookupOptions(getByType('UnitType')), [lookupCtx.lookups]);
    const builtupOptions = useMemo(() => toLookupOptions(getByType('BuiltupType')), [lookupCtx.lookups]);
    const sizeTypeOptions = useMemo(() => toLookupOptions(getByType('Size')), [lookupCtx.lookups]);
    const projectOptions = useMemo(() => toProjectNameOptions(projectsList), [projectsList]);
    const blockOptions = useMemo(
        () => dynamicBlocks.map((b) => ({ value: b, label: b })),
        [dynamicBlocks]
    );
    const directionOptions = useMemo(() => toLookupOptions(getByType('Direction')), [lookupCtx.lookups]);
    const facingOptions = useMemo(() => toLookupOptions(getByType('Facing')), [lookupCtx.lookups]);
    const roadWidthOptions = useMemo(() => toLookupOptions(getByType('RoadWidth')), [lookupCtx.lookups]);
    const dealTypeOptions = useMemo(() => toLookupOptions(getByType('DealType')), [lookupCtx.lookups]);
    const transactionTypeOptions = useMemo(() => toLookupOptions(getByType('TransactionType')), [lookupCtx.lookups]);
    const sourceOptions = useMemo(() => toLookupOptions(getByType('Source')), [lookupCtx.lookups]);
    const tagOptions = useMemo(() => toLookupOptions(getByType('Tag')), [lookupCtx.lookups]);
    const userOptions = useMemo(() => toUserOptions(usersProp ?? userCtx.users ?? []), [usersProp, userCtx.users]);
    const teamOptions = useMemo(() => toTeamOptions(teamsProp ?? userCtx.teams ?? []), [teamsProp, userCtx.teams]);

    const activeCount = useMemo(() => countActiveDealFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<DealFilters> | SavedCustomView<DealFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeDealFilters({ ...EMPTY_DEAL_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Deal Filters"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_DEAL_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_DEAL_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeDealFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Intent, Pipeline Stage & Health"
                icon="wallet-outline"
                count={
                    (draft.intent ? 1 : 0) +
                    (draft.stage.length ? 1 : 0) +
                    (draft.scoreBand.length ? 1 : 0) +
                    (draft.verificationStatus.length ? 1 : 0) +
                    (draft.isPublished ? 1 : 0) +
                    (draft.hasLeads ? 1 : 0)
                }
            >
                <FilterChipGroup label="Deal Intent" options={DEAL_INTENT_OPTIONS} selected={draft.intent} multi={false} onChange={(v: string) => patch({ intent: v })} />
                <FilterChipGroup label="Pipeline Stage" options={DEAL_STAGE_OPTIONS} selected={draft.stage} multi onChange={(v: string[]) => patch({ stage: v })} />
                <FilterChipGroup label="Score Band" options={DEAL_SCORE_BAND_OPTIONS} selected={draft.scoreBand} multi onChange={(v: string[]) => patch({ scoreBand: v })} />
                <FilterChipGroup label="Authority / Verification" options={DEAL_VERIFICATION_OPTIONS} selected={draft.verificationStatus} multi onChange={(v: string[]) => patch({ verificationStatus: v })} />
                <FilterChipGroup label="Website Publication" options={PUBLISHED_OPTIONS} selected={draft.isPublished} multi={false} onChange={(v: string) => patch({ isPublished: v })} />
                <FilterChipGroup label="Lead Matching" options={HAS_LEADS_OPTIONS} selected={draft.hasLeads} multi={false} onChange={(v: string) => patch({ hasLeads: v })} />
            </FilterSection>

            <FilterSection
                title="Property, Size & Orientation"
                icon="business-outline"
                count={
                    (draft.category.length ? 1 : 0) +
                    (draft.subCategory.length ? 1 : 0) +
                    (draft.unitType.length ? 1 : 0) +
                    (draft.builtupType.length ? 1 : 0) +
                    (draft.sizeType.length ? 1 : 0) +
                    (draft.minSize || draft.maxSize ? 1 : 0) +
                    (draft.project.length ? 1 : 0) +
                    (draft.block.length ? 1 : 0) +
                    (draft.location ? 1 : 0)
                }
            >
                <FilterChipGroup label="Category" options={categoryOptions} selected={draft.category} multi onChange={(v: string[]) => patch({ category: v, subCategory: [] })} />
                {subCategoryOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Sub-Category" options={subCategoryOptions} selected={draft.subCategory} onChange={(v) => patch({ subCategory: v })} />
                )}
                {unitTypeOptions.length > 0 && (
                    <FilterChipGroup label="Unit Type" options={unitTypeOptions} selected={draft.unitType} multi onChange={(v: string[]) => patch({ unitType: v })} />
                )}
                {builtupOptions.length > 0 && (
                    <FilterChipGroup label="Built-up Type" options={builtupOptions} selected={draft.builtupType} multi onChange={(v: string[]) => patch({ builtupType: v })} />
                )}
                {sizeTypeOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Size Config" options={sizeTypeOptions} selected={draft.sizeType} onChange={(v) => patch({ sizeType: v })} />
                )}
                <FilterRangeRow
                    label="Area Size Range"
                    minValue={draft.minSize}
                    maxValue={draft.maxSize}
                    onMinChange={(v) => patch({ minSize: v })}
                    onMaxChange={(v) => patch({ maxSize: v })}
                    minPlaceholder="Min Size"
                    maxPlaceholder="Max Size"
                    unitOptions={DEAL_SIZE_UNITS}
                    selectedUnit={draft.sizeUnit}
                    onUnitChange={(u) => patch({ sizeUnit: u })}
                />
                {projectOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Project"
                        options={projectOptions}
                        selected={draft.project}
                        onChange={(v) => patch({ project: v, block: [] })}
                    />
                )}
                {blockOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Block" options={blockOptions} selected={draft.block} onChange={(v) => patch({ block: v })} />
                )}
                <View style={styles.textFieldWrap}>
                    <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>Location Keyword</Text>
                    <TextInput
                        value={draft.location}
                        onChangeText={(v) => patch({ location: v })}
                        placeholder="e.g. Sector 29, Kurukshetra..."
                        placeholderTextColor={ft.mutedText}
                        style={[styles.textInput, { color: ft.primaryText, borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                    />
                </View>
                <FilterChipGroup label="Direction" options={directionOptions} selected={draft.direction} multi onChange={(v: string[]) => patch({ direction: v })} />
                <FilterChipGroup label="Facing" options={facingOptions} selected={draft.facing} multi onChange={(v: string[]) => patch({ facing: v })} />
                <FilterChipGroup label="Road Width" options={roadWidthOptions} selected={draft.roadWidth} multi onChange={(v: string[]) => patch({ roadWidth: v })} />
            </FilterSection>

            <FilterSection
                title="Price, Rate & Commercials"
                icon="cash-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.minPrice || draft.maxPrice ? 1 : 0) +
                    (draft.minRate || draft.maxRate ? 1 : 0) +
                    (draft.negotiable ? 1 : 0) +
                    (draft.dealType.length ? 1 : 0) +
                    (draft.transactionType.length ? 1 : 0)
                }
            >
                <FilterRangeRow
                    label="Asking Price Range"
                    minValue={draft.minPrice}
                    maxValue={draft.maxPrice}
                    onMinChange={(v) => patch({ minPrice: v })}
                    onMaxChange={(v) => patch({ maxPrice: v })}
                    minPlaceholder="Min Price"
                    maxPlaceholder="Max Price"
                    unitOptions={DEAL_PRICE_UNITS}
                    selectedUnit={draft.priceUnit}
                    onUnitChange={(u) => patch({ priceUnit: u })}
                />
                <FilterRangeRow
                    label="Rate per Unit (₹)"
                    minValue={draft.minRate}
                    maxValue={draft.maxRate}
                    onMinChange={(v) => patch({ minRate: v })}
                    onMaxChange={(v) => patch({ maxRate: v })}
                    minPlaceholder="Min Rate"
                    maxPlaceholder="Max Rate"
                />
                <FilterChipGroup label="Pricing Nature" options={NEGOTIABLE_OPTIONS} selected={draft.negotiable} multi={false} onChange={(v: string) => patch({ negotiable: v })} />
                {dealTypeOptions.length > 0 && (
                    <FilterChipGroup label="Deal Type" options={dealTypeOptions} selected={draft.dealType} multi onChange={(v: string[]) => patch({ dealType: v })} />
                )}
                {transactionTypeOptions.length > 0 && (
                    <FilterChipGroup label="Transaction Type" options={transactionTypeOptions} selected={draft.transactionType} multi onChange={(v: string[]) => patch({ transactionType: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Team, Source, Rental & Dates"
                icon="calendar-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.team.length ? 1 : 0) +
                    (draft.assignedTo.length ? 1 : 0) +
                    (draft.source.length ? 1 : 0) +
                    (draft.tags.length ? 1 : 0) +
                    (draft.activityFilter.length ? 1 : 0) +
                    (draft.mandateType.length ? 1 : 0) +
                    (draft.heartbeatStatus.length ? 1 : 0) +
                    (draft.tenantType.length ? 1 : 0) +
                    (draft.datePreset || draft.createdFrom || draft.createdTo ? 1 : 0)
                }
            >
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.team} onChange={(v) => patch({ team: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned RM" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
                {sourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Source" options={sourceOptions} selected={draft.source} onChange={(v) => patch({ source: v })} />
                )}
                {tagOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Tags" options={tagOptions} selected={draft.tags} onChange={(v) => patch({ tags: v })} />
                )}
                <FilterChipGroup label="Activity Health" options={DEAL_ACTIVITY_OPTIONS} selected={draft.activityFilter} multi onChange={(v: string[]) => patch({ activityFilter: v })} />
                <FilterChipGroup label="Rental Mandate" options={MANDATE_OPTIONS} selected={draft.mandateType} multi onChange={(v: string[]) => patch({ mandateType: v })} />
                <FilterChipGroup label="Rental Heartbeat" options={HEARTBEAT_OPTIONS} selected={draft.heartbeatStatus} multi onChange={(v: string[]) => patch({ heartbeatStatus: v })} />
                <FilterChipGroup label="Preferred Tenant" options={TENANT_TYPE_OPTIONS} selected={draft.tenantType} multi onChange={(v: string[]) => patch({ tenantType: v })} />
                <FilterDateSection
                    presets={DEAL_DATE_PRESETS}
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
});
