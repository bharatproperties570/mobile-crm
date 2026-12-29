import React, { useMemo } from 'react';
import EntityMapView, { MappedEntityEntry } from '@/components/EntityMapView';
import { parseEntityCoordinates } from '@/utils/mapCoordinates';

interface ProjectsMapViewProps {
    projects: any[];
    theme: any;
    isDark: boolean;
    accentColor: string;
    getLookupValue: (type: string, val: any) => string;
    onOpenProject: (project: any, entry: MappedEntityEntry) => void;
    onSwitchToList: () => void;
}

function resolveProjectPinColor(statusLabel: string, fallback: string): string {
    const s = statusLabel.toLowerCase();
    if (s.includes('ready') || s.includes('completed')) return '#10B981';
    if (s.includes('construction') || s.includes('building') || s.includes('progress')) return '#F59E0B';
    return fallback;
}

function resolvePlaceLabel(val: any, typeHint: string, getLookupValue: (type: string, val: any) => string): string {
    if (!val) return '';
    if (typeof val === 'object') {
        return String(val.lookup_value || val.name || val.label || val.value || '').trim();
    }
    const raw = String(val).trim();
    if (!raw) return '';
    if (/^[a-f0-9]{24}$/i.test(raw)) {
        const looked = getLookupValue(typeHint, raw);
        return looked && looked !== '—' && !/^[a-f0-9]{24}$/i.test(looked) ? looked : '';
    }
    return raw;
}

export default function ProjectsMapView({
    projects,
    theme,
    isDark,
    accentColor,
    getLookupValue,
    onOpenProject,
    onSwitchToList,
}: ProjectsMapViewProps) {
    const entries = useMemo<MappedEntityEntry[]>(() => {
        const list: MappedEntityEntry[] = [];
        for (const project of projects || []) {
            const coord = parseEntityCoordinates(project);
            if (!coord) continue;
            const statusText = getLookupValue('ProjectStatus', project.status);
            const cleanStatus = statusText && statusText !== '—' ? statusText : 'Active';
            const location =
                project.locationSearch ||
                resolvePlaceLabel(project.address?.location, 'Location', getLookupValue) ||
                project.resolvedCity ||
                resolvePlaceLabel(project.address?.city, 'City', getLookupValue) ||
                '';
            const blocksCount = Array.isArray(project.blocks) && project.blocks.length > 0
                ? `${project.blocks.length} Block${project.blocks.length > 1 ? 's' : ''}`
                : '';
            const primaryMetric = [blocksCount, location].filter(Boolean).join(' · ');

            list.push({
                item: project,
                id: String(project._id),
                coordinate: coord,
                unitNo: String(project.name || 'Unnamed Project'),
                projectName: String(location || project.developerName || 'Development Site'),
                primaryMetric,
                badgeText: cleanStatus,
                pinLabel: String(project.name || 'Project'),
                pinColor: resolveProjectPinColor(cleanStatus, accentColor),
            });
        }
        return list;
    }, [projects, accentColor, getLookupValue]);

    return (
        <EntityMapView
            entries={entries}
            totalRecordsCount={projects?.length || 0}
            entityPluralLabel="Projects"
            entitySingularLabel="Project"
            theme={theme}
            isDark={isDark}
            accentColor={accentColor}
            onOpenItem={(entry) => onOpenProject(entry.item, entry)}
            onSwitchToList={onSwitchToList}
        />
    );
}
