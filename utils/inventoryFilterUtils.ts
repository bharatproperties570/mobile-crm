/**
 * Enterprise Inventory Filter State, Sanitization & Presentation Utilities
 * 1:1 aligned with Web CRM `src/utils/inventoryFilterUtils.js`, `InventoryFilterPanel.jsx`,
 * `InventoryToolbar.jsx`, and `backend/utils/inventoryFilterBuilder.js`.
 */

export interface InventoryFilters {
    status?: string[];
    intent?: string[];
    dealLink?: '' | 'with_deal' | 'without_deal';
    ownerStatus?: string[];
    category?: string[];
    subCategory?: string[];
    unitType?: string[];
    builtupType?: string[];
    sizeType?: string[];
    minSize?: string;
    maxSize?: string;
    sizeUnit?: string;
    location?: string;
    locationLat?: string;
    locationLng?: string;
    range?: string;
    project?: string[];
    block?: string[];
    direction?: string[];
    roadWidth?: string[];
    facing?: string[];
    minPrice?: string;
    maxPrice?: string;
    priceUnit?: string;
    feedbackOutcome?: string[];
    feedbackReason?: string[];
    activityFilter?: string[];
    followUpPreset?: string;
    followUpFrom?: string;
    followUpTo?: string;
    datePreset?: string;
    createdFrom?: string;
    createdTo?: string;
    assignedTo?: string[];
    team?: string[];
    tags?: string[];
    authorityStatus?: string[];
    mediaStatus?: string[];
    rentalStatus?: string[];
    hasMandate?: '' | 'yes' | 'no';
}

export interface InventorySortOption {
    label: string;
    by: string;
    order: 1 | -1;
    icon: string;
}

export interface InventorySavedPreset {
    id: string;
    name: string;
    builtIn: boolean;
    filters: InventoryFilters;
}

export const DEFAULT_INVENTORY_FILTERS: InventoryFilters = {};

export const DEFAULT_INVENTORY_SORT: InventorySortOption = {
    label: 'Newest Added',
    by: 'createdAt',
    order: -1,
    icon: 'calendar-outline',
};

export const INVENTORY_SORT_OPTIONS: InventorySortOption[] = [
    { label: 'Unit Sequence', by: 'unitNo', order: 1, icon: 'grid-outline' },
    { label: 'Project / Sector (A-Z)', by: 'projectName', order: 1, icon: 'business-outline' },
    { label: 'Recently Updated', by: 'updatedAt', order: -1, icon: 'flash-outline' },
    { label: 'Newest Added', by: 'createdAt', order: -1, icon: 'calendar-outline' },
    { label: 'Size (Small to Large)', by: 'size', order: 1, icon: 'resize-outline' },
    { label: 'Price (High to Low)', by: 'price.value', order: -1, icon: 'cash-outline' },
    { label: 'Last Contacted', by: 'lastContactedAt', order: -1, icon: 'call-outline' },
];

export const TECHNICAL_INVENTORY_FILTER_KEYS = new Set<string>([
    'sizeMode',
    'locationCoords',
    'locationLat',
    'locationLng',
    'sizeUnit',
    'priceUnit',
    'datePreset',
]);

export const INVENTORY_FILTER_CHIP_LABELS: Record<string, string> = {
    status: 'Status',
    intent: 'Intent',
    dealLink: 'Deal Link',
    ownerStatus: 'Owner Readiness',
    category: 'Category',
    subCategory: 'Sub Category',
    unitType: 'Unit Type',
    builtupType: 'Built-up Type',
    sizeType: 'Size Type',
    minSize: 'Min Size',
    maxSize: 'Max Size',
    location: 'Location',
    range: 'Radius',
    project: 'Project',
    block: 'Block',
    direction: 'Direction',
    roadWidth: 'Road Width',
    facing: 'Facing',
    minPrice: 'Min Budget',
    maxPrice: 'Max Budget',
    feedbackOutcome: 'Feedback',
    feedbackReason: 'Reason',
    followUpPreset: 'Follow-up',
    followUpFrom: 'Follow-up From',
    followUpTo: 'Follow-up To',
    activityFilter: 'Calling Health',
    createdFrom: 'Created From',
    createdTo: 'Created To',
    assignedTo: 'Assigned RM',
    team: 'Team',
    tags: 'Tags',
    authorityStatus: 'Authority',
    rentalStatus: 'Rental Status',
    hasMandate: 'Mandate',
    mediaStatus: 'Media & Docs',
};

