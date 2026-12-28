import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

export interface LeadFilters {
    intent: string;
    stage: string[];
    status: string[];
    source: string[];
    subSource: string[];
    campaign: string[];
    category: string[];
    subCategory: string[];
    unitType: string[];
    sizeType: string[];
    minSize: string;
    maxSize: string;
    budgetMin: string;
    budgetMax: string;
    locCity: string[];
    location: string;
    project: string[];
    direction: string[];
    roadWidth: string[];
    facing: string[];
    teams: string[];
    assignedTo: string[];
    visibleTo: string[];
    scoreBand: string[];
    leadClassification: string[];
    funding: string[];
    timeline: string[];
    tags: string[];
    reachability: string[];
    consentOptOut: string[];
    crmLinkage: string[];
    atRisk: string;
    nri: string;
    activityFilter: string;
    datePreset: string;
    createdFrom: string;
    createdTo: string;
    showDormant: boolean;
}

export const EMPTY_LEAD_FILTERS: LeadFilters = {
    intent: '',
    stage: [],
    status: [],
    source: [],
    subSource: [],
    campaign: [],
    category: [],
    subCategory: [],
    unitType: [],
    sizeType: [],
    minSize: '',
    maxSize: '',
    budgetMin: '',
    budgetMax: '',
    locCity: [],
    location: '',
    project: [],
    direction: [],
    roadWidth: [],
    facing: [],
    teams: [],
    assignedTo: [],
    visibleTo: [],
    scoreBand: [],
    leadClassification: [],
    funding: [],
    timeline: [],
    tags: [],
    reachability: [],
    consentOptOut: [],
    crmLinkage: [],
    atRisk: '',
    nri: '',
    activityFilter: '',
    datePreset: '',
    createdFrom: '',
    createdTo: '',
    showDormant: false,
};

export const BUILT_IN_LEAD_PRESETS: BuiltinPreset<LeadFilters>[] = [
    { id: 'all', label: 'All Active', filters: {} },
    { id: 'hot_leads', label: 'Hot Intent', filters: { scoreBand: ['hot'] } },
    { id: 'at_risk', label: 'At Risk SLA', filters: { atRisk: 'true' } },
    { id: 'untouched', label: 'Untouched', filters: { activityFilter: 'untouched' } },
    { id: 'no_followup', label: 'No Follow-up', filters: { activityFilter: 'no_followup' } },
    { id: 'today', label: 'Added Today', filters: { datePreset: 'today' } },
    { id: 'buy_intent', label: 'Buyers', filters: { intent: 'Buy' } },
    { id: 'rent_intent', label: 'Renters', filters: { intent: 'Rent' } },
];

export const LEAD_SCORE_BAND_OPTIONS = [
    { value: 'hot', label: 'Hot (70+)' },
    { value: 'warm', label: 'Warm (40–69)' },
    { value: 'cold', label: 'Cold (<40)' },
    { value: 'scored', label: 'Scored' },
    { value: 'unscored', label: 'Unscored' },
];

export const LEAD_CLASSIFICATION_OPTIONS = [
    { value: 'Qualified', label: 'Qualified' },
    { value: 'Serious Buyer', label: 'Serious Buyer' },
    { value: 'Explorer', label: 'Explorer' },
    { value: 'Low Intent', label: 'Low Intent' },
];

export const LEAD_TIMELINE_OPTIONS = [
    { value: 'immediate', label: 'Immediate' },
    { value: 'within_1_month', label: 'Within 1 Month' },
    { value: 'within_2_months', label: 'Within 2 Months' },
    { value: 'within_3_months', label: 'Within 3 Months' },
    { value: 'within_6_months', label: 'Within 6 Months' },
    { value: 'more_than_6_months', label: '6+ Months' },
    { value: 'enquiry_only', label: 'Enquiry Only' },
];

