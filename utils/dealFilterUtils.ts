import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

export interface DealFilters {
    intent: string;
    stage: string[];
    scoreBand: string[];
    activityFilter: string[];
    hasLeads: string;
    negotiable: string;
    isPublished: string;
    verificationStatus: string[];
    assignedTo: string[];
    team: string[];
    category: string[];
    subCategory: string[];
    unitType: string[];
    builtupType: string[];
    sizeType: string[];
    minSize: string;
    maxSize: string;
    sizeUnit: string;
    project: string[];
    block: string[];
    location: string;
    direction: string[];
    roadWidth: string[];
    facing: string[];
    minPrice: string;
    maxPrice: string;
    priceUnit: string;
    minRate: string;
    maxRate: string;
    dealType: string[];
    transactionType: string[];
    source: string[];
    tags: string[];
    mandateType: string[];
    heartbeatStatus: string[];
    tenantType: string[];
    datePreset: string;
    createdFrom: string;
    createdTo: string;
}

export const EMPTY_DEAL_FILTERS: DealFilters = {
    intent: '',
    stage: [],
    scoreBand: [],
    activityFilter: [],
    hasLeads: '',
    negotiable: '',
    isPublished: '',
    verificationStatus: [],
    assignedTo: [],
    team: [],
    category: [],
    subCategory: [],
    unitType: [],
    builtupType: [],
    sizeType: [],
    minSize: '',
    maxSize: '',
    sizeUnit: 'Sq.Yd.',
    project: [],
    block: [],
    location: '',
    direction: [],
    roadWidth: [],
    facing: [],
    minPrice: '',
    maxPrice: '',
    priceUnit: 'Lac',
    minRate: '',
    maxRate: '',
    dealType: [],
    transactionType: [],
    source: [],
    tags: [],
    mandateType: [],
    heartbeatStatus: [],
    tenantType: [],
    datePreset: '',
    createdFrom: '',
    createdTo: '',
};

export const BUILT_IN_DEAL_PRESETS: BuiltinPreset<DealFilters>[] = [
    { id: 'all', label: 'All Deals', filters: {} },
    { id: 'hot_deals', label: 'Hot Deals', filters: { scoreBand: ['Hot'] } },
    { id: 'sell_active', label: 'For Sell', filters: { intent: 'Sell' } },
    { id: 'rent_active', label: 'For Rent', filters: { intent: 'Rent' } },
    { id: 'negotiation', label: 'Negotiation', filters: { stage: ['Negotiation'] } },
    { id: 'published', label: 'Live on Site', filters: { isPublished: 'published' } },
    { id: 'no_leads', label: 'No Leads Matched', filters: { hasLeads: 'without_leads' } },
    { id: 'stale_15', label: 'Stale 15d+', filters: { activityFilter: ['stale_15'] } },
];

export const DEAL_STAGE_OPTIONS = [
    { value: 'Open', label: 'Open' },
    { value: 'Quote', label: 'Quote' },
    { value: 'Negotiation', label: 'Negotiation' },
    { value: 'Booked', label: 'Booked' },
    { value: 'Closed', label: 'Closed' },
    { value: 'Closed Won', label: 'Closed Won' },
    { value: 'Closed Lost', label: 'Closed Lost' },
];

export const DEAL_SCORE_BAND_OPTIONS = [
    { value: 'Hot', label: 'Hot' },
    { value: 'Warm', label: 'Warm' },
    { value: 'Cold', label: 'Cold' },
];

export const DEAL_ACTIVITY_OPTIONS = [
    { value: 'active_7', label: 'Active Last 7d' },
    { value: 'no_remarks', label: 'No Remarks' },
    { value: 'stale_7', label: 'Stale > 7d' },
    { value: 'stale_15', label: 'Stale > 15d' },
    { value: 'stale_30', label: 'Stale > 30d' },
];

export const DEAL_VERIFICATION_OPTIONS = [
    { value: 'confirmed', label: 'Confirmed' },
    { value: 'unverified', label: 'Unverified' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'unset', label: 'Unset' },
];