export const INVENTORY_STATUS_OPTIONS = [
    'Active',
    'Available',
    'Inactive',
    'Sold Out',
    'Rented Out',
    'Booked',
    'Blocked',
];

export const INTENT_OPTIONS = [
    { label: 'For Sale', val: 'For Sale' },
    { label: 'For Rent', val: 'For Rent' },
    { label: 'For Lease', val: 'For Lease' },
];

export const DEAL_LINK_OPTIONS: Array<{ label: string; val: '' | 'with_deal' | 'without_deal' }> = [
    { label: 'All Deals', val: '' },
    { label: 'Has Active Deal', val: 'with_deal' },
    { label: 'No Active Deal', val: 'without_deal' },
];

export const OWNER_STATUS_OPTIONS = [
    { label: 'No Owner', val: 'no_owner' },
    { label: 'Has Owner', val: 'has_owner' },
    { label: 'Has Associate', val: 'has_associate' },
];

export const AREA_UNITS = ['Sq.Yd.', 'Sq.Ft.', 'Marla', 'Kanal', 'Acre'];
export const PRICE_UNITS = ['₹', 'Lac', 'Cr'];
export const RANGE_OPTIONS = ['Exact', 'Within 1 km', 'Within 2 km', 'Within 5 km', 'Within 10 km'];

export const ACTIVITY_HEALTH_OPTIONS = [
    { label: 'Contacted 7d', val: 'contacted_7' },
    { label: 'Stale > 30d', val: 'stale_30' },
    { label: 'Stale > 90d', val: 'stale_90' },
    { label: 'Never Contacted', val: 'never_contacted' },
    { label: 'Has Feedback', val: 'has_feedback' },
    { label: 'No Feedback', val: 'no_feedback' },
];

export const FOLLOWUP_PRESET_OPTIONS = [
    { label: 'Overdue', val: 'overdue' },
    { label: 'Today', val: 'today' },
    { label: 'Next 7 Days', val: 'next_7d' },
    { label: 'No Follow-up', val: 'none' },
];

export const DATE_PRESET_OPTIONS = [
    { label: 'Today', val: 'today' },
    { label: 'Last 7d', val: '7d' },
    { label: 'This Month', val: 'month' },
];

export const AUTHORITY_STATUS_OPTIONS = [
    { label: 'Verified', val: 'verified' },
    { label: 'Unverified', val: 'unverified' },
    { label: 'HSVP', val: 'HSVP' },
    { label: 'GMADA', val: 'GMADA' },
    { label: 'CHD', val: 'CHD' },
];

export const MEDIA_STATUS_OPTIONS = [
    { label: 'Has Docs', val: 'has_docs' },
    { label: 'Has Photos', val: 'has_images' },
    { label: 'Has Map Pin', val: 'has_coords' },
];

export const RENTAL_STATUS_OPTIONS = [
    'Draft',
    'Inspection',
    'Inspection Passed',
    'Verified',
    'Live',
    'Reserved',
    'Rented',
    'Expired',
];

export const MANDATE_OPTIONS: Array<{ label: string; val: '' | 'yes' | 'no' }> = [
    { label: 'Any Mandate', val: '' },
    { label: 'Has Mandate', val: 'yes' },
    { label: 'No Mandate', val: 'no' },
];

export const BUILT_IN_INVENTORY_PRESETS: InventorySavedPreset[] = [
    { id: 'inv_active_supply', name: 'Active Market Supply', builtIn: true, filters: { status: ['Active', 'Available'] } },
    { id: 'inv_no_owner', name: 'No Owner (Outreach)', builtIn: true, filters: { ownerStatus: ['no_owner'] } },
    { id: 'inv_interested', name: 'Interested Owners', builtIn: true, filters: { feedbackOutcome: ['Interested / Hot', 'Interested / Warm'] } },
    { id: 'inv_overdue_fu', name: 'Overdue Follow-ups', builtIn: true, filters: { followUpPreset: 'overdue' } },
    { id: 'inv_with_deals', name: 'Has Active Deals', builtIn: true, filters: { dealLink: 'with_deal' } },
];

const OWNER_STATUS_LABELS: Record<string, string> = {
    no_owner: 'No Owner (Outreach)',
    has_owner: 'Has Linked Owner',
    has_associate: 'Has Associate',
};

