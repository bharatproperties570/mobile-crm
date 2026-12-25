import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useLookup } from '@/context/LookupContext';
import { useUsers } from '@/context/UserContext';
import { useFormTheme } from '@/components/form/FormPrimitives';
import { getCompanies } from '@/services/companies.service';
import {
    BuiltinPreset,
    FilterChipGroup,
    FilterModalShell,
    FilterOption,
    FilterSearchableMultiSelect,
    FilterSection,
    SavedCustomView,
} from '@/components/filter/EnterpriseFilterPrimitives';
import {
    BUILT_IN_PROJECT_PRESETS,
    EMPTY_PROJECT_FILTERS,
    PROJECT_DEAL_ACTIVITY_OPTIONS,
    PROJECT_INVENTORY_HEALTH_OPTIONS,
    PROJECT_READINESS_OPTIONS,
    PROJECT_STATUS_OPTIONS,
    ProjectFilters,
    countActiveProjectFilters,
    sanitizeProjectFilters,
} from '@/utils/projectFilterUtils';
import {
    filterCascadingLookups,
    toLookupOptions,
    toTeamOptions,
    toUserOptions,
    useSavedFilterViews,
} from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_project_saved_filter_views_v1';

const PUBLISHED_OPTIONS: FilterOption[] = [
    { value: 'true', label: 'Published Live' },
    { value: 'false', label: 'Unpublished' },
];

const RERA_OPTIONS: FilterOption[] = [
    { value: 'registered', label: 'RERA Registered' },
    { value: 'unregistered', label: 'No RERA No.' },
];

const BLOCKS_OPTIONS: FilterOption[] = [
    { value: 'true', label: 'Has Blocks' },
    { value: 'false', label: 'No Blocks' },
];