export const LEAD_ACTIVITY_OPTIONS = [
    { value: 'untouched', label: 'Untouched (No Activity)' },
    { value: 'no_followup', label: 'No Next Follow-up' },
    { value: 'active_7', label: 'Active in Last 7d' },
    { value: 'stale_7', label: 'No Touch > 7d' },
    { value: 'stale_15', label: 'No Touch > 15d' },
    { value: 'stale_30', label: 'No Touch > 30d' },
];

export const LEAD_REACHABILITY_OPTIONS = [
    { value: 'has_mobile', label: 'Has Mobile' },
    { value: 'has_email', label: 'Has Email' },
    { value: 'missing_email', label: 'Missing Email' },
    { value: 'enriched', label: 'Enriched' },
];

export const LEAD_CONSENT_OPTIONS = [
    { value: 'reachable', label: 'Reachable' },
    { value: 'dnd', label: 'DND' },
    { value: 'whatsapp_optout', label: 'WhatsApp Opt-Out' },
    { value: 'sms_optout', label: 'SMS Opt-Out' },
];

export const LEAD_CRM_LINKAGE_OPTIONS = [
    { value: 'has_contact', label: 'Has Contact' },
    { value: 'no_contact', label: 'No Contact' },
    { value: 'has_pinned', label: 'Has Pinned Units' },
    { value: 'has_interested', label: 'Interested Units' },
    { value: 'has_rental_pref', label: 'Rental Preferences' },
];

export const LEAD_DATE_PRESETS = [
    { value: 'today', label: 'Today' },
    { value: 'last_7', label: 'Last 7 Days' },
    { value: 'last_30', label: 'Last 30 Days' },
];

const toStrArr = (v: any): string[] =>
    Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof v === 'string' && v.trim()
        ? v.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

export function sanitizeLeadFilters(raw: Partial<LeadFilters> = {}): LeadFilters {
    const s = raw || {};
    return {
        intent: String(s.intent || '').trim(),
        stage: toStrArr(s.stage),
        status: toStrArr(s.status),
        source: toStrArr(s.source),
        subSource: toStrArr(s.subSource),
        campaign: toStrArr(s.campaign),
        category: toStrArr(s.category),
        subCategory: toStrArr(s.subCategory),
        unitType: toStrArr(s.unitType),
        sizeType: toStrArr(s.sizeType),
        minSize: String(s.minSize || '').replace(/[^0-9.]/g, ''),
        maxSize: String(s.maxSize || '').replace(/[^0-9.]/g, ''),
        budgetMin: String(s.budgetMin || '').trim(),
        budgetMax: String(s.budgetMax || '').trim(),
        locCity: toStrArr(s.locCity),
        location: String(s.location || '').trim(),
        project: toStrArr(s.project),
        direction: toStrArr(s.direction),
        roadWidth: toStrArr(s.roadWidth),
        facing: toStrArr(s.facing),
        teams: toStrArr(s.teams),
        assignedTo: toStrArr(s.assignedTo),
        visibleTo: toStrArr(s.visibleTo),
        scoreBand: toStrArr(s.scoreBand),
        leadClassification: toStrArr(s.leadClassification),
        funding: toStrArr(s.funding),
        timeline: toStrArr(s.timeline),
        tags: toStrArr(s.tags),
        reachability: toStrArr(s.reachability),
        consentOptOut: toStrArr(s.consentOptOut),
        crmLinkage: toStrArr(s.crmLinkage),
        atRisk: String(s.atRisk || '').trim(),
        nri: String(s.nri || '').trim(),
        activityFilter: String(s.activityFilter || '').trim(),
        datePreset: String(s.datePreset || '').trim(),
        createdFrom: String(s.createdFrom || '').trim(),
        createdTo: String(s.createdTo || '').trim(),
        showDormant: Boolean(s.showDormant),
    };
}

