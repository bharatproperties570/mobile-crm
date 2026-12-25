import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

export interface ContactFilters {
    contactType: string;
    role: string;
    status: string[];
    source: string[];
    subSource: string[];
    campaign: string[];
    professionCategory: string[];
    professionSubCategory: string[];
    designation: string[];
    company: string;
    country: string[];
    state: string[];
    city: string[];
    location: string[];
    tehsil: string[];
    postOffice: string[];
    pincode: string[];
    groups: string[];
    teams: string[];
    assignedTo: string[];
    visibleTo: string[];
    tags: string[];
    reachability: string[];
    consentOptOut: string[];
    crmLinkage: string[];
    activityFilter: string;
    datePreset: string;
    createdFrom: string;
    createdTo: string;
}

export const EMPTY_CONTACT_FILTERS: ContactFilters = {
    contactType: '',
    role: '',
    status: [],
    source: [],
    subSource: [],
    campaign: [],
    professionCategory: [],
    professionSubCategory: [],
    designation: [],
    company: '',
    country: [],
    state: [],
    city: [],
    location: [],
    tehsil: [],
    postOffice: [],
    pincode: [],
    groups: [],
    teams: [],
    assignedTo: [],
    visibleTo: [],
    tags: [],
    reachability: [],
    consentOptOut: [],
    crmLinkage: [],
    activityFilter: '',
    datePreset: '',
    createdFrom: '',
    createdTo: '',
};

export const BUILT_IN_CONTACT_PRESETS: BuiltinPreset<ContactFilters>[] = [
    { id: 'all', label: 'All Contacts', filters: {} },
    { id: 'owners', label: 'Property Owners', filters: { role: 'propertyOwners' } },
    { id: 'agents', label: 'Channel Partners', filters: { role: 'realEstateAgents' } },
    { id: 'investors', label: 'Investors', filters: { role: 'investors' } },
    { id: 'has_inventory', label: 'With Inventory', filters: { crmLinkage: ['has_inventory'] } },
    { id: 'missing_phone', label: 'Missing Phone', filters: { reachability: ['missing_phone'] } },
    { id: 'stale_30', label: 'Stale 30d+', filters: { activityFilter: 'stale_30' } },
];

export const CONTACT_ROLE_OPTIONS = [
    { value: 'propertyOwners', label: 'Property Owners' },
    { value: 'associates', label: 'Associates' },
    { value: 'investors', label: 'Investors' },
    { value: 'realEstateAgents', label: 'Real Estate Agents' },
    { value: 'salesPersons', label: 'Sales Persons' },
    { value: 'prospects', label: 'Prospects' },
    { value: 'customers', label: 'Customers' },
];

export const CONTACT_STATUS_OPTIONS = [
    { value: 'Active', label: 'Active' },
    { value: 'Inactive', label: 'Inactive' },
    { value: 'Pending', label: 'Pending' },
    { value: 'Closed', label: 'Closed' },
    { value: 'Merged', label: 'Merged' },
];

export const CONTACT_ACTIVITY_OPTIONS = [
    { value: 'active_7', label: 'Active Last 7d' },
    { value: 'active_30', label: 'Active Last 30d' },
    { value: 'stale_30', label: 'Stale > 30d' },
    { value: 'no_activity', label: 'No Activity' },
];

export const CONTACT_REACHABILITY_OPTIONS = [
    { value: 'has_phone', label: 'Has Phone' },
    { value: 'missing_phone', label: 'Missing Phone' },
    { value: 'has_email', label: 'Has Email' },
    { value: 'google_synced', label: 'Google Synced' },
    { value: 'not_synced', label: 'Not Synced' },
    { value: 'has_company', label: 'Has Company' },
];

export const CONTACT_LINKAGE_OPTIONS = [
    { value: 'has_inventory', label: 'Has Inventory' },
    { value: 'has_deals', label: 'Has Deals' },
    { value: 'has_leads', label: 'Has Leads' },
    { value: 'has_bookings', label: 'Has Bookings' },
    { value: 'no_crm_links', label: 'No CRM Links' },
];

export const CONTACT_CONSENT_OPTIONS = [
    { value: 'whatsapp_optout', label: 'WhatsApp Opt-Out' },
    { value: 'sms_optout', label: 'SMS Opt-Out' },
    { value: 'email_optout', label: 'Email Opt-Out' },
];

