import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';
import { getIstPresetDateRange } from './bookingFilterUtils';

export interface CommunicationFilters {
    unreadOnly: boolean;
    hasAttachment: boolean;
    direction: string[];
    platform: string[];
    outcome: string[];
    entityType: string[];
    assignedTo: string[];
    teams: string[];
    timeFrame: string;
    dateFrom: string;
    dateTo: string;
    aiStatus: string;
}

export const EMPTY_COMMUNICATION_FILTERS: CommunicationFilters = {
    unreadOnly: false,
    hasAttachment: false,
    direction: [],
    platform: [],
    outcome: [],
    entityType: [],
    assignedTo: [],
    teams: [],
    timeFrame: '',
    dateFrom: '',
    dateTo: '',
    aiStatus: '',
};

export const BUILT_IN_COMMUNICATION_VIEWS: BuiltinPreset<CommunicationFilters>[] = [
    { id: 'all', label: 'All Stream', filters: {} },
    { id: 'unread', label: 'Unread Only', filters: { unreadOnly: true } },
    { id: 'unmatched', label: 'Unmatched', filters: { entityType: ['Unmatched'] } },
    { id: 'today', label: 'Today', filters: { timeFrame: 'today' } },
    { id: 'incoming_wa', label: 'Incoming WA', filters: { direction: ['Incoming'], platform: ['WhatsApp API', 'WhatsApp Web'] } },
    { id: 'missed_calls', label: 'Missed Calls', filters: { direction: ['Missed'] } },
    { id: 'attachments', label: 'With Media', filters: { hasAttachment: true } },
];

export const COMM_DIRECTION_OPTIONS = [
    { value: 'Incoming', label: 'Incoming' },
    { value: 'Outgoing', label: 'Outgoing' },
    { value: 'Missed', label: 'Missed' },
];

export const COMM_PLATFORM_OPTIONS = [
    { value: 'WhatsApp Web', label: 'WhatsApp Web' },
    { value: 'WhatsApp API', label: 'WhatsApp API' },
    { value: 'Website Chat', label: 'Website Chat' },
    { value: 'Mobile', label: 'Mobile' },
    { value: 'SMS Gateway', label: 'SMS Gateway' },
    { value: 'Email', label: 'Email' },
    { value: 'WebCRM', label: 'Web CRM' },
];

export const COMM_OUTCOME_OPTIONS = [
    { value: 'Unread', label: 'Unread' },
    { value: 'Delivered', label: 'Delivered' },
    { value: 'Sent', label: 'Sent' },
    { value: 'Read', label: 'Read' },
    { value: 'Completed', label: 'Completed' },
    { value: 'Received', label: 'Received' },
    { value: 'Failed', label: 'Failed' },
    { value: 'Pending', label: 'Pending' },
    { value: 'Handed Off', label: 'Handed Off' },
];

export const COMM_ENTITY_TYPE_OPTIONS = [
    { value: 'Lead', label: 'Lead' },
    { value: 'Contact', label: 'Contact' },
    { value: 'Unmatched', label: 'Unmatched' },
];

export const COMM_AI_STATUS_OPTIONS = [
    { value: 'active', label: 'Active Bot' },
    { value: 'handed_off', label: 'Handed Off' },
    { value: 'resolved', label: 'Resolved' },
];

export const COMM_TIMEFRAME_OPTIONS = [
    { value: 'today', label: 'Today' },
    { value: 'yesterday', label: 'Yesterday' },
    { value: 'last_7', label: 'Last 7d' },
    { value: 'last_30', label: 'Last 30d' },
    { value: 'this_month', label: 'This Month' },
    { value: 'last_month', label: 'Last Month' },
];

const toStrArr = (v: any): string[] =>
    Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof v === 'string' && v.trim()
        ? v.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

export function sanitizeCommunicationFilters(raw: Partial<CommunicationFilters> = {}): CommunicationFilters {
    const s = raw || {};
    return {
        unreadOnly: Boolean(s.unreadOnly),
        hasAttachment: Boolean(s.hasAttachment),
        direction: toStrArr(s.direction),
        platform: toStrArr(s.platform),
        outcome: toStrArr(s.outcome),
        entityType: toStrArr(s.entityType),
        assignedTo: toStrArr(s.assignedTo),
        teams: toStrArr(s.teams),
        timeFrame: String(s.timeFrame || '').trim(),
        dateFrom: String(s.dateFrom || '').trim(),
        dateTo: String(s.dateTo || '').trim(),
        aiStatus: String(s.aiStatus || '').trim(),
    };
}

export function countActiveCommunicationFilters(raw: Partial<CommunicationFilters> = {}): number {
    const f = sanitizeCommunicationFilters(raw);
    let c = 0;
    if (f.unreadOnly) c++;
    if (f.hasAttachment) c++;
    if (f.direction.length) c++;
    if (f.platform.length) c++;
    if (f.outcome.length) c++;
    if (f.entityType.length) c++;
    if (f.assignedTo.length) c++;
    if (f.teams.length) c++;
    if (f.timeFrame || f.dateFrom || f.dateTo) c++;
    if (f.aiStatus) c++;
    return c;
}

export function buildCommunicationApiParams(raw: Partial<CommunicationFilters>): Record<string, string> {
    const f = sanitizeCommunicationFilters(raw);
    const params: Record<string, string> = {};
    if (f.unreadOnly) params.unreadOnly = 'true';
    if (f.hasAttachment) params.hasAttachment = 'true';
    if (f.direction.length) params.direction = f.direction.join(',');
    if (f.platform.length) params.platform = f.platform.join(',');
    if (f.outcome.length) params.outcome = f.outcome.join(',');
    if (f.entityType.length) params.entityType = f.entityType.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    if (f.teams.length) params.teams = f.teams.join(',');
    if (f.timeFrame) {
        params.timeFrame = f.timeFrame;
        if (!f.dateFrom && !f.dateTo) {
            const b = getIstPresetDateRange(f.timeFrame);
            if (b.start) params.dateFrom = b.start;
            if (b.end) params.dateTo = b.end;
        }
    }
    if (f.dateFrom) params.dateFrom = f.dateFrom;
    if (f.dateTo) params.dateTo = f.dateTo;
    if (f.aiStatus) params.status = f.aiStatus;
    return params;
}