export const DEAL_SIZE_UNITS = [
    { value: 'Sq.Yd.', label: 'Sq.Yd.' },
    { value: 'Sq.Ft.', label: 'Sq.Ft.' },
    { value: 'Marla', label: 'Marla' },
    { value: 'Kanal', label: 'Kanal' },
    { value: 'Acre', label: 'Acre' },
    { value: 'Sq.Mtr.', label: 'Sq.Mtr.' },
];

export const DEAL_PRICE_UNITS = [
    { value: '₹', label: '₹' },
    { value: 'Lac', label: 'Lac' },
    { value: 'Cr', label: 'Cr' },
];

export const DEAL_DATE_PRESETS = [
    { value: 'today', label: 'Today' },
    { value: '7d', label: 'Last 7d' },
    { value: '30d', label: 'Last 30d' },
    { value: 'month', label: 'This Month' },
];

const toStrArr = (v: any): string[] =>
    Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof v === 'string' && v.trim()
        ? v.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

export function sanitizeDealFilters(raw: Partial<DealFilters> = {}): DealFilters {
    const s = raw || {};
    return {
        intent: String(s.intent || '').trim(),
        stage: toStrArr(s.stage),
        scoreBand: toStrArr(s.scoreBand),
        activityFilter: toStrArr(s.activityFilter),
        hasLeads: String(s.hasLeads || '').trim(),
        negotiable: String(s.negotiable || '').trim(),
        isPublished: String(s.isPublished || '').trim(),
        verificationStatus: toStrArr(s.verificationStatus),
        assignedTo: toStrArr(s.assignedTo),
        team: toStrArr(s.team),
        category: toStrArr(s.category),
        subCategory: toStrArr(s.subCategory),
        unitType: toStrArr(s.unitType),
        builtupType: toStrArr(s.builtupType),
        sizeType: toStrArr(s.sizeType),
        minSize: String(s.minSize || '').replace(/[^0-9.]/g, ''),
        maxSize: String(s.maxSize || '').replace(/[^0-9.]/g, ''),
        sizeUnit: String(s.sizeUnit || 'Sq.Yd.').trim() || 'Sq.Yd.',
        project: toStrArr(s.project),
        block: toStrArr(s.block),
        location: String(s.location || '').trim(),
        direction: toStrArr(s.direction),
        roadWidth: toStrArr(s.roadWidth),
        facing: toStrArr(s.facing),
        minPrice: String(s.minPrice || '').replace(/[^0-9.]/g, ''),
        maxPrice: String(s.maxPrice || '').replace(/[^0-9.]/g, ''),
        priceUnit: String(s.priceUnit || 'Lac').trim() || 'Lac',
        minRate: String(s.minRate || '').replace(/[^0-9.]/g, ''),
        maxRate: String(s.maxRate || '').replace(/[^0-9.]/g, ''),
        dealType: toStrArr(s.dealType),
        transactionType: toStrArr(s.transactionType),
        source: toStrArr(s.source),
        tags: toStrArr(s.tags),
        mandateType: toStrArr(s.mandateType),
        heartbeatStatus: toStrArr(s.heartbeatStatus),
        tenantType: toStrArr(s.tenantType),
        datePreset: String(s.datePreset || '').trim(),
        createdFrom: String(s.createdFrom || '').trim(),
        createdTo: String(s.createdTo || '').trim(),
    };
}