export const CONTACT_DATE_PRESETS = [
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

export function sanitizeContactFilters(raw: Partial<ContactFilters> = {}): ContactFilters {
    const s = raw || {};
    return {
        contactType: String(s.contactType || '').trim(),
        role: String(s.role || '').trim(),
        status: toStrArr(s.status),
        source: toStrArr(s.source),
        subSource: toStrArr(s.subSource),
        campaign: toStrArr(s.campaign),
        professionCategory: toStrArr(s.professionCategory),
        professionSubCategory: toStrArr(s.professionSubCategory),
        designation: toStrArr(s.designation),
        company: String(s.company || '').trim(),
        country: toStrArr(s.country),
        state: toStrArr(s.state),
        city: toStrArr(s.city),
        location: toStrArr(s.location),
        tehsil: toStrArr(s.tehsil),
        postOffice: toStrArr(s.postOffice),
        pincode: toStrArr(s.pincode),
        groups: toStrArr(s.groups),
        teams: toStrArr(s.teams),
        assignedTo: toStrArr(s.assignedTo),
        visibleTo: toStrArr(s.visibleTo),
        tags: toStrArr(s.tags),
        reachability: toStrArr(s.reachability),
        consentOptOut: toStrArr(s.consentOptOut),
        crmLinkage: toStrArr(s.crmLinkage),
        activityFilter: String(s.activityFilter || '').trim(),
        datePreset: String(s.datePreset || '').trim(),
        createdFrom: String(s.createdFrom || '').trim(),
        createdTo: String(s.createdTo || '').trim(),
    };
}

export function countActiveContactFilters(raw: Partial<ContactFilters> = {}): number {
    const f = sanitizeContactFilters(raw);
    let c = 0;
    if (f.contactType) c++;
    if (f.role) c++;
    if (f.status.length) c++;
    if (f.source.length) c++;
    if (f.subSource.length) c++;
    if (f.campaign.length) c++;
    if (f.professionCategory.length) c++;
    if (f.professionSubCategory.length) c++;
    if (f.designation.length) c++;
    if (f.company) c++;
    if (f.country.length) c++;
    if (f.state.length) c++;
    if (f.city.length) c++;
    if (f.location.length) c++;
    if (f.tehsil.length) c++;
    if (f.postOffice.length) c++;
    if (f.pincode.length) c++;
    if (f.groups.length) c++;
    if (f.teams.length) c++;
    if (f.assignedTo.length) c++;
    if (f.visibleTo.length) c++;
    if (f.tags.length) c++;
    if (f.reachability.length) c++;
    if (f.consentOptOut.length) c++;
    if (f.crmLinkage.length) c++;
    if (f.activityFilter) c++;
    if (f.datePreset || f.createdFrom || f.createdTo) c++;
    return c;
}

export function buildContactApiParams(raw: Partial<ContactFilters>): Record<string, string> {
    const f = sanitizeContactFilters(raw);
    const params: Record<string, string> = {};
    if (f.contactType) params.contactType = f.contactType;
    if (f.role) params.role = f.role;
    if (f.status.length) params.status = f.status.join(',');
    if (f.source.length) params.source = f.source.join(',');
    if (f.subSource.length) params.subSource = f.subSource.join(',');
    if (f.campaign.length) params.campaign = f.campaign.join(',');
    if (f.professionCategory.length) params.professionCategory = f.professionCategory.join(',');
    if (f.professionSubCategory.length) params.professionSubCategory = f.professionSubCategory.join(',');
    if (f.designation.length) params.designation = f.designation.join(',');
    if (f.company) params.company = f.company;
    if (f.country.length) params.country = f.country.join(',');
    if (f.state.length) params.state = f.state.join(',');
    if (f.city.length) params.city = f.city.join(',');
    if (f.location.length) params.location = f.location.join(',');
    if (f.tehsil.length) params.tehsil = f.tehsil.join(',');
    if (f.postOffice.length) params.postOffice = f.postOffice.join(',');
    if (f.pincode.length) params.pincode = f.pincode.join(',');
    if (f.groups.length) params.groups = f.groups.join(',');
    if (f.teams.length) params.teams = f.teams.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    if (f.visibleTo.length) params.visibleTo = f.visibleTo.join(',');
    if (f.tags.length) params.tags = f.tags.join(',');
    if (f.reachability.length) params.reachability = f.reachability.join(',');
    if (f.consentOptOut.length) params.consentOptOut = f.consentOptOut.join(',');
    if (f.crmLinkage.length) params.crmLinkage = f.crmLinkage.join(',');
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
