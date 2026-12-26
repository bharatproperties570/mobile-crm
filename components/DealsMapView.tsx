import React, { useMemo } from 'react';
import EntityMapView, { MappedEntityEntry } from '@/components/EntityMapView';
import { formatPrice } from '@/utils/format.utils';
import { parseEntityCoordinates } from '@/utils/mapCoordinates';

export interface MappedDealEntry extends MappedEntityEntry {
    deal: any;
    priceStr: string;
    intent: string;
    stage: string;
}

interface DealsMapViewProps {
    deals: any[];
    theme: any;
    isDark: boolean;
    accentColor: string;
    resolveLabel: (val: any) => string;
    onOpenDeal: (deal: any, entry: MappedDealEntry) => void;
    onSwitchToList: () => void;
}

function getIntentPinColor(intentRaw: string, fallback: string): string {
    const low = intentRaw.toLowerCase();
    if (low.includes('sell') || low.includes('sale')) return '#EC4899';
    if (low.includes('rent')) return '#F59E0B';
    if (low.includes('lease')) return '#3B82F6';
    return fallback;
}

export default function DealsMapView({
    deals,
    theme,
    isDark,
    accentColor,
    resolveLabel,
    onOpenDeal,
    onSwitchToList,
}: DealsMapViewProps) {
    const entries = useMemo<MappedDealEntry[]>(() => {
        const list: MappedDealEntry[] = [];
        for (const deal of deals || []) {
            const coord = parseEntityCoordinates(deal);
            if (!coord) continue;
            const unitNo =
                deal.unitNo ||
                deal.unitNumber ||
                (typeof deal.inventoryId === 'object' ? (deal.inventoryId?.unitNo || deal.inventoryId?.unitNumber) : '') ||
                'N/A';
            const projectName =
                deal.projectName ||
                (deal.projectId && typeof deal.projectId === 'object' ? deal.projectId.name : '') ||
                (typeof deal.inventoryId === 'object' ? deal.inventoryId?.projectName : '') ||
                'Unnamed Project';
            const intent = resolveLabel(deal.intent);
            const stage = resolveLabel(deal.stage);
            const priceStr = deal.price ? formatPrice(deal.price) : '';
            list.push({
                item: deal,
                deal,
                id: String(deal._id),
                coordinate: coord,
                unitNo: String(unitNo),
                projectName: String(projectName),
                primaryMetric: priceStr,
                priceStr,
                badgeText: stage,
                intent,
                stage,
                pinLabel: priceStr || String(unitNo),
                pinColor: getIntentPinColor(intent, accentColor),
            });
        }
        return list;
    }, [deals, accentColor, resolveLabel]);

    return (
        <EntityMapView<any, MappedDealEntry>
            entries={entries}
            totalRecordsCount={deals?.length || 0}
            entityPluralLabel="Deals"
            entitySingularLabel="Deal"
            theme={theme}
            isDark={isDark}
            accentColor={accentColor}
            onOpenItem={(entry) => onOpenDeal(entry.deal, entry)}
            onSwitchToList={onSwitchToList}
        />
    );
}
