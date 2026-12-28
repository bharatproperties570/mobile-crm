import React, { useEffect, useMemo, useState } from 'react';
import { useLookup } from '@/context/LookupContext';
import { useUsers } from '@/context/UserContext';
import { getCompanyGroups } from '@/services/companyGroups.service';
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
    BUILT_IN_COMPANY_PRESETS,
    COMPANY_ACTIVITY_OPTIONS,
    COMPANY_AGREEMENT_OPTIONS,
    COMPANY_DATE_PRESETS,
    COMPANY_EMPLOYEES_COUNT_OPTIONS,
    COMPANY_REACHABILITY_OPTIONS,
    COMPANY_RELATIONSHIP_OPTIONS,
    CompanyFilters,
    EMPTY_COMPANY_FILTERS,
    countActiveCompanyFilters,
    sanitizeCompanyFilters,
} from '@/utils/companyFilterUtils';
import {
    filterCascadingLookups,
    toLookupOptions,
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_company_saved_filter_views_v1';

const BOOLEAN_YES_NO: FilterOption[] = [
    { value: 'true', label: 'Yes' },
    { value: 'false', label: 'No' },
];

const VISIBLE_TO_OPTIONS: FilterOption[] = [
    { value: 'Public', label: 'Public' },
    { value: 'Team', label: 'Team' },
    { value: 'Private', label: 'Private' },
    { value: 'Everyone', label: 'Everyone' },
];

interface CompanyFilterModalProps {
    visible: boolean;
    filters: CompanyFilters;
    users?: any[];
    teams?: any[];
    onApply: (next: CompanyFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function CompanyFilterModal({
    visible,
    filters,
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: CompanyFilterModalProps) {
    const lookupCtx = (useLookup() as any) || {};
    const userCtx = (useUsers() as any) || {};
    const getByType = (t: string): any[] =>
        typeof lookupCtx.getLookupsByType === 'function' ? (lookupCtx.getLookupsByType(t) || []) : [];

    const [draft, setDraft] = useState<CompanyFilters>(() => sanitizeCompanyFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [companyGroups, setCompanyGroups] = useState<any[]>([]);
    const { savedViews, saveView, deleteView } = useSavedFilterViews<CompanyFilters>(
        SAVED_VIEWS_KEY,
        sanitizeCompanyFilters
    );

    useEffect(() => {
        if (!visible) return;
        setDraft(sanitizeCompanyFilters(filters));
        setActivePresetId('');
        let active = true;
        getCompanyGroups()
            .then((res) => {
                if (!active) return;
                const list = res?.data?.data || res?.data?.groups || res?.data || [];
                setCompanyGroups(Array.isArray(list) ? list : []);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [visible, filters]);

    const patch = (next: Partial<CompanyFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const groupOptions = useMemo(
        () =>
            companyGroups
                .filter((g) => g?._id && g?.name)
                .map((g) => ({ value: String(g._id), label: String(g.name) })),
        [companyGroups]
    );
    const relationshipOptions = useMemo(
        () =>
            toLookupOptions(getByType('RelationshipType'), {
                fallbackLabels: COMPANY_RELATIONSHIP_OPTIONS.map((o) => o.label),
            }),
        [lookupCtx.lookups]
    );
    const industryOptions = useMemo(() => toLookupOptions(getByType('Industry')), [lookupCtx.lookups]);
    const companyTypeOptions = useMemo(() => toLookupOptions(getByType('CompanyType')), [lookupCtx.lookups]);
    const sourceOptions = useMemo(() => toLookupOptions(getByType('Source')), [lookupCtx.lookups]);
    const subSourceOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('SubSource'), draft.source)),
        [draft.source, lookupCtx.lookups]
    );
    const stateOptions = useMemo(() => toLookupOptions(getByType('State')), [lookupCtx.lookups]);
    const cityOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('City'), draft.state)),
        [draft.state, lookupCtx.lookups]
    );
    const locationOptions = useMemo(
        () =>
            toLookupOptions(
                filterCascadingLookups([...getByType('Location'), ...getByType('Area'), ...getByType('Locality')], draft.city)
            ),
        [draft.city, lookupCtx.lookups]
    );
    const pincodeOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('Pincode'), draft.city)),
        [draft.city, lookupCtx.lookups]
    );
    const userOptions = useMemo(() => toUserOptions(usersProp ?? userCtx.users ?? []), [usersProp, userCtx.users]);
    const teamOptions = useMemo(() => toTeamOptions(teamsProp ?? userCtx.teams ?? []), [teamsProp, userCtx.teams]);

    const activeCount = useMemo(() => countActiveCompanyFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<CompanyFilters> | SavedCustomView<CompanyFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeCompanyFilters({ ...EMPTY_COMPANY_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Company Filters"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_COMPANY_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_COMPANY_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeCompanyFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Classification & Groups"
                icon="business-outline"
                count={
                    (draft.groups.length ? 1 : 0) +
                    (draft.relationshipType.length ? 1 : 0) +
                    (draft.companyType.length ? 1 : 0) +
                    (draft.industry.length ? 1 : 0) +
                    (draft.employeesCount.length ? 1 : 0)
                }
            >
                {groupOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Company Groups" options={groupOptions} selected={draft.groups} onChange={(v) => patch({ groups: v })} />
                )}
                <FilterChipGroup label="Relationship Type" options={relationshipOptions} selected={draft.relationshipType} multi onChange={(v: string[]) => patch({ relationshipType: v })} />
                {companyTypeOptions.length > 0 && (
                    <FilterChipGroup label="Company Type" options={companyTypeOptions} selected={draft.companyType} multi onChange={(v: string[]) => patch({ companyType: v })} />
                )}
                {industryOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Industry" options={industryOptions} selected={draft.industry} onChange={(v) => patch({ industry: v })} />
                )}
                <FilterChipGroup label="Employee Strength" options={COMPANY_EMPLOYEES_COUNT_OPTIONS} selected={draft.employeesCount} multi onChange={(v: string[]) => patch({ employeesCount: v })} />
            </FilterSection>

            <FilterSection
                title="Partner Lifecycle & Compliance"
                icon="shield-checkmark-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.commissionAgreementStatus.length ? 1 : 0) +
                    (draft.isVerifiedBroker ? 1 : 0) +
                    (draft.isPreferredPartner ? 1 : 0)
                }
            >
                <FilterChipGroup label="Commission Agreement" options={COMPANY_AGREEMENT_OPTIONS} selected={draft.commissionAgreementStatus} multi onChange={(v: string[]) => patch({ commissionAgreementStatus: v })} />
                <FilterChipGroup label="Verified Broker" options={BOOLEAN_YES_NO} selected={draft.isVerifiedBroker} multi={false} onChange={(v: string) => patch({ isVerifiedBroker: v })} />
                <FilterChipGroup label="Preferred Partner" options={BOOLEAN_YES_NO} selected={draft.isPreferredPartner} multi={false} onChange={(v: string) => patch({ isPreferredPartner: v })} />
            </FilterSection>

            <FilterSection
                title="Office Address Hierarchy"
                icon="location-outline"
                collapsible
                defaultExpanded={false}
                count={(draft.state.length ? 1 : 0) + (draft.city.length ? 1 : 0) + (draft.location.length ? 1 : 0) + (draft.pincode.length ? 1 : 0)}
            >
                {stateOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="State" options={stateOptions} selected={draft.state} onChange={(v) => patch({ state: v, city: [] })} />
                )}
                {cityOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="City" options={cityOptions} selected={draft.city} onChange={(v) => patch({ city: v })} />
                )}
                {locationOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Locality / Area" options={locationOptions} selected={draft.location} onChange={(v) => patch({ location: v })} />
                )}
                {pincodeOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Pincode" options={pincodeOptions} selected={draft.pincode} onChange={(v) => patch({ pincode: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Source, Ownership & Reachability"
                icon="people-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.source.length ? 1 : 0) +
                    (draft.subSource.length ? 1 : 0) +
                    (draft.teams.length ? 1 : 0) +
                    (draft.assignedTo.length ? 1 : 0) +
                    (draft.visibleTo.length ? 1 : 0) +
                    (draft.reachability.length ? 1 : 0) +
                    (draft.activityFilter ? 1 : 0) +
                    (draft.datePreset || draft.createdFrom || draft.createdTo ? 1 : 0)
                }
            >
                {sourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Source" options={sourceOptions} selected={draft.source} onChange={(v) => patch({ source: v, subSource: [] })} />
                )}
                {subSourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Sub-Source" options={subSourceOptions} selected={draft.subSource} onChange={(v) => patch({ subSource: v })} />
                )}
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.teams} onChange={(v) => patch({ teams: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned Owner" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
                <FilterChipGroup label="Visibility" options={VISIBLE_TO_OPTIONS} selected={draft.visibleTo} multi onChange={(v: string[]) => patch({ visibleTo: v })} />
                <FilterChipGroup label="Reachability & GST" options={COMPANY_REACHABILITY_OPTIONS} selected={draft.reachability} multi onChange={(v: string[]) => patch({ reachability: v })} />
                <FilterChipGroup label="Activity Health" options={COMPANY_ACTIVITY_OPTIONS} selected={draft.activityFilter} multi={false} onChange={(v: string) => patch({ activityFilter: v })} />
                <FilterDateSection
                    presets={COMPANY_DATE_PRESETS}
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
