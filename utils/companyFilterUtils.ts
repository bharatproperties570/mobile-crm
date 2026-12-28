import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

export interface CompanyFilters {
    groups: string[];
    industry: string[];
    companyType: string[];
    source: string[];
    subSource: string[];
    employeesCount: string[];
    state: string[];
    city: string[];
    location: string[];
    pincode: string[];
    teams: string[];
    assignedTo: string[];
    relationshipType: string[];
    commissionAgreementStatus: string[];
    isVerifiedBroker: string;
    isPreferredPartner: string;
    reachability: string[];
    visibleTo: string[];
    activityFilter: string;
    datePreset: string;
    createdFrom: string;
    createdTo: string;
}

export const EMPTY_COMPANY_FILTERS: CompanyFilters = {
    groups: [],
    industry: [],
    companyType: [],
    source: [],
    subSource: [],
    employeesCount: [],
    state: [],
    city: [],
    location: [],
    pincode: [],
    teams: [],
    assignedTo: [],
    relationshipType: [],
    commissionAgreementStatus: [],
    isVerifiedBroker: '',
    isPreferredPartner: '',
    reachability: [],
    visibleTo: [],
    activityFilter: '',
    datePreset: '',
    createdFrom: '',
    createdTo: '',
};

export const BUILT_IN_COMPANY_PRESETS: BuiltinPreset<CompanyFilters>[] = [
    { id: 'all', label: 'All Companies', filters: {} },
    { id: 'verified_brokers', label: 'Verified Brokers', filters: { isVerifiedBroker: 'true' } },
    { id: 'preferred', label: 'Preferred Partners', filters: { isPreferredPartner: 'true' } },
    { id: 'developers', label: 'Developers', filters: { relationshipType: ['Developer'] } },
    { id: 'channel_partners', label: 'Channel Partners', filters: { relationshipType: ['Channel Partner'] } },
    { id: 'with_gst', label: 'Has GST', filters: { reachability: ['has_gst'] } },
    { id: 'stale_30', label: 'Stale 30d+', filters: { activityFilter: 'stale_30' } },
];

export const COMPANY_RELATIONSHIP_OPTIONS = [
    { value: 'Developer', label: 'Developer' },
    { value: 'Channel Partner', label: 'Channel Partner' },
    { value: 'Land Owner', label: 'Land Owner' },
    { value: 'Vendor', label: 'Vendor' },
    { value: 'Institutional Owner', label: 'Institutional Owner' },
    { value: 'Other', label: 'Other' },
];

export const COMPANY_AGREEMENT_OPTIONS = [
    { value: 'Active', label: 'Active' },
    { value: 'Not Started', label: 'Not Started' },
    { value: 'Pending', label: 'Pending' },
    { value: 'Expired', label: 'Expired' },
];

export const COMPANY_EMPLOYEES_COUNT_OPTIONS = [
    { value: 'has_employees', label: 'Has Employees' },
    { value: 'none', label: 'No Employees' },
    { value: '1-5', label: '1–5' },
    { value: '6-20', label: '6–20' },
    { value: '20+', label: '20+' },
];

export const COMPANY_REACHABILITY_OPTIONS = [
    { value: 'has_phone', label: 'Has Phone' },
    { value: 'missing_phone', label: 'Missing Phone' },
    { value: 'has_email', label: 'Has Email' },
    { value: 'has_gst', label: 'Has GST' },
    { value: 'has_docs', label: 'Has Docs' },
];

export const COMPANY_ACTIVITY_OPTIONS = [
    { value: 'active_7', label: 'Active Last 7d' },
    { value: 'active_30', label: 'Active Last 30d' },
    { value: 'stale_30', label: 'Stale > 30d' },
    { value: 'stale_90', label: 'Stale > 90d' },
];

export const COMPANY_DATE_PRESETS = [
    { value: 'today', label: 'Today' },
    { value: 'last_7', label: 'Last 7d' },
    { value: 'last_30', label: 'Last 30d' },
];