const ACTIVITY_LABELS: Record<string, string> = {
    contacted_7: 'Contacted Last 7d',
    stale_30: 'Not Contacted > 30d',
    stale_90: 'Not Contacted > 90d',
    never_contacted: 'Never Contacted',
    has_feedback: 'Has Feedback',
    no_feedback: 'No Feedback',
};

const FOLLOWUP_PRESET_LABELS: Record<string, string> = {
    overdue: 'Overdue Follow-ups',
    today: 'Follow-up Today',
    next_7d: 'Next 7 Days',
    scheduled: 'Any Scheduled',
    none: 'No Follow-up Set',
};

const AUTHORITY_LABELS: Record<string, string> = {
    verified: 'Authority Verified',
    unverified: 'Unverified',
};

const MEDIA_LABELS: Record<string, string> = {
    has_docs: 'Has Documents',
    has_images: 'Has Photos',
    has_coords: 'Has Map Pin',
};

const ACTIVE_STATUS_GROUP_SET = new Set([
    'active', 'available', 'interested / warm', 'interested / hot',
    'request call back', 'busy / driving', 'market feedback',
    'general inquiry', 'blocked', 'booked', 'interested',
]);

const INACTIVE_STATUS_GROUP_SET = new Set([
    'inactive', 'sold out', 'rented out', 'not interested',
    'wrong number / invalid', 'switch off / unreachable',
]);

const FACING_PRIORITY_ORDER = [
    'park facing', 'park', 'corner', 'main road', 'green belt',
    'club facing', 'club', 'east', 'north-east', 'north east',
    'north', 'west', 'south',
];

const STRUCTURAL_BUILTUP_REGEX = /^(vacant|single|double|triple|four|1bhk|2bhk|3bhk|4bhk|\d+%|basement|stilt|duplex|independent|semi|fully|unfurnished|under construction|constructed|ready)/i;
const ROOM_NOISE_REGEX = /^(store|servant room|pooja room|study|balcony|bathroom|toilet|kitchen|drawing|dining|lobby|terrace|verandah|lawn|passage)$/i;

/**
 * Strips UI-only metadata (`sizeMode`, `locationCoords`) and empty values,
 * mirroring Web CRM `sanitizeInventoryFilters` 1:1.
 */
export function sanitizeInventoryFilters(rawFilters: Record<string, any> = {}): InventoryFilters {
    const next: Record<string, any> = {};
    if (!rawFilters || typeof rawFilters !== 'object') return next;

    Object.entries(rawFilters).forEach(([key, value]) => {
        if (key === 'sizeMode' || key === 'locationCoords') return;
        if (value === undefined || value === null || value === '') return;
        if (Array.isArray(value)) {
            const cleanArr = value.map((item) => (typeof item === 'string' ? item.trim() : item)).filter((item) => item !== undefined && item !== null && item !== '');
            if (cleanArr.length > 0) next[key] = cleanArr;
            return;
        }
        if (key === 'range' && value === 'Exact') return;
        next[key] = typeof value === 'string' ? value.trim() : value;
    });

    if (!next.minSize && !next.maxSize) {
        delete next.sizeUnit;
    }
    if (!next.minPrice && !next.maxPrice) {
        delete next.priceUnit;
    }
    if (!next.location) {
        delete next.locationLat;
        delete next.locationLng;
        delete next.range;
    }
    if (!next.createdFrom && !next.createdTo) {
        delete next.datePreset;
    }
    if (next.followUpFrom || next.followUpTo) {
        delete next.followUpPreset;
    }
    if (!next.feedbackOutcome || (Array.isArray(next.feedbackOutcome) && next.feedbackOutcome.length === 0)) {
        delete next.feedbackReason;
    }

    return next as InventoryFilters;
}

/**
 * Counts user-visible active filters (excludes technical UI keys like `sizeUnit`, `priceUnit`, `datePreset`).
 */
export function countActiveInventoryFilters(filters: Record<string, any> = {}): number {
    if (!filters || typeof filters !== 'object') return 0;
    return Object.entries(filters).filter(([key, val]) => {
        if (TECHNICAL_INVENTORY_FILTER_KEYS.has(key)) return false;
        if (val === undefined || val === null || val === '') return false;
        if (Array.isArray(val)) return val.filter(Boolean).length > 0;
        if (key === 'range' && val === 'Exact') return false;
        return true;
    }).length;
}

