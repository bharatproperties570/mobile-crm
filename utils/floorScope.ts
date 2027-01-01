export const WHOLE_UNIT_FLOOR_KEY = 'whole_unit';

export interface BuiltupFloorSummary {
    floor?: string;
    totalArea?: number;
    areaUnit?: string;
    rowCount?: number;
    clusters?: string[];
    images?: string[];
    videos?: string[];
}

export interface BuiltupFloorOption {
    floor: string;
    floorKey: string;
    rowCount?: number;
    totalArea?: number;
    areaUnit?: string;
    clusters?: string[];
    images?: string[];
    videos?: string[];
    rows?: any[];
    availabilityStatus?: string;
    blockedByWholeUnit?: boolean;
    isAvailableForNewDeal?: boolean;
    activeDeal?: { _id: string; dealId?: string; stage?: string; price?: number } | null;
    activeMandate?: { _id: string; mandateNumber?: string; status?: string; expectedRent?: number } | null;
    activeTenancy?: { _id: string; tenancyNumber?: string; status?: string; monthlyRent?: number } | null;
}

const unwrapLookupText = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'object') {
        return String(val.lookup_value || val.name || val.label || val.value || '').trim();
    }
    return String(val).trim();
};

export const isRentalIntentValue = (intent: any): boolean => {
    const clean = unwrapLookupText(intent).toLowerCase();
    return clean === 'rent' || clean === 'lease' || clean.includes('rent') || clean.includes('lease');
};

export const normalizeFloorLabel = (raw: any): string => {
    if (raw === null || raw === undefined) return '';
    return String(raw).trim().replace(/\s+/g, ' ');
};

export const normalizeFloorKey = (raw: any): string => {
    const label = normalizeFloorLabel(raw).toLowerCase();
    if (!label || label === 'whole unit' || label === 'whole_unit' || label === 'all') {
        return WHOLE_UNIT_FLOOR_KEY;
    }
    const slug = label.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return slug || WHOLE_UNIT_FLOOR_KEY;
};

export const isFloorScopedDeal = (deal: any): boolean => {
    if (!deal || !isRentalIntentValue(deal.intent)) return false;
    const key = normalizeFloorKey(deal.floor || deal.floorKey);
    return Boolean(deal.rentalScope === 'FLOOR_WISE' || (key && key !== WHOLE_UNIT_FLOOR_KEY));
};

export const filterBuiltupRowsForDeal = (deal: any, inventory: any = null): any[] => {
    const dealRows = Array.isArray(deal?.builtupDetails) ? deal.builtupDetails : [];
    const invRows = Array.isArray(inventory?.builtupDetails) ? inventory.builtupDetails : [];

    if (isFloorScopedDeal(deal)) {
        const targetKey = normalizeFloorKey(deal?.floor || deal?.floorKey);
        const matchingDealRows = dealRows.filter((row: any) => row && normalizeFloorKey(row.floor) === targetKey);
        if (matchingDealRows.length > 0) return matchingDealRows;
        return invRows.filter((row: any) => row && normalizeFloorKey(row.floor) === targetKey);
    }

    return dealRows.length > 0 ? dealRows : invRows;
};

export const buildFloorSummaryFromFloorItem = (floorItem: BuiltupFloorOption | null): BuiltupFloorSummary | null => {
    if (!floorItem) return null;
    const rows = Array.isArray(floorItem.rows) ? floorItem.rows : [];
    const totalArea =
        Number(floorItem.totalArea) ||
        rows.reduce((sum: number, r: any) => sum + (Number(r?.totalArea) || 0), 0);
    const clusters = Array.isArray(floorItem.clusters)
        ? floorItem.clusters
        : [...new Set(rows.map((r: any) => String(r?.cluster || '').trim()).filter(Boolean))];
    const images = Array.isArray(floorItem.images)
        ? floorItem.images
        : [...new Set(rows.map((r: any) => String(r?.imageUrl || '').trim()).filter(Boolean))];
    const videos = Array.isArray(floorItem.videos)
        ? floorItem.videos
        : [...new Set(rows.map((r: any) => String(r?.videoUrl || '').trim()).filter(Boolean))];

    return {
        floor: floorItem.floor || '',
        totalArea,
        areaUnit: floorItem.areaUnit || 'Sq.Ft.',
        rowCount: Number(floorItem.rowCount) || rows.length,
        clusters,
        images,
        videos,
    };
};

export const formatFloorOptionStatus = (
    floorItem: BuiltupFloorOption | null | undefined,
    currentDealId: string | null = null
): { selectable: boolean; label: string; isOwnDeal?: boolean } => {
    if (!floorItem) return { selectable: false, label: 'Unavailable' };
    const activeDeal = floorItem.activeDeal;
    const isOwnDeal = Boolean(
        currentDealId && activeDeal?._id && String(activeDeal._id) === String(currentDealId)
    );

    if (isOwnDeal && !floorItem.blockedByWholeUnit && !floorItem.activeTenancy) {
        return { selectable: true, label: 'Current Deal', isOwnDeal: true };
    }
    if (floorItem.blockedByWholeUnit) {
        return { selectable: false, label: 'Blocked (Whole Unit Active)' };
    }
    if (floorItem.activeTenancy) {
        return {
            selectable: false,
            label: floorItem.activeTenancy.status === 'Reserved' ? 'Reserved' : 'Rented',
        };
    }
    if (activeDeal && !isOwnDeal) {
        return {
            selectable: false,
            label: `Active Deal${activeDeal.dealId ? ` (${activeDeal.dealId})` : ''}`,
        };
    }
    if (floorItem.activeMandate) {
        return {
            selectable: false,
            label: floorItem.activeMandate.status === 'Active' ? 'Mandate Live' : 'Mandate Draft',
        };
    }
    if (floorItem.isAvailableForNewDeal === false) {
        return { selectable: false, label: floorItem.availabilityStatus || 'Occupied' };
    }
    return { selectable: true, label: 'Available' };
};

export const doesMandateMatchFloor = (mandate: any, selectedFloor: any): boolean => {
    if (!mandate) return false;
    const dealKey = normalizeFloorKey(selectedFloor);
    const mandateKey = normalizeFloorKey(mandate.floor || mandate.floorKey);
    if (dealKey === WHOLE_UNIT_FLOOR_KEY) {
        return mandateKey === WHOLE_UNIT_FLOOR_KEY;
    }
    return mandateKey === dealKey || mandateKey === WHOLE_UNIT_FLOOR_KEY;
};

export const extractScopedFloorMedia = (deal: any, inventory: any = null) => {
    const rows = filterBuiltupRowsForDeal(deal, inventory);
    const images = rows.map((r: any) => String(r?.imageUrl || '').trim()).filter(Boolean);
    const videos = rows.map((r: any) => String(r?.videoUrl || '').trim()).filter(Boolean);
    return {
        images: Array.from(new Set(images)),
        videos: Array.from(new Set(videos)),
        primaryImage: images[0] || '',
    };
};
