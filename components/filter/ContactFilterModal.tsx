import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useLookup } from '@/context/LookupContext';
import { useUsers } from '@/context/UserContext';
import { useFormTheme } from '@/components/form/FormPrimitives';
import { getContactGroups } from '@/services/contacts.service';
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
    BUILT_IN_CONTACT_PRESETS,
    CONTACT_ACTIVITY_OPTIONS,
    CONTACT_CONSENT_OPTIONS,
    CONTACT_DATE_PRESETS,
    CONTACT_LINKAGE_OPTIONS,
    CONTACT_REACHABILITY_OPTIONS,
    CONTACT_ROLE_OPTIONS,
    CONTACT_STATUS_OPTIONS,
    ContactFilters,
    EMPTY_CONTACT_FILTERS,
    countActiveContactFilters,
    sanitizeContactFilters,
} from '@/utils/contactFilterUtils';
import {
    filterCascadingLookups,
    toLookupOptions,
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_contact_saved_filter_views_v1';

const CONTACT_TYPE_OPTIONS: FilterOption[] = [
    { value: 'Buyer', label: 'Buyer' },
    { value: 'Seller', label: 'Seller' },
    { value: 'Investor', label: 'Investor' },
    { value: 'Tenant', label: 'Tenant' },
    { value: 'Landlord', label: 'Landlord' },
    { value: 'Channel Partner', label: 'Channel Partner' },
    { value: 'Broker', label: 'Broker' },
];

const VISIBLE_TO_OPTIONS: FilterOption[] = [
    { value: 'Public', label: 'Public' },
    { value: 'Team', label: 'Team' },
    { value: 'Private', label: 'Private' },
    { value: 'Everyone', label: 'Everyone' },
];

interface ContactFilterModalProps {
    visible: boolean;
    filters: ContactFilters;
    users?: any[];
    teams?: any[];
    onApply: (next: ContactFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function ContactFilterModal({
    visible,
    filters,
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: ContactFilterModalProps) {
    const ft = useFormTheme();
    const lookupCtx = (useLookup() as any) || {};
    const userCtx = (useUsers() as any) || {};
    const getByType = (t: string): any[] =>
        typeof lookupCtx.getLookupsByType === 'function' ? (lookupCtx.getLookupsByType(t) || []) : [];

    const [draft, setDraft] = useState<ContactFilters>(() => sanitizeContactFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [contactGroups, setContactGroups] = useState<any[]>([]);
    const { savedViews, saveView, deleteView } = useSavedFilterViews<ContactFilters>(SAVED_VIEWS_KEY, sanitizeContactFilters);

    useEffect(() => {
        if (!visible) return;
        setDraft(sanitizeContactFilters(filters));
        setActivePresetId('');
        let active = true;
        getContactGroups()
            .then((res) => {
                if (!active) return;
                const list = Array.isArray(res) ? res : res?.data || res?.groups || [];
                setContactGroups(Array.isArray(list) ? list : []);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [visible, filters]);

    const patch = (next: Partial<ContactFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const sourceOptions = useMemo(() => toLookupOptions(getByType('Source')), [lookupCtx.lookups]);
    const subSourceOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('SubSource'), draft.source)),
        [draft.source, lookupCtx.lookups]
    );
    const campaignOptions = useMemo(() => toLookupOptions(getByType('Campaign')), [lookupCtx.lookups]);

    const profCatOptions = useMemo(() => {
        const list = getByType('ProfessionalCategory');
        return toLookupOptions(list.length > 0 ? list : getByType('ProfessionCategory'));
    }, [lookupCtx.lookups]);
    const profSubCatOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('ProfessionalSubCategory'), draft.professionCategory)),
        [draft.professionCategory, lookupCtx.lookups]
    );
    const designationOptions = useMemo(() => {
        const list = getByType('ProfessionalDesignation');
        return toLookupOptions(
            filterCascadingLookups(list.length > 0 ? list : getByType('Designation'), draft.professionSubCategory)
        );
    }, [draft.professionSubCategory, lookupCtx.lookups]);

    const countryOptions = useMemo(() => toLookupOptions(getByType('Country')), [lookupCtx.lookups]);
    const stateOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('State'), draft.country)),
        [draft.country, lookupCtx.lookups]
    );
    const cityOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('City'), draft.state)),
        [draft.state, lookupCtx.lookups]
    );
    const locationOptions = useMemo(() => {
        const merged = [...getByType('Location'), ...getByType('Area'), ...getByType('Locality')];
        return toLookupOptions(filterCascadingLookups(merged, draft.city));
    }, [draft.city, lookupCtx.lookups]);
    const tehsilOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('Tehsil'), draft.city)),
        [draft.city, lookupCtx.lookups]
    );
    const postOfficeOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('PostOffice'), draft.city)),
        [draft.city, lookupCtx.lookups]
    );
    const pincodeOptions = useMemo(
        () => toLookupOptions(filterCascadingLookups(getByType('Pincode'), draft.city)),
        [draft.city, lookupCtx.lookups]
    );

    const groupOptions = useMemo(
        () =>
            contactGroups
                .filter((g) => g?._id && g?.name)
                .map((g) => ({ value: String(g._id), label: String(g.name) })),
        [contactGroups]
    );
    const tagOptions = useMemo(() => {
        const defaults = ['VIP', 'Hot', 'Investor', 'NRI', 'Channel Partner', 'Broker', 'Direct Owner'];
        const fromLookups = toLookupOptions(getByType('Tag')).map((o) => o.label);
        const masterTags = Array.isArray(lookupCtx?.masterFields?.tags) ? lookupCtx.masterFields.tags : [];
        const fromMaster = masterTags
            .map((t: any) => (typeof t === 'string' ? t : t?.name || t?.label || t?.lookup_value || ''))
            .filter(Boolean);
        return Array.from(new Set([...fromMaster, ...fromLookups, ...defaults]));
    }, [lookupCtx.lookups, lookupCtx?.masterFields?.tags]);
    const userOptions = useMemo(() => toUserOptions(usersProp ?? userCtx.users ?? []), [usersProp, userCtx.users]);
    const teamOptions = useMemo(() => toTeamOptions(teamsProp ?? userCtx.teams ?? []), [teamsProp, userCtx.teams]);
    const activeCount = useMemo(() => countActiveContactFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<ContactFilters> | SavedCustomView<ContactFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeContactFilters({ ...EMPTY_CONTACT_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Contact Filters"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_CONTACT_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_CONTACT_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeContactFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Role, Type & Status"
                icon="person-outline"
                count={(draft.contactType ? 1 : 0) + (draft.role ? 1 : 0) + (draft.status.length ? 1 : 0)}
            >
                <FilterChipGroup label="Contact Type" options={CONTACT_TYPE_OPTIONS} selected={draft.contactType} multi={false} onChange={(v: string) => patch({ contactType: v })} />
                <FilterChipGroup label="CRM Role" options={CONTACT_ROLE_OPTIONS} selected={draft.role} multi={false} onChange={(v: string) => patch({ role: v })} />
                <FilterChipGroup label="Status" options={CONTACT_STATUS_OPTIONS} selected={draft.status} multi onChange={(v: string[]) => patch({ status: v })} />
            </FilterSection>

            <FilterSection
                title="Profession & Company"
                icon="briefcase-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.professionCategory.length ? 1 : 0) +
                    (draft.professionSubCategory.length ? 1 : 0) +
                    (draft.designation.length ? 1 : 0) +
                    (draft.company ? 1 : 0)
                }
            >
                {profCatOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Profession Category"
                        options={profCatOptions}
                        selected={draft.professionCategory}
                        onChange={(v) => patch({ professionCategory: v, professionSubCategory: [] })}
                    />
                )}
                {profSubCatOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Profession Sub-Category"
                        options={profSubCatOptions}
                        selected={draft.professionSubCategory}
                        onChange={(v) => patch({ professionSubCategory: v, designation: [] })}
                    />
                )}
                {designationOptions.length > 0 && (
                    <FilterSearchableMultiSelect
                        label="Designation"
                        options={designationOptions}
                        selected={draft.designation}
                        onChange={(v) => patch({ designation: v })}
                    />
                )}
                <View style={styles.textFieldWrap}>
                    <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>Company / Workplace</Text>
                    <TextInput
                        value={draft.company}
                        onChangeText={(v) => patch({ company: v })}
                        placeholder="Search by company name..."
                        placeholderTextColor={ft.mutedText}
                        style={[styles.textInput, { color: ft.primaryText, borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                    />
                </View>
            </FilterSection>

            <FilterSection
                title="Address Hierarchy"
                icon="location-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.country.length ? 1 : 0) +
                    (draft.state.length ? 1 : 0) +
                    (draft.city.length ? 1 : 0) +
                    (draft.location.length ? 1 : 0) +
                    (draft.tehsil.length ? 1 : 0) +
                    (draft.postOffice.length ? 1 : 0) +
                    (draft.pincode.length ? 1 : 0)
                }
            >
                {countryOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Country" options={countryOptions} selected={draft.country} onChange={(v) => patch({ country: v, state: [], city: [] })} />
                )}
                {stateOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="State" options={stateOptions} selected={draft.state} onChange={(v) => patch({ state: v, city: [] })} />
                )}
                {cityOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="City" options={cityOptions} selected={draft.city} onChange={(v) => patch({ city: v })} />
                )}
                {locationOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Locality / Sector / Area" options={locationOptions} selected={draft.location} onChange={(v) => patch({ location: v })} />
                )}
                {tehsilOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Tehsil" options={tehsilOptions} selected={draft.tehsil} onChange={(v) => patch({ tehsil: v })} />
                )}
                {postOfficeOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Post Office" options={postOfficeOptions} selected={draft.postOffice} onChange={(v) => patch({ postOffice: v })} />
                )}
                {pincodeOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Pincode" options={pincodeOptions} selected={draft.pincode} onChange={(v) => patch({ pincode: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Source, Groups & Ownership"
                icon="people-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.source.length ? 1 : 0) +
                    (draft.subSource.length ? 1 : 0) +
                    (draft.campaign.length ? 1 : 0) +
                    (draft.groups.length ? 1 : 0) +
                    (draft.teams.length ? 1 : 0) +
                    (draft.assignedTo.length ? 1 : 0) +
                    (draft.visibleTo.length ? 1 : 0) +
                    (draft.tags.length ? 1 : 0)
                }
            >
                {groupOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Contact Groups" options={groupOptions} selected={draft.groups} onChange={(v) => patch({ groups: v })} />
                )}
                {sourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Source" options={sourceOptions} selected={draft.source} onChange={(v) => patch({ source: v, subSource: [] })} />
                )}
                {subSourceOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Sub-Source" options={subSourceOptions} selected={draft.subSource} onChange={(v) => patch({ subSource: v })} />
                )}
                {campaignOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Campaign" options={campaignOptions} selected={draft.campaign} onChange={(v) => patch({ campaign: v })} />
                )}
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.teams} onChange={(v) => patch({ teams: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned Owner" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
                <FilterChipGroup label="Visibility" options={VISIBLE_TO_OPTIONS} selected={draft.visibleTo} multi onChange={(v: string[]) => patch({ visibleTo: v })} />
                {tagOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Tags" options={tagOptions} selected={draft.tags} onChange={(v) => patch({ tags: v })} />
                )}
            </FilterSection>

            <FilterSection
                title="Reachability, Linkage & Activity"
                icon="pulse-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.reachability.length ? 1 : 0) +
                    (draft.crmLinkage.length ? 1 : 0) +
                    (draft.consentOptOut.length ? 1 : 0) +
                    (draft.activityFilter ? 1 : 0) +
                    (draft.datePreset || draft.createdFrom || draft.createdTo ? 1 : 0)
                }
            >
                <FilterChipGroup label="Reachability" options={CONTACT_REACHABILITY_OPTIONS} selected={draft.reachability} multi onChange={(v: string[]) => patch({ reachability: v })} />
                <FilterChipGroup label="CRM Linkage" options={CONTACT_LINKAGE_OPTIONS} selected={draft.crmLinkage} multi onChange={(v: string[]) => patch({ crmLinkage: v })} />
                <FilterChipGroup label="Consent / Opt-Out" options={CONTACT_CONSENT_OPTIONS} selected={draft.consentOptOut} multi onChange={(v: string[]) => patch({ consentOptOut: v })} />
                <FilterChipGroup label="Activity Health" options={CONTACT_ACTIVITY_OPTIONS} selected={draft.activityFilter} multi={false} onChange={(v: string) => patch({ activityFilter: v })} />
                <FilterDateSection
                    presets={CONTACT_DATE_PRESETS}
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