const toStrArr = (v: any): string[] =>
    Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof v === 'string' && v.trim()
        ? v.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

export function sanitizeCompanyFilters(raw: Partial<CompanyFilters> = {}): CompanyFilters {
    const s = raw || {};
    return {
        groups: toStrArr(s.groups),
        industry: toStrArr(s.industry),
        companyType: toStrArr(s.companyType),
        source: toStrArr(s.source),
        subSource: toStrArr(s.subSource),
        employeesCount: toStrArr(s.employeesCount),
        state: toStrArr(s.state),
        city: toStrArr(s.city),
        location: toStrArr(s.location),
        pincode: toStrArr(s.pincode),
        teams: toStrArr(s.teams),
        assignedTo: toStrArr(s.assignedTo),
        relationshipType: toStrArr(s.relationshipType),
        commissionAgreementStatus: toStrArr(s.commissionAgreementStatus),
        isVerifiedBroker: String(s.isVerifiedBroker || '').trim(),
        isPreferredPartner: String(s.isPreferredPartner || '').trim(),
        reachability: toStrArr(s.reachability),
        visibleTo: toStrArr(s.visibleTo),
        activityFilter: String(s.activityFilter || '').trim(),
        datePreset: String(s.datePreset || '').trim(),
        createdFrom: String(s.createdFrom || '').trim(),
        createdTo: String(s.createdTo || '').trim(),
    };
}

export function countActiveCompanyFilters(raw: Partial<CompanyFilters> = {}): number {
    const f = sanitizeCompanyFilters(raw);
    let c = 0;
    if (f.groups.length) c++;
    if (f.industry.length) c++;
    if (f.companyType.length) c++;
    if (f.source.length) c++;
    if (f.subSource.length) c++;
    if (f.employeesCount.length) c++;
    if (f.state.length) c++;
    if (f.city.length) c++;
    if (f.location.length) c++;
    if (f.pincode.length) c++;
    if (f.teams.length) c++;
    if (f.assignedTo.length) c++;
    if (f.relationshipType.length) c++;
    if (f.commissionAgreementStatus.length) c++;
    if (f.isVerifiedBroker) c++;
    if (f.isPreferredPartner) c++;
    if (f.reachability.length) c++;
    if (f.visibleTo.length) c++;
    if (f.activityFilter) c++;
    if (f.datePreset || f.createdFrom || f.createdTo) c++;
    return c;
}

export function buildCompanyApiParams(raw: Partial<CompanyFilters>): Record<string, string> {
    const f = sanitizeCompanyFilters(raw);
    const params: Record<string, string> = {};
    if (f.groups.length) params.groups = f.groups.join(',');
    if (f.industry.length) params.industry = f.industry.join(',');
    if (f.companyType.length) params.companyType = f.companyType.join(',');
    if (f.source.length) params.source = f.source.join(',');
    if (f.subSource.length) params.subSource = f.subSource.join(',');
    if (f.employeesCount.length) params.employeesCount = f.employeesCount.join(',');
    if (f.state.length) params.state = f.state.join(',');
    if (f.city.length) params.city = f.city.join(',');
    if (f.location.length) params.location = f.location.join(',');
    if (f.pincode.length) params.pincode = f.pincode.join(',');
    if (f.teams.length) params.teams = f.teams.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    if (f.relationshipType.length) params.relationshipType = f.relationshipType.join(',');
    if (f.commissionAgreementStatus.length) params.commissionAgreementStatus = f.commissionAgreementStatus.join(',');
    if (f.isVerifiedBroker) params.isVerifiedBroker = f.isVerifiedBroker;
    if (f.isPreferredPartner) params.isPreferredPartner = f.isPreferredPartner;
    if (f.reachability.length) params.reachability = f.reachability.join(',');
    if (f.visibleTo.length) params.visibleTo = f.visibleTo.join(',');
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
    return params;
}