export function countActiveDealFilters(raw: Partial<DealFilters> = {}): number {
    const f = sanitizeDealFilters(raw);
    let c = 0;
    if (f.intent) c++;
    if (f.stage.length) c++;
    if (f.scoreBand.length) c++;
    if (f.activityFilter.length) c++;
    if (f.hasLeads) c++;
    if (f.negotiable) c++;
    if (f.isPublished) c++;
    if (f.verificationStatus.length) c++;
    if (f.assignedTo.length) c++;
    if (f.team.length) c++;
    if (f.category.length) c++;
    if (f.subCategory.length) c++;
    if (f.unitType.length) c++;
    if (f.builtupType.length) c++;
    if (f.sizeType.length) c++;
    if (f.minSize || f.maxSize) c++;
    if (f.project.length) c++;
    if (f.block.length) c++;
    if (f.location) c++;
    if (f.direction.length) c++;
    if (f.roadWidth.length) c++;
    if (f.facing.length) c++;
    if (f.minPrice || f.maxPrice) c++;
    if (f.minRate || f.maxRate) c++;
    if (f.dealType.length) c++;
    if (f.transactionType.length) c++;
    if (f.source.length) c++;
    if (f.tags.length) c++;
    if (f.mandateType.length) c++;
    if (f.heartbeatStatus.length) c++;
    if (f.tenantType.length) c++;
    if (f.datePreset || f.createdFrom || f.createdTo) c++;
    return c;
}

export function buildDealApiParams(raw: Partial<DealFilters>): Record<string, string> {
    const f = sanitizeDealFilters(raw);
    const params: Record<string, string> = {};
    if (f.intent) params.intent = f.intent;
    if (f.stage.length) params.stage = f.stage.join(',');
    if (f.scoreBand.length) params.scoreBand = f.scoreBand.join(',');
    if (f.activityFilter.length) params.activityFilter = f.activityFilter.join(',');
    if (f.hasLeads) params.hasLeads = f.hasLeads;
    if (f.negotiable) params.negotiable = f.negotiable;
    if (f.isPublished) params.isPublished = f.isPublished;
    if (f.verificationStatus.length) params.verificationStatus = f.verificationStatus.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    if (f.team.length) params.team = f.team.join(',');
    if (f.category.length) params.category = f.category.join(',');
    if (f.subCategory.length) params.subCategory = f.subCategory.join(',');
    if (f.unitType.length) params.unitType = f.unitType.join(',');
    if (f.builtupType.length) params.builtupType = f.builtupType.join(',');
    if (f.sizeType.length) params.sizeType = f.sizeType.join(',');
    if (f.minSize) params.minSize = f.minSize;
    if (f.maxSize) params.maxSize = f.maxSize;
    if ((f.minSize || f.maxSize) && f.sizeUnit) params.sizeUnit = f.sizeUnit;
    if (f.project.length) params.project = f.project.join(',');
    if (f.block.length) params.block = f.block.join(',');
    if (f.location) params.location = f.location;
    if (f.direction.length) params.direction = f.direction.join(',');
    if (f.roadWidth.length) params.roadWidth = f.roadWidth.join(',');
    if (f.facing.length) params.facing = f.facing.join(',');
    if (f.minPrice) params.minPrice = f.minPrice;
    if (f.maxPrice) params.maxPrice = f.maxPrice;
    if ((f.minPrice || f.maxPrice) && f.priceUnit) params.priceUnit = f.priceUnit;
    if (f.minRate) params.minRate = f.minRate;
    if (f.maxRate) params.maxRate = f.maxRate;
    if (f.dealType.length) params.dealType = f.dealType.join(',');
    if (f.transactionType.length) params.transactionType = f.transactionType.join(',');
    if (f.source.length) params.source = f.source.join(',');
    if (f.tags.length) params.tags = f.tags.join(',');
    if (f.mandateType.length) params.mandateType = f.mandateType.join(',');
    if (f.heartbeatStatus.length) params.heartbeatStatus = f.heartbeatStatus.join(',');
    if (f.tenantType.length) params.tenantType = f.tenantType.join(',');

    if (f.datePreset) {
        params.datePreset = f.datePreset;
        if (!f.createdFrom && !f.createdTo) {
            const presetKey =
                f.datePreset === '7d' ? 'last_7' : f.datePreset === '30d' ? 'last_30' : f.datePreset === 'month' ? 'this_month' : f.datePreset;
            const b = getIstPresetDateRange(presetKey);
            if (b.start) params.createdFrom = b.start;
            if (b.end) params.createdTo = b.end;
        }
    }
    if (f.createdFrom) params.createdFrom = f.createdFrom;
    if (f.createdTo) params.createdTo = f.createdTo;
    return params;
}
