import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import api from '@/services/api';
import { useFormTheme } from '@/components/form/FormPrimitives';
import {
    BuiltinPreset,
    FilterChipGroup,
    FilterDateSection,
    FilterModalShell,
    FilterSearchableMultiSelect,
    FilterSection,
    SavedCustomView,
} from '@/components/filter/EnterpriseFilterPrimitives';
import {
    BUILT_IN_COMMUNICATION_VIEWS,
    COMM_AI_STATUS_OPTIONS,
    COMM_DIRECTION_OPTIONS,
    COMM_ENTITY_TYPE_OPTIONS,
    COMM_OUTCOME_OPTIONS,
    COMM_PLATFORM_OPTIONS,
    COMM_TIMEFRAME_OPTIONS,
    CommunicationFilters,
    EMPTY_COMMUNICATION_FILTERS,
    countActiveCommunicationFilters,
    sanitizeCommunicationFilters,
} from '@/utils/communicationFilterUtils';
import { toTeamOptions, toUserOptions, useSavedFilterViews } from '@/utils/filterOptionHelpers';

const SAVED_VIEWS_KEY = '@crm_comm_saved_filter_views_v1';

interface CommunicationFilterModalProps {
    visible: boolean;
    filters: CommunicationFilters;
    users?: any[];
    teams?: any[];
    onApply: (next: CommunicationFilters) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function CommunicationFilterModal({
    visible,
    filters,
    users: usersProp,
    teams: teamsProp,
    onApply,
    onReset,
    onClose,
}: CommunicationFilterModalProps) {
    const ft = useFormTheme();
    const [draft, setDraft] = useState<CommunicationFilters>(() => sanitizeCommunicationFilters(filters));
    const [activePresetId, setActivePresetId] = useState('');
    const [fetchedUsers, setFetchedUsers] = useState<any[]>(usersProp || []);
    const [fetchedTeams, setFetchedTeams] = useState<any[]>(teamsProp || []);
    const { savedViews, saveView, deleteView } = useSavedFilterViews<CommunicationFilters>(
        SAVED_VIEWS_KEY,
        sanitizeCommunicationFilters
    );

    useEffect(() => {
        if (!visible) return;
        setDraft(sanitizeCommunicationFilters(filters));
        setActivePresetId('');

        let active = true;
        if (!usersProp || usersProp.length === 0) {
            api.get('/users', { params: { limit: 200 } })
                .then((res) => {
                    if (!active) return;
                    const list = res.data?.users || res.data?.data || res.data?.records || (Array.isArray(res.data) ? res.data : []);
                    if (Array.isArray(list)) setFetchedUsers(list);
                })
                .catch(() => {});
        } else {
            setFetchedUsers(usersProp);
        }

        if (!teamsProp || teamsProp.length === 0) {
            api.get('/teams')
                .then((res) => {
                    if (!active) return;
                    const list = res.data?.teams || res.data?.data || res.data?.records || (Array.isArray(res.data) ? res.data : []);
                    if (Array.isArray(list)) setFetchedTeams(list);
                })
                .catch(() => {});
        } else {
            setFetchedTeams(teamsProp);
        }

        return () => {
            active = false;
        };
    }, [visible, filters, usersProp, teamsProp]);

    const patch = (next: Partial<CommunicationFilters>) => {
        setActivePresetId('');
        setDraft((prev) => ({ ...prev, ...next }));
    };

    const userOptions = useMemo(() => toUserOptions(fetchedUsers), [fetchedUsers]);
    const teamOptions = useMemo(() => toTeamOptions(fetchedTeams), [fetchedTeams]);
    const activeCount = useMemo(() => countActiveCommunicationFilters(draft), [draft]);

    const handleSelectPreset = (preset: BuiltinPreset<CommunicationFilters> | SavedCustomView<CommunicationFilters>) => {
        setActivePresetId(preset.id);
        setDraft(sanitizeCommunicationFilters({ ...EMPTY_COMMUNICATION_FILTERS, ...(preset.filters || {}) }));
    };

    return (
        <FilterModalShell
            visible={visible}
            title="Inbox Filters"
            subtitle="Filter live messaging, email, call & AI threads"
            activeCount={activeCount}
            builtinPresets={BUILT_IN_COMMUNICATION_VIEWS}
            savedViews={savedViews}
            activePresetId={activePresetId}
            onSelectPreset={handleSelectPreset}
            onSaveCustomView={(name) => setActivePresetId(saveView(name, draft))}
            onDeleteCustomView={deleteView}
            onReset={() => {
                setActivePresetId('all');
                setDraft({ ...EMPTY_COMMUNICATION_FILTERS });
                onReset();
            }}
            onApply={() => onApply(sanitizeCommunicationFilters(draft))}
            onClose={onClose}
        >
            <FilterSection
                title="Quick Flags & Direction"
                icon="chatbubbles-outline"
                count={(draft.unreadOnly ? 1 : 0) + (draft.hasAttachment ? 1 : 0) + (draft.direction.length ? 1 : 0)}
            >
                <View style={[styles.toggleRow, { borderColor: ft.cardBorder }]}>
                    <Text style={[styles.toggleLabel, { color: ft.primaryText }]}>Unread Conversations Only</Text>
                    <Switch value={draft.unreadOnly} onValueChange={(v) => patch({ unreadOnly: v })} />
                </View>
                <View style={[styles.toggleRow, { borderColor: ft.cardBorder }]}>
                    <Text style={[styles.toggleLabel, { color: ft.primaryText }]}>Has Media / Attachment</Text>
                    <Switch value={draft.hasAttachment} onValueChange={(v) => patch({ hasAttachment: v })} />
                </View>
                <FilterChipGroup
                    label="Direction"
                    options={COMM_DIRECTION_OPTIONS}
                    selected={draft.direction}
                    multi
                    onChange={(v: string[]) => patch({ direction: v })}
                />
            </FilterSection>

            <FilterSection
                title="Channel, Outcome & Entity"
                icon="layers-outline"
                count={
                    (draft.platform.length ? 1 : 0) +
                    (draft.outcome.length ? 1 : 0) +
                    (draft.entityType.length ? 1 : 0) +
                    (draft.aiStatus ? 1 : 0)
                }
            >
                <FilterChipGroup label="Platform / Gateway" options={COMM_PLATFORM_OPTIONS} selected={draft.platform} multi onChange={(v: string[]) => patch({ platform: v })} />
                <FilterChipGroup label="Message / Call Outcome" options={COMM_OUTCOME_OPTIONS} selected={draft.outcome} multi onChange={(v: string[]) => patch({ outcome: v })} />
                <FilterChipGroup label="Linked Record Type" options={COMM_ENTITY_TYPE_OPTIONS} selected={draft.entityType} multi onChange={(v: string[]) => patch({ entityType: v })} />
                <FilterChipGroup label="AI Bot Conversation Status" options={COMM_AI_STATUS_OPTIONS} selected={draft.aiStatus} multi={false} onChange={(v: string) => patch({ aiStatus: v })} />
            </FilterSection>

            <FilterSection
                title="Team, Agent & Date Window"
                icon="calendar-outline"
                collapsible
                defaultExpanded={false}
                count={
                    (draft.teams.length ? 1 : 0) +
                    (draft.assignedTo.length ? 1 : 0) +
                    (draft.timeFrame || draft.dateFrom || draft.dateTo ? 1 : 0)
                }
            >
                {teamOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Teams" options={teamOptions} selected={draft.teams} onChange={(v) => patch({ teams: v })} />
                )}
                {userOptions.length > 0 && (
                    <FilterSearchableMultiSelect label="Assigned Agent" options={userOptions} selected={draft.assignedTo} onChange={(v) => patch({ assignedTo: v })} />
                )}
                <FilterDateSection
                    label="Message Time Frame"
                    presets={COMM_TIMEFRAME_OPTIONS}
                    datePreset={draft.timeFrame}
                    dateFrom={draft.dateFrom}
                    dateTo={draft.dateTo}
                    onSelectPreset={(p) => patch({ timeFrame: p, dateFrom: '', dateTo: '' })}
                    onFromChange={(v) => patch({ dateFrom: v, timeFrame: '' })}
                    onToChange={(v) => patch({ dateTo: v, timeFrame: '' })}
                />
            </FilterSection>
        </FilterModalShell>
    );
}

const styles = StyleSheet.create({
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6,
        borderBottomWidth: 1,
    },
    toggleLabel: { fontSize: 13, fontWeight: '700' },
});