interface ProjectFilterModalProps {
    visible: boolean;
    filters: ProjectFilters;
    projects?: any[];
    users?: any[];
    teams?: any[];
    onApply: (next: ProjectFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function ProjectFilterModal({
    visible,
    filters,
    projects = [],
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: ProjectFilterModalProps) {
    const ft = useFormTheme();
    const lookupCtx = (useLookup() as any) || {};
    const userCtx = (useUsers() as any) || {};
    const getByType = (t: string): any[] =>
        typeof lookupCtx.getLookupsByType === 'function' ? (lookupCtx.getLookupsByType(t) || []) : [];
    const propertyConfig = lookupCtx.propertyConfig || {};

    const [draft, setDraft] = useState<ProjectFilters>(() => sanitizeProjectFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [companies, setCompanies] = useState<any[]>([]);
    const { savedViews, saveView, deleteView } = useSavedFilterViews<ProjectFilters>(
        SAVED_VIEWS_KEY,
        sanitizeProjectFilters
    );

    useEffect(() => {
        if (!visible) return;
        setDraft(sanitizeProjectFilters(filters));
        setActivePresetId('');
        let active = true;
        getCompanies({ limit: '500' })
            .then((res) => {
                if (!active) return;
                const list = res?.records || res?.data || (Array.isArray(res) ? res : []);
                setCompanies(Array.isArray(list) ? list : []);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [visible, filters]);

    const patch = (next: Partial<ProjectFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const statusOptions = useMemo(
        () =>
            toLookupOptions(getByType('ProjectStatus'), {
                fallbackLabels: PROJECT_STATUS_OPTIONS.map((o) => o.label),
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

    const developerOptions = useMemo(() => {
        const map = new Map<string, FilterOption>();
        companies.forEach((c) => {
            const name = String(c?.name || '').trim();
            if (!name) return;
            const id = String(c?._id || name);
            if (!map.has(name.toLowerCase())) map.set(name.toLowerCase(), { value: id, label: name });
        });
        projects.forEach((p) => {
            const devName = typeof p?.developerId === 'object' ? p.developerId?.name : p?.developerName;
            const clean = String(devName || '').trim();
            if (!clean) return;
            const val = typeof p?.developerId === 'object' ? String(p.developerId?._id || clean) : String(p?.developerId || clean);
            if (!map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), { value: val, label: clean });
        });
        return Array.from(map.values());
    }, [companies, projects]);

    const cityOptions = useMemo(() => toLookupOptions(getByType('City')), [lookupCtx.lookups]);
    const localityOptions = useMemo(
        () =>
            toLookupOptions(
                filterCascadingLookups([...getByType('Location'), ...getByType('Area'), ...getByType('Locality')], draft.city)
            ),
        [draft.city, lookupCtx.lookups]
    );
    const userOptions = useMemo(() => toUserOptions(usersProp ?? userCtx.users ?? []), [usersProp, userCtx.users]);
    const teamOptions = useMemo(() => toTeamOptions(teamsProp ?? userCtx.teams ?? []), [teamsProp, userCtx.teams]);

    const activeCount = useMemo(() => countActiveProjectFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<ProjectFilters> | SavedCustomView<ProjectFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeProjectFilters({ ...EMPTY_PROJECT_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Project Filters"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_PROJECT_PRESETS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_PROJECT_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeProjectFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Status, RERA & Publication"
                icon="layers-outline"
                count={(draft.status.length ? 1 : 0) + (draft.isPublished ? 1 : 0) + (draft.reraStatus ? 1 : 0) + (draft.hasBlocks ? 1 : 0)}
            >
                <FilterChipGroup label="Project Status" options={statusOptions} selected={draft.status} multi onChange={(v: string[]) => patch({ status: v })} />
                <FilterChipGroup label="Website Publication" options={PUBLISHED_OPTIONS} selected={draft.isPublished} multi={false} onChange={(v: string) => patch({ isPublished: v })} />
                <FilterChipGroup label="RERA Registration" options={RERA_OPTIONS} selected={draft.reraStatus} multi={false} onChange={(v: string) => patch({ reraStatus: v })} />
                <FilterChipGroup label="Blocks Structure" options={BLOCKS_OPTIONS} selected={draft.hasBlocks} multi={false} onChange={(v: string) => patch({ hasBlocks: v })} />
            </FilterSection>

            <FilterSection
                title="Category, Developer & Location"
                icon="business-outline"
                count={
                    (draft.category.length ? 1 : 0) +
                    (draft.subCategory.length ? 1 : 0) +
                    (draft.developer.length ? 1 : 0) +
                    (draft.city.length ? 1 : 0) +
                    (draft.locality.length ? 1 : 0) +
                    (draft.location ? 1 : 0)
                }
            >
                <FilterChipGroup label="Category" options={categoryOptions} selected={draft.category} multi onChange={(v: string[]) => patch({ category: v, subCategory: [] })} />
                {subCategoryOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Sub-Category" options={subCategoryOptions} selected={draft.subCategory} onChange={(v) => patch({ subCategory: v })} />
                )}
                {developerOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Developer / Builder" options={developerOptions} selected={draft.developer} onChange={(v) => patch({ developer: v })} />
                )}
                {cityOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="City" options={cityOptions} selected={draft.city} onChange={(v) => patch({ city: v })} />
                )}
                {localityOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Locality / Sector" options={localityOptions} selected={draft.locality} onChange={(v) => patch({ locality: v })} />
                )}
                <View style={styles.textFieldWrap}>
                    <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>Location Search</Text>
                    <TextInput
                        value={draft.location}
                        onChangeText={(v) => patch({ location: v })}
                        placeholder="e.g. Kurukshetra, Sector 29..."
                        placeholderTextColor={ft.mutedText}
                        style={[styles.textInput, { color: ft.primaryText, borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                    />
                </View>
            </FilterSection>

            <FilterSection
                title="Inventory Health, Deals & Readiness"
                icon="analytics-outline"
                collapsible
                defaultExpanded={false}
                count={(draft.inventoryHealth ? 1 : 0) + (draft.dealActivity ? 1 : 0) + (draft.readiness.length ? 1 : 0)}
            >
                <FilterChipGroup label="Inventory Health" options={PROJECT_INVENTORY_HEALTH_OPTIONS} selected={draft.inventoryHealth} multi={false} onChange={(v: string) => patch({ inventoryHealth: v })} />
                <FilterChipGroup label="Deal & Booking Activity" options={PROJECT_DEAL_ACTIVITY_OPTIONS} selected={draft.dealActivity} multi={false} onChange={(v: string) => patch({ dealActivity: v })} />
                <FilterChipGroup label="Marketing & Media Readiness" options={PROJECT_READINESS_OPTIONS} selected={draft.readiness} multi onChange={(v: string[]) => patch({ readiness: v })} />
            </FilterSection>

            <FilterSection
                title="Teams & Assigned Owners"
                icon="people-outline"
                collapsible
                defaultExpanded={false}
                count={(draft.teams.length ? 1 : 0) + (draft.assignedTo.length ? 1 : 0)}
            >
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.teams} onChange={(v) => patch({ teams: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned Owner" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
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