export function countActiveLeadFilters(raw: Partial<LeadFilters> = {}): number {
    const f = sanitizeLeadFilters(raw);
    let c = 0;
    if (f.intent) c++;
    if (f.stage.length) c++;
    if (f.status.length) c++;
    if (f.source.length) c++;
    if (f.subSource.length) c++;
    if (f.campaign.length) c++;
    if (f.category.length) c++;
    if (f.subCategory.length) c++;
    if (f.unitType.length) c++;
    if (f.sizeType.length) c++;
    if (f.minSize || f.maxSize) c++;
    if (f.budgetMin || f.budgetMax) c++;
    if (f.locCity.length) c++;
    if (f.location) c++;
    if (f.project.length) c++;
    if (f.direction.length) c++;
    if (f.roadWidth.length) c++;
    if (f.facing.length) c++;
    if (f.teams.length) c++;
    if (f.assignedTo.length) c++;
    if (f.visibleTo.length) c++;
    if (f.scoreBand.length) c++;
    if (f.leadClassification.length) c++;
    if (f.funding.length) c++;
    if (f.timeline.length) c++;
    if (f.tags.length) c++;
    if (f.reachability.length) c++;
    if (f.consentOptOut.length) c++;
    if (f.crmLinkage.length) c++;
    if (f.atRisk) c++;
    if (f.nri) c++;
    if (f.activityFilter) c++;
    if (f.datePreset || f.createdFrom || f.createdTo) c++;
    if (f.showDormant) c++;
    return c;
}

export function buildLeadApiParams(raw: Partial<LeadFilters>): Record<string, string> {
    const f = sanitizeLeadFilters(raw);
    const params: Record<string, string> = {};
    if (f.intent) params.intent = f.intent;
    if (f.stage.length) params.stage = f.stage.join(',');
    if (f.status.length) params.status = f.status.join(',');
    if (f.source.length) params.source = f.source.join(',');
    if (f.subSource.length) params.subSource = f.subSource.join(',');
    if (f.campaign.length) params.campaign = f.campaign.join(',');
    if (f.category.length) params.category = f.category.join(',');
    if (f.subCategory.length) params.subCategory = f.subCategory.join(',');
    if (f.unitType.length) params.unitType = f.unitType.join(',');
    if (f.sizeType.length) params.sizeType = f.sizeType.join(',');
    if (f.minSize) params.minSize = f.minSize;
    if (f.maxSize) params.maxSize = f.maxSize;
    if (f.budgetMin) params.budgetMin = f.budgetMin;
    if (f.budgetMax) params.budgetMax = f.budgetMax;
    if (f.locCity.length) params.locCity = f.locCity.join(',');
    if (f.location) params.location = f.location;
    if (f.project.length) params.project = f.project.join(',');
    if (f.direction.length) params.direction = f.direction.join(',');
    if (f.roadWidth.length) params.roadWidth = f.roadWidth.join(',');
    if (f.facing.length) params.facing = f.facing.join(',');
    if (f.teams.length) params.teams = f.teams.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    if (f.visibleTo.length) params.visibleTo = f.visibleTo.join(',');
    if (f.scoreBand.length) params.scoreBand = f.scoreBand.join(',');
    if (f.leadClassification.length) params.leadClassification = f.leadClassification.join(',');
    if (f.funding.length) params.funding = f.funding.join(',');
    if (f.timeline.length) params.timeline = f.timeline.join(',');
    if (f.tags.length) params.tags = f.tags.join(',');
    if (f.reachability.length) params.reachability = f.reachability.join(',');
    if (f.consentOptOut.length) params.consentOptOut = f.consentOptOut.join(',');
    if (f.crmLinkage.length) params.crmLinkage = f.crmLinkage.join(',');
    if (f.atRisk) params.atRisk = f.atRisk;
    if (f.nri) params.nri = f.nri;
    if (f.activityFilter) params.activityFilter = f.activityFilter;
    if (f.datePreset) {
        params.datePreset = f.datePreset;
        if (!f.createdFrom && !f.createdTo) {
            const b = getIstPresetDateRange(f.datePreset);
            if (b.start) params.createdFrom = b.start;
            if (b.end) params.createdTo = b.end;
        }
    }
    if (f.createdFrom) params.createdFrom = f.createdFrom;
    if (f.createdTo) params.createdTo = f.createdTo;
    if (f.showDormant) params.showDormant = 'true';
    return params;
}