/**
 * Validates numeric min/max range inputs (returns human error string or null).
 */
export function validateRangeInputs(minStr: string = '', maxStr: string = '', isPrice = false): string | null {
    const parseVal = (s: string) => {
        const cleaned = String(s || '').replace(/[^0-9.]/g, '');
        if (!cleaned) return null;
        const n = parseFloat(cleaned);
        return Number.isFinite(n) ? n : null;
    };
    const minN = parseVal(minStr);
    const maxN = parseVal(maxStr);
    if ((minStr && minN === null) || (maxStr && maxN === null)) {
        return isPrice ? 'Enter a valid numeric budget.' : 'Enter a valid numeric size.';
    }
    if (minN !== null && maxN !== null && minN > maxN) {
        return isPrice ? 'Min budget cannot exceed max budget.' : 'Min size cannot exceed max size.';
    }
    return null;
}

/**
 * Returns IST (`YYYY-MM-DD`) date preset bounds matching Web CRM (`today`, `7d`, `month`).
 */
export function getIstPresetDateRange(presetKey: string): { from: string; to: string } {
    const nowUtcMs = Date.now();
    const istOffsetMs = 330 * 60 * 1000;
    const istNow = new Date(nowUtcMs + istOffsetMs);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const to = fmt(istNow);

    if (presetKey === 'today') {
        return { from: to, to };
    }
    if (presetKey === '7d') {
        const start = new Date(istNow);
        start.setUTCDate(start.getUTCDate() - 6);
        return { from: fmt(start), to };
    }
    if (presetKey === 'month') {
        const start = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1));
        return { from: fmt(start), to };
    }
    return { from: '', to: '' };
}

/**
 * Sorts facing options with Park/Corner/Main Road/Cardinal directions first.
 */
export function sortFacingOptions(rawFacings: any[] = []): string[] {
    const unique = new Map<string, string>();
    (rawFacings || []).forEach((item) => {
        const val = typeof item === 'object' && item !== null ? (item.lookup_value || item.name || item.value || '') : String(item || '');
        const trimmed = val.trim();
        if (!trimmed || /^[0-9a-fA-F]{24}$/.test(trimmed)) return;
        const key = trimmed.toLowerCase();
        if (!unique.has(key)) unique.set(key, trimmed);
    });

    const getPriority = (label: string) => {
        const lower = label.toLowerCase();
        const idx = FACING_PRIORITY_ORDER.findIndex((p) => lower === p || lower.includes(p));
        return idx === -1 ? 999 : idx;
    };

    return Array.from(unique.values()).sort((a, b) => {
        const diff = getPriority(a) - getPriority(b);
        if (diff !== 0) return diff;
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    });
}

/**
 * Prioritizes structural built-up types ahead of room/amenity noise lookups.
 */
export function sortBuiltupOptions(rawBuiltups: any[] = []): string[] {
    const unique = new Map<string, string>();
    (rawBuiltups || []).forEach((item) => {
        const val = typeof item === 'object' && item !== null ? (item.lookup_value || item.name || item.value || '') : String(item || '');
        const trimmed = val.trim();
        if (!trimmed || /^[0-9a-fA-F]{24}$/.test(trimmed)) return;
        const key = trimmed.toLowerCase();
        if (!unique.has(key)) unique.set(key, trimmed);
    });

    const getBucket = (label: string) => {
        if (STRUCTURAL_BUILTUP_REGEX.test(label) && !ROOM_NOISE_REGEX.test(label)) return 0;
        if (!ROOM_NOISE_REGEX.test(label)) return 1;
        return 2;
    };

    return Array.from(unique.values()).sort((a, b) => {
        const diff = getBucket(a) - getBucket(b);
        if (diff !== 0) return diff;
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    });
}

/**
 * Infers matching StatsBar category (`Active` | `InActive` | ``) from selected status values
 * so Hero Stats Bar and Filter Modal stay bi-directionally synced.
 */
export function inferInventoryStatsCategoryFromStatus(statusVal: any): 'Active' | 'InActive' | '' {
    const arr = (Array.isArray(statusVal) ? statusVal : (statusVal ? [statusVal] : []))
        .map((s) => String(s || '').trim().toLowerCase())
        .filter(Boolean);
    if (arr.length === 0) return '';
    if (arr.every((s) => ACTIVE_STATUS_GROUP_SET.has(s))) return 'Active';
    if (arr.every((s) => INACTIVE_STATUS_GROUP_SET.has(s))) return 'InActive';
    return '';
}

