import { BuiltinPreset, FilterOption } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export interface ActivityFilters {
    origin: string[];
    activityType: string[];
    status: string[];
    priority: string[];
    entityType: string[];
    assignedTo: string[];
    createdBy: string[];
    teams: string[];
    outcome: string[];
    purpose: string[];
    sentiment: string;
    project: string[];
    datePreset: string;
    startDate: string;
    endDate: string;
    createdFrom: string;
    createdTo: string;
    googleSyncedOnly: string;
    rentalBatchOnly: string;
    starredOnly: string;
}

export const EMPTY_ACTIVITY_FILTERS: ActivityFilters = {
    origin: [],
    activityType: [],
    status: [],
    priority: [],
    entityType: [],
    assignedTo: [],
    createdBy: [],
    teams: [],
    outcome: [],
    purpose: [],
    sentiment: '',
    project: [],
    datePreset: '',
    startDate: '',
    endDate: '',
    createdFrom: '',
    createdTo: '',
    googleSyncedOnly: '',
    rentalBatchOnly: '',
    starredOnly: '',
};

export interface ActivitySortOption {
    label: string;
    by: string;
    order: 1 | -1;
    icon: string;
}

export const ACTIVITY_SORT_OPTIONS: ActivitySortOption[] = [
    { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
    { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
    { label: 'Due Date', by: 'dueDate', order: 1, icon: 'calendar-outline' },
    { label: 'Newest Due', by: 'dueDate', order: -1, icon: 'calendar-number-outline' },
    { label: 'Recently Updated', by: 'updatedAt', order: -1, icon: 'flash-outline' },
    { label: 'Priority (High)', by: 'priority', order: -1, icon: 'alert-circle-outline' },
    { label: 'Priority (Low)', by: 'priority', order: 1, icon: 'arrow-down-circle-outline' },
    { label: 'A-Z Subject', by: 'subject', order: 1, icon: 'text-outline' },
];

export const DEFAULT_ACTIVITY_SORT: ActivitySortOption = ACTIVITY_SORT_OPTIONS[0];

export const DRAWER_ACTIONABLE_TYPES = [
    'Feedback',
    'Call',
    'Call Back',
    'Site Visit',
    'Meeting',
    'Task',
    'Follow Up',
    'Email',
    'Note',
];

export const DRAWER_OMNICHANNEL_TYPES = [
    'WhatsApp',
    'Marketing',
    'Social Post',
    'System Event',
    'System',
    'Status Change',
    'Portal Syndication',
    'Messaging',
];

export const ACTIVITY_ORIGIN_OPTIONS: FilterOption[] = [
    { value: 'Manual Follow-up', label: 'CRM Tasks & Feedback', sublabel: 'Manual Calls, Feedback, Site Visits & Tasks' },
    { value: 'Mobile Sync', label: 'Mobile Call Sync', sublabel: 'Synced mobile call logs & SMS records' },
    { value: 'System Automated', label: 'Omnichannel & System', sublabel: 'WhatsApp, Marketing, Social & System logs' },
    { value: 'All', label: 'All Activity Origins', sublabel: 'Unfiltered view across CRM + Mobile + Automated' },
];

export const ACTIVITY_STATUS_OPTIONS: FilterOption[] = [
    { value: 'Overdue', label: 'Overdue', toneColor: '#EF4444' },
    { value: 'Upcoming', label: 'Upcoming', toneColor: '#3B82F6' },
    { value: 'Pending', label: 'Pending', toneColor: '#F59E0B' },
    { value: 'In Progress', label: 'In Progress', toneColor: '#6366F1' },
    { value: 'Completed', label: 'Completed', toneColor: '#10B981' },
    { value: 'Deferred', label: 'Deferred', toneColor: '#64748B' },
];

export const ACTIVITY_OMNICHANNEL_STATUS_OPTIONS: FilterOption[] = [
    { value: 'Sent', label: 'Sent', toneColor: '#0EA5E9' },
    { value: 'Failed', label: 'Failed', toneColor: '#EF4444' },
];

export const ACTIVITY_PRIORITY_OPTIONS: FilterOption[] = [
    { value: 'High', label: 'High', toneColor: '#EF4444' },
    { value: 'Normal', label: 'Normal', toneColor: '#F59E0B' },
    { value: 'Low', label: 'Low', toneColor: '#10B981' },
];

export const ACTIVITY_ENTITY_TYPE_OPTIONS: FilterOption[] = [
    { value: 'Inventory', label: 'Inventory' },
    { value: 'Lead', label: 'Lead' },
    { value: 'Deal', label: 'Deal' },
    { value: 'Contact', label: 'Contact' },
    { value: 'Company', label: 'Company' },
    { value: 'Project', label: 'Project' },
];

export const ACTIVITY_SENTIMENT_OPTIONS: FilterOption[] = [
    { value: 'positive', label: 'Positive Outcome', toneColor: '#10B981' },
    { value: 'negative', label: 'Negative / Missed', toneColor: '#EF4444' },
    { value: 'pending', label: 'Open / Pending', toneColor: '#F59E0B' },
];

export const ACTIVITY_DATE_PRESETS: FilterOption[] = [
    { value: 'today', label: 'Today' },
    { value: 'tomorrow', label: 'Tomorrow' },
    { value: 'yesterday', label: 'Yesterday' },
    { value: 'this_week', label: 'This Week' },
    { value: 'next_7', label: 'Next 7d' },
    { value: 'last_7', label: 'Last 7d' },
    { value: 'last_30', label: 'Last 30d' },
];

export const ACTIVITY_FILTER_CHIP_LABELS: Record<string, string> = {
    origin: 'Origin',
    activityType: 'Activity Type',
    status: 'Status',
    priority: 'Priority',
    entityType: 'Related Module',
    assignedTo: 'Assigned To',
    createdBy: 'Created By',
    teams: 'Assigned Team',
    outcome: 'Outcome / Feedback',
    purpose: 'Purpose',
    sentiment: 'Outcome Sentiment',
    project: 'Project',
    datePreset: 'Schedule Preset',
    startDate: 'Due From (IST)',
    endDate: 'Due To (IST)',
    createdFrom: 'Created From',
    createdTo: 'Created To',
    googleSyncedOnly: 'Calendar Synced',
    rentalBatchOnly: 'Rental Tour Batch',
    starredOnly: 'Starred Only',
};

export const BUILT_IN_ACTIVITY_PRESETS: BuiltinPreset<ActivityFilters>[] = [
    {
        id: 'builtin-overdue-tasks',
        label: 'Overdue Tasks',
        icon: 'alert-circle-outline',
        filters: { status: ['Overdue'] },
    },
    {
        id: 'builtin-feedback-tasks',
        label: 'Inventory Feedback',
        icon: 'chatbubble-ellipses-outline',
        filters: { activityType: ['Feedback'] },
    },
    {
        id: 'builtin-high-priority',
        label: 'High Priority',
        icon: 'flag-outline',
        filters: { priority: ['High'] },
    },
    {
        id: 'builtin-unassigned',
        label: 'Unassigned Tasks',
        icon: 'person-remove-outline',
        filters: { assignedTo: ['unassigned'] },
    },
    {
        id: 'builtin-mobile-sync',
        label: 'Mobile Call Sync',
        icon: 'phone-portrait-outline',
        filters: { origin: ['Mobile Sync'] },
    },
    {
        id: 'builtin-site-visits',
        label: 'Site Visits & Deals',
        icon: 'map-outline',
        filters: { activityType: ['Site Visit'], entityType: ['Deal', 'Lead', 'Inventory'] },
    },
];

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

function formatIstDateString(date: Date): string {
    return IST_DATE_FORMATTER.format(date);
}

export function getIstActivityPresetDateRange(preset: string): { from?: string; to?: string } {
    const clean = String(preset || '').trim().toLowerCase();
    const todayStr = formatIstDateString(new Date());
    const todayMidIst = new Date(`${todayStr}T12:00:00.000+05:30`);
    const msDay = 86400000;

    if (clean === 'today') return { from: todayStr, to: todayStr };
    if (clean === 'yesterday') {
        const y = formatIstDateString(new Date(todayMidIst.getTime() - msDay));
        return { from: y, to: y };
    }
    if (clean === 'tomorrow') {
        const t = formatIstDateString(new Date(todayMidIst.getTime() + msDay));
        return { from: t, to: t };
    }
    if (clean === 'next_7') {
        return { from: todayStr, to: formatIstDateString(new Date(todayMidIst.getTime() + 6 * msDay)) };
    }
    if (clean === 'last_7') {
        return { from: formatIstDateString(new Date(todayMidIst.getTime() - 6 * msDay)), to: todayStr };
    }
    if (clean === 'last_30') {
        return { from: formatIstDateString(new Date(todayMidIst.getTime() - 29 * msDay)), to: todayStr };
    }
    if (clean === 'this_week') {
        const dow = todayMidIst.getUTCDay();
        return {
            from: formatIstDateString(new Date(todayMidIst.getTime() - dow * msDay)),
            to: formatIstDateString(new Date(todayMidIst.getTime() + (6 - dow) * msDay)),
        };
    }
    const fallback = getIstPresetDateRange(clean);
    return { from: fallback.start, to: fallback.end };
}

const ARRAY_KEYS = new Set<keyof ActivityFilters>([
    'origin',
    'activityType',
    'status',
    'priority',
    'entityType',
    'assignedTo',
    'createdBy',
    'teams',
    'outcome',
    'purpose',
    'project',
]);

export function sanitizeActivityFilters(raw: Partial<ActivityFilters> = {}): ActivityFilters {
    const out: ActivityFilters = { ...EMPTY_ACTIVITY_FILTERS };
    if (!raw || typeof raw !== 'object') return out;

    for (const key of Object.keys(EMPTY_ACTIVITY_FILTERS) as (keyof ActivityFilters)[]) {
        const val = raw[key];
        if (ARRAY_KEYS.has(key)) {
            const arr = Array.isArray(val) ? val : typeof val === 'string' && val ? val.split(',') : [];
            const cleaned = Array.from(
                new Set(
                    arr
                        .map((v) => String(v ?? '').trim())
                        .filter((v) => v && !(key === 'activityType' && v.toLowerCase() === 'all'))
                )
            );
            (out[key] as string[]) = cleaned;
        } else if (typeof val === 'string') {
            (out[key] as string) = val.trim();
        }
    }

    if (!out.startDate && !out.endDate && out.datePreset !== 'custom') {
        if (!out.datePreset) out.datePreset = '';
    }
    return out;
}

export function countActiveActivityFilters(filters: ActivityFilters = EMPTY_ACTIVITY_FILTERS): number {
    const clean = sanitizeActivityFilters(filters);
    let count = 0;
    for (const [key, val] of Object.entries(clean)) {
        if (key === 'datePreset') continue;
        if (Array.isArray(val)) {
            if (val.length > 0) count += 1;
        } else if (typeof val === 'string' && val.trim() !== '') {
            count += 1;
        }
    }
    return count;
}

export function buildActivityApiParams(
    filters: ActivityFilters,
    extras: {
        typeFilter?: string;
        statusFilter?: string;
        sortBy?: string;
        sortOrder?: number;
        search?: string;
    } = {}
): Record<string, any> {
    const clean = sanitizeActivityFilters(filters);
    const params: Record<string, any> = {};

    const arrayFields: (keyof ActivityFilters)[] = [
        'origin',
        'activityType',
        'status',
        'priority',
        'entityType',
        'assignedTo',
        'createdBy',
        'teams',
        'outcome',
        'purpose',
        'project',
    ];

    for (const field of arrayFields) {
        const vals = clean[field] as string[];
        if (vals && vals.length > 0) {
            params[field] = vals.join(',');
        }
    }

    if (clean.sentiment) params.sentiment = clean.sentiment;
    if (clean.datePreset && clean.datePreset !== 'custom') params.datePreset = clean.datePreset;
    if (clean.startDate) params.startDate = clean.startDate;
    if (clean.endDate) params.endDate = clean.endDate;
    if (clean.createdFrom) params.createdFrom = clean.createdFrom;
    if (clean.createdTo) params.createdTo = clean.createdTo;
    if (clean.googleSyncedOnly === 'true') params.googleSyncedOnly = 'true';
    if (clean.rentalBatchOnly === 'true') params.rentalBatchOnly = 'true';
    if (clean.starredOnly === 'true') params.starredOnly = 'true';

    // Combine quick top tabs with drawer filters cleanly
    const quickType = extras.typeFilter && extras.typeFilter !== 'All' ? extras.typeFilter : '';
    if (quickType) {
        if (params.activityType) {
            const set = new Set(String(params.activityType).split(',').map((s) => s.trim()).filter(Boolean));
            set.add(quickType);
            params.activityType = Array.from(set).join(',');
        } else {
            params.type = quickType;
        }
    }

    const quickStatus = extras.statusFilter && extras.statusFilter !== 'All' ? extras.statusFilter : '';
    if (!params.status && quickStatus) {
        if (['Pending', 'Completed', 'In Progress', 'Overdue', 'Upcoming', 'Deferred'].includes(quickStatus)) {
            params.status = quickStatus;
        } else if (quickStatus === 'Today') {
            if (!params.datePreset && !params.startDate && !params.endDate) {
                params.datePreset = 'today';
            }
        }
    }

    if (extras.sortBy) params.sortBy = extras.sortBy;
    if (extras.sortOrder !== undefined) params.sortOrder = String(extras.sortOrder);
    if (extras.search && extras.search.trim()) params.search = extras.search.trim();

    return params;
}

export function normalizeActivityTypeKey(rawType: unknown): string {
    const clean = String(rawType ?? '').trim().toLowerCase();
    if (clean === 'followup' || clean === 'follow_up' || clean === 'follow up') return 'follow up';
    if (clean === 'site_visit' || clean === 'sitevisit' || clean === 'site visit') return 'site visit';
    if (clean === 'call_back' || clean === 'callback' || clean === 'call back') return 'call back';
    return clean;
}

const SENTIMENT_LABELS: Record<string, string> = {
    positive: 'Positive Outcome',
    negative: 'Negative / Missed',
    pending: 'Open / Pending',
};

export function formatActivityFilterChipValue(
    key: string,
    val: any,
    ctx: { facets?: any; users?: any[]; teams?: any[] } = {}
): string {
    const arr = Array.isArray(val) ? val.filter(Boolean) : [val];
    if (arr.length === 0) return '';

    if (key === 'assignedTo' || key === 'createdBy') {
        const facetUsers = Array.isArray(ctx.facets?.assignedUsers) ? ctx.facets.assignedUsers : [];
        const userList = Array.isArray(ctx.users) ? ctx.users : [];
        return arr
            .map((id) => {
                if (String(id).toLowerCase() === 'unassigned') return 'Unassigned';
                const fMatch = facetUsers.find((u: any) => String(u.value) === String(id));
                if (fMatch) return fMatch.label;
                if (OBJECT_ID_REGEX.test(String(id))) {
                    const u = userList.find((item: any) => String(item._id || item.id) === String(id));
                    return u ? (u.fullName || u.name || String(id)) : String(id);
                }
                return String(id);
            })
            .join(', ');
    }

    if (key === 'teams') {
        const facetTeams = Array.isArray(ctx.facets?.teams) ? ctx.facets.teams : [];
        const teamList = Array.isArray(ctx.teams) ? ctx.teams : [];
        return arr
            .map((id) => {
                if (String(id).toLowerCase() === 'unassigned') return 'No Team';
                const fMatch = facetTeams.find((t: any) => String(t.value) === String(id));
                if (fMatch) return fMatch.label;
                const t = teamList.find((item: any) => String(item._id || item.id) === String(id));
                return t ? (t.name || t.lookup_value || String(id)) : String(id);
            })
            .join(', ');
    }

    if (key === 'sentiment') {
        return SENTIMENT_LABELS[String(val).toLowerCase()] || String(val);
    }

    if (key === 'googleSyncedOnly' || key === 'rentalBatchOnly' || key === 'starredOnly') {
        return String(val).toLowerCase() === 'true' ? 'Yes' : 'No';
    }

    return arr.join(', ');
}
