import React, { useMemo } from 'react';
import EntityMapView, { MappedEntityEntry } from '@/components/EntityMapView';
import { getSizeLabel } from '@/utils/format.utils';
import { parseEntityCoordinates } from '@/utils/mapCoordinates';

interface InventoryMapViewProps {
    items: any[];
    projects?: any[];
    theme: any;
    isDark: boolean;
    accentColor: string;
    getLookupValue: (type: string, val: any) => string;
    onOpenInventory: (item: any, entry: MappedEntityEntry) => void;
    onSwitchToList: () => void;
}

function resolvePinColor(item: any, statusLabel: string, fallback: string): string {
    const intent = String(item?.primaryDealIntent || item?.intent || '').toLowerCase();
    if (intent.includes('sell') || intent.includes('sale')) return '#EC4899';
    if (intent.includes('rent')) return '#F59E0B';
    if (intent.includes('lease')) return '#3B82F6';
    const st = statusLabel.toLowerCase();
    if (st.includes('inactive') || st.includes('sold') || st.includes('rented')) return '#F59E0B';
    if (st.includes('active') || st.includes('available')) return '#10B981';
    return fallback;
}

export default function InventoryMapView({
    items,
    projects,
    theme,
    isDark,
    accentColor,
    getLookupValue,
    onOpenInventory,
    onSwitchToList,
}: InventoryMapViewProps) {
    const entries = useMemo<MappedEntityEntry[]>(() => {
        const list: MappedEntityEntry[] = [];
        for (const item of items || []) {
            const coord = parseEntityCoordinates(item, projects);
            if (!coord) continue;
            const unitNo = String(item.unitNumber || item.unitNo || 'N/A');
            const projectName = String(
                item.projectName ||
                    (typeof item.projectId === 'object' ? item.projectId?.name : '') ||
                    'Unnamed Project'
            );
            const block = item.block ? String(item.block).trim() : '';
            const escapedBlock = block.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const hasBlockAlready = block ? new RegExp(`(^|\\W)${escapedBlock}(\\W|$)`, 'i').test(projectName) : true;
            const fullProject = block && !hasBlockAlready
                ? `${projectName} · ${block}`
                : projectName;
            const statusText = getLookupValue('Status', item.status);
            const sizeText = getSizeLabel(item, getLookupValue);
            const cleanSize = sizeText && sizeText !== '—' ? sizeText : '';

            list.push({
                item,
                id: String(item._id),
                coordinate: coord,
                unitNo,
                projectName: fullProject,
                primaryMetric: cleanSize,
                badgeText: statusText && statusText !== '—' ? statusText : 'Active',
                pinLabel: unitNo,
                pinColor: resolvePinColor(item, statusText, accentColor),
            });
        }
        return list;
    }, [items, projects, accentColor, getLookupValue]);

    return (
        <EntityMapView
            entries={entries}
            totalRecordsCount={items?.length || 0}
            entityPluralLabel="Units"
            entitySingularLabel="Unit"
            theme={theme}
            isDark={isDark}
            accentColor={accentColor}
            onOpenItem={(entry) => onOpenInventory(entry.item, entry)}
            onSwitchToList={onSwitchToList}
        />
    );
}