export function formatInventoryFilterChipValue(
    key: string,
    value: any,
    {
        filters = {},
        users = [],
        teams = [],
        getLookupValue,
    }: {
        filters?: InventoryFilters;
        users?: any[];
        teams?: any[];
        getLookupValue?: (type: string, val: any) => string;
    } = {}
): string {
    if (value === undefined || value === null || value === '') return '';
    const arr = Array.isArray(value) ? value.filter(Boolean) : [value];

    if (key === 'assignedTo') {
        return arr
            .map((id) => {
                if (String(id).toLowerCase() === 'unassigned') return 'Unassigned';
                const found = (users || []).find((u) => String(u._id || u.id) === String(id));
                return found ? (found.fullName || found.name || `${found.firstName || ''} ${found.lastName || ''}`.trim() || String(id)) : String(id);
            })
            .join(', ');
    }

    if (key === 'team') {
        return arr
            .map((id) => {
                const found = (teams || []).find((t) => String(t._id || t.id) === String(id));
                return found ? (found.name || found.lookup_value || String(id)) : String(id);
            })
            .join(', ');
    }

    if (key === 'ownerStatus') {
        return arr.map((v) => OWNER_STATUS_LABELS[String(v).toLowerCase()] || v).join(', ');
    }

    if (key === 'activityFilter') {
        return arr.map((v) => ACTIVITY_LABELS[String(v).toLowerCase()] || v).join(', ');
    }

    if (key === 'followUpPreset') {
        return FOLLOWUP_PRESET_LABELS[String(value).toLowerCase()] || String(value);
    }

    if (key === 'dealLink') {
        return value === 'with_deal' ? 'Has Active Deal' : (value === 'without_deal' ? 'No Active Deal' : String(value));
    }

    if (key === 'authorityStatus') {
        return arr.map((v) => AUTHORITY_LABELS[String(v).toLowerCase()] || v).join(', ');
    }

    if (key === 'hasMandate') {
        return value === 'yes' ? 'Exclusive Mandate' : (value === 'no' ? 'No Mandate' : String(value));
    }

    if (key === 'mediaStatus') {
        return arr.map((v) => MEDIA_LABELS[String(v).toLowerCase()] || v).join(', ');
    }

    if ((key === 'minPrice' || key === 'maxPrice') && filters.priceUnit && filters.priceUnit !== '₹') {
        return `${value} ${filters.priceUnit}`;
    }

    if (key === 'minPrice' || key === 'maxPrice') {
        return `₹${value}`;
    }

    if (key === 'minSize' || key === 'maxSize') {
        return `${value} ${filters.sizeUnit || 'Sq.Yd.'}`;
    }

    const lookupTypeMap: Record<string, string> = {
        status: 'Status',
        category: 'Category',
        subCategory: 'SubCategory',
        unitType: 'UnitType',
        builtupType: 'BuiltupType',
        sizeType: 'Size',
        direction: 'Direction',
        roadWidth: 'RoadWidth',
        facing: 'Facing',
        feedbackOutcome: 'PropertyOwnerFeedback',
    };
    const lType = lookupTypeMap[key];
    if (lType && getLookupValue) {
        return arr
            .map((v) => {
                const s = String(v);
                if (!/^[0-9a-fA-F]{24}$/.test(s)) return s;
                const resolved = getLookupValue(lType, s);
                return resolved && resolved !== '—' ? resolved : s;
            })
            .join(', ');
    }

    if (Array.isArray(value)) return arr.join(', ');
    return String(value);
}

/**
 * Serializes sanitized InventoryFilters into query params expected by `GET /api/inventory`.
 */
export function buildInventoryFilterParams(rawFilters: InventoryFilters = {}): Record<string, string> {
    const clean = sanitizeInventoryFilters(rawFilters);
    const out: Record<string, string> = {};
    Object.entries(clean).forEach(([key, val]) => {
        if (key === 'sizeMode' || key === 'locationCoords' || key === 'datePreset') return;
        if (val === undefined || val === null || val === '') return;
        if (Array.isArray(val)) {
            const joined = val.map((v) => String(v).trim()).filter(Boolean).join(',');
            if (joined) out[key] = joined;
        } else {
            out[key] = String(val);
        }
    });
    return out;
}
