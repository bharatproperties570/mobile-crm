export interface BookingFilters {
    type: string; // '' | 'Sale' | 'Rental'
    status: string[];
    rentalStatus: string[];
    health: string[];
    paymentStatus: string[];
    commissionStatus: string[];
    closingStatus: string[];
    dealLink: string;
    project: string[];
    salesAgent: string[];
    channelPartner: string[];
    teams: string[];
    dateField: string;
    datePreset: string;
    dateFrom: string;
    dateTo: string;
    minValue: string;
    maxValue: string;
    view: string;
}

export interface BookingSortConfig {
    sortBy: string;
    sortOrder: 1 | -1;
    label: string;
    icon?: string;
}

export const DEFAULT_BOOKING_FILTERS: BookingFilters = {
    type: '',
    status: [],
    rentalStatus: [],
    health: [],
    paymentStatus: [],
    commissionStatus: [],
    closingStatus: [],
    dealLink: '',
    project: [],
    salesAgent: [],
    channelPartner: [],
    teams: [],
    dateField: 'bookingDate',
    datePreset: '',
    dateFrom: '',
    dateTo: '',
    minValue: '',
    maxValue: '',
    view: '',
};

export const DEFAULT_BOOKING_SORT: BookingSortConfig = {
    sortBy: 'unitNo',
    sortOrder: 1,
    label: 'Unit Sequence',
    icon: 'grid-outline',
};

export const BOOKING_STATUS_OPTIONS = [
    'Pending',
    'Booked',
    'Agreement',
    'Registry',
    'Cancelled',
];

export const RENTAL_TENANCY_STATUS_OPTIONS = [
    'Reserved',
    'Token Paid',
    'Pending KYC',
    'Active',
    'Notice Period',
    'Terminated',
    'Completed',
];

export const BOOKING_HEALTH_OPTIONS = [
    'On Track',
    'At Risk',
    'Delayed',
    'Critical',
];

export const BOOKING_PAYMENT_STATUS_OPTIONS = [
    { value: 'balance_due', label: 'Balance Pending' },
    { value: 'partial', label: 'Partial Paid' },
    { value: 'fully_paid', label: 'Fully Paid' },
    { value: 'unpaid', label: 'Unpaid / No Payment' },
    { value: 'overdue_installment', label: 'Installment Overdue' },
    { value: 'receipt_missing', label: 'Receipt Missing' },
];

export const BOOKING_COMMISSION_STATUS_OPTIONS = [
    { value: 'pending', label: 'Commission Pending' },
    { value: 'partial', label: 'Partially Received' },
    { value: 'received', label: 'Fully Received' },
    { value: 'unconfigured', label: 'Zero / Unconfigured' },
];

export const BOOKING_CLOSING_STATUS_OPTIONS = [
    { value: 'closed', label: 'Closed / Transferred' },
    { value: 'open', label: 'Pending Closing' },
    { value: 'checklist_incomplete', label: 'Checklist Incomplete' },
    { value: 'feedback_pending', label: 'Feedback Pending' },
];

export const BOOKING_DEAL_LINK_OPTIONS = [
    { value: '', label: 'All Origins' },
    { value: 'deal_linked', label: 'Deal-Linked' },
    { value: 'manual', label: 'Direct / Manual' },
];

export const BOOKING_DATE_FIELD_OPTIONS = [
    { value: 'bookingDate', label: 'Booking Date' },
    { value: 'agreementDate', label: 'Agreement Date' },
    { value: 'finalPaymentDate', label: 'Final Payment Date' },
    { value: 'registryDate', label: 'Registry Date' },
    { value: 'createdAt', label: 'Created Date' },
    { value: 'closingDate', label: 'Closing Date' },
];

export const BOOKING_DATE_PRESET_OPTIONS = [
    { value: 'today', label: 'Today' },
    { value: 'yesterday', label: 'Yesterday' },
    { value: 'last_7', label: 'Last 7 Days' },
    { value: 'last_30', label: 'Last 30 Days' },
    { value: 'this_month', label: 'This Month' },
    { value: 'last_month', label: 'Last Month' },
    { value: 'this_quarter', label: 'This Quarter' },
    { value: 'next_7', label: 'Next 7 Days' },
    { value: 'next_30', label: 'Next 30 Days' },
];

export const BOOKING_SORT_OPTIONS: BookingSortConfig[] = [
    { sortBy: 'unitNo', sortOrder: 1, label: 'Unit Sequence', icon: 'grid-outline' },
    { sortBy: 'bookingDate', sortOrder: -1, label: 'Latest Booking Date', icon: 'time-outline' },
    { sortBy: 'bookingDate', sortOrder: 1, label: 'Oldest Booking Date', icon: 'hourglass-outline' },
    { sortBy: 'totalDealAmount', sortOrder: -1, label: 'Highest Deal Value', icon: 'trending-up-outline' },
    { sortBy: 'totalDealAmount', sortOrder: 1, label: 'Lowest Deal Value', icon: 'trending-down-outline' },
    { sortBy: 'totalBalanceAmount', sortOrder: -1, label: 'Highest Balance Due', icon: 'alert-circle-outline' },
    { sortBy: 'commissionPending', sortOrder: -1, label: 'Highest Commission Pending', icon: 'wallet-outline' },
    { sortBy: 'health', sortOrder: -1, label: 'Health Risk (Critical First)', icon: 'pulse-outline' },
    { sortBy: 'agreementDate', sortOrder: 1, label: 'Upcoming Agreement Date', icon: 'document-text-outline' },
    { sortBy: 'finalPaymentDate', sortOrder: 1, label: 'Upcoming Final Payment', icon: 'calendar-outline' },
];

export interface BookingSavedView {
    id: string;
    name: string;
    isSystem: boolean;
    filters: BookingFilters;
}

export const BOOKING_BUILTIN_VIEWS: BookingSavedView[] = [
    {
        id: 'all_bookings',
        name: 'All Post-Sales',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS },
    },
    {
        id: 'at_risk_escalations',
        name: 'At Risk & Escalations',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS, health: ['At Risk', 'Delayed', 'Critical'] },
    },
    {
        id: 'payment_overdues',
        name: 'Overdue & Balance Pending',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS, paymentStatus: ['overdue_installment', 'balance_due'] },
    },
    {
        id: 'commission_pending',
        name: 'Commission Receivable',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS, commissionStatus: ['pending', 'partial'] },
    },
    {
        id: 'ready_for_closing',
        name: 'Pending Registry / Closing',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS, status: ['Booked', 'Agreement'], closingStatus: ['open'] },
    },
    {
        id: 'active_rentals',
        name: 'Active Tenancies',
        isSystem: true,
        filters: { ...DEFAULT_BOOKING_FILTERS, type: 'Rental', rentalStatus: ['Active', 'Notice Period'] },
    },
];

const normalizeStringArray = (val: any): string[] => {
    if (Array.isArray(val)) {
        return Array.from(
            new Set(val.map((i) => String(i ?? '').trim()).filter((i) => i && i !== 'All'))
        );
    }
    if (typeof val === 'string' && val.trim()) {
        return Array.from(
            new Set(val.split(',').map((i) => i.trim()).filter((i) => i && i !== 'All'))
        );
    }
    return [];
};

const normalizeScalar = (val: any): string => {
    if (val === undefined || val === null) return '';
    const trimmed = String(val).trim();
    return trimmed === 'All' ? '' : trimmed;
};

const sanitizeNumericInput = (val: any): string => {
    const clean = normalizeScalar(val);
    if (!clean) return '';
    const num = Number(clean);
    return Number.isFinite(num) && num >= 0 ? String(num) : '';
};

const formatIstDateString = (date: Date): string => {
    const offsetMs = 5.5 * 60 * 60 * 1000;
    const ist = new Date(date.getTime() + offsetMs);
    return ist.toISOString().slice(0, 10);
};

export const getIstBookingPresetDateRange = (preset: string): { start: string; end: string } => {
    const clean = String(preset || '').trim().toLowerCase();
    if (!clean) return { start: '', end: '' };

    const todayStr = formatIstDateString(new Date());
    const mid = new Date(`${todayStr}T12:00:00.000+05:30`);
    const msDay = 86400000;

    if (clean === 'today') return { start: todayStr, end: todayStr };
    if (clean === 'yesterday') {
        const y = formatIstDateString(new Date(mid.getTime() - msDay));
        return { start: y, end: y };
    }
    if (clean === 'last_7') {
        return { start: formatIstDateString(new Date(mid.getTime() - 6 * msDay)), end: todayStr };
    }
    if (clean === 'last_30') {
        return { start: formatIstDateString(new Date(mid.getTime() - 29 * msDay)), end: todayStr };
    }
    if (clean === 'this_month') {
        const [yr, mo] = todayStr.split('-');
        return { start: `${yr}-${mo}-01`, end: todayStr };
    }
    if (clean === 'last_month') {
        const d = new Date(mid.getTime());
        d.setUTCMonth(d.getUTCMonth() - 1);
        const yr = d.getUTCFullYear();
        const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
        const lastDay = new Date(Date.UTC(yr, d.getUTCMonth() + 1, 0)).getUTCDate();
        return { start: `${yr}-${mo}-01`, end: `${yr}-${mo}-${String(lastDay).padStart(2, '0')}` };
    }
    if (clean === 'this_quarter') {
        const [yrStr, moStr] = todayStr.split('-');
        const mo = Number(moStr);
        const qStartMo = String(Math.floor((mo - 1) / 3) * 3 + 1).padStart(2, '0');
        return { start: `${yrStr}-${qStartMo}-01`, end: todayStr };
    }
    if (clean === 'next_7') {
        return { start: todayStr, end: formatIstDateString(new Date(mid.getTime() + 6 * msDay)) };
    }
    if (clean === 'next_30') {
        return { start: todayStr, end: formatIstDateString(new Date(mid.getTime() + 29 * msDay)) };
    }
    return { start: '', end: '' };
};

export const getIstPresetDateRange = getIstBookingPresetDateRange;

export const sanitizeBookingFilters = (raw: Partial<BookingFilters> = {}): BookingFilters => {
    const safe = raw && typeof raw === 'object' ? raw : {};
    const dateField = normalizeScalar(safe.dateField);
    const validDateFields = new Set(BOOKING_DATE_FIELD_OPTIONS.map((o) => o.value));

    return {
        type: normalizeScalar(safe.type),
        status: normalizeStringArray(safe.status),
        rentalStatus: normalizeStringArray(safe.rentalStatus),
        health: normalizeStringArray(safe.health),
        paymentStatus: normalizeStringArray(safe.paymentStatus),
        commissionStatus: normalizeStringArray(safe.commissionStatus),
        closingStatus: normalizeStringArray(safe.closingStatus),
        dealLink: normalizeScalar(safe.dealLink),
        project: normalizeStringArray(safe.project),
        salesAgent: normalizeStringArray(safe.salesAgent),
        channelPartner: normalizeStringArray(safe.channelPartner),
        teams: normalizeStringArray(safe.teams),
        dateField: validDateFields.has(dateField) ? dateField : 'bookingDate',
        datePreset: normalizeScalar(safe.datePreset),
        dateFrom: normalizeScalar(safe.dateFrom),
        dateTo: normalizeScalar(safe.dateTo),
        minValue: sanitizeNumericInput(safe.minValue),
        maxValue: sanitizeNumericInput(safe.maxValue),
        view: normalizeScalar(safe.view),
    };
};

export const countActiveBookingFilters = (filters: Partial<BookingFilters> = {}): number => {
    const s = sanitizeBookingFilters(filters);
    let count = 0;
    if (s.type) count += 1;
    if (s.status.length > 0) count += 1;
    if (s.rentalStatus.length > 0) count += 1;
    if (s.health.length > 0) count += 1;
    if (s.paymentStatus.length > 0) count += 1;
    if (s.commissionStatus.length > 0) count += 1;
    if (s.closingStatus.length > 0) count += 1;
    if (s.dealLink) count += 1;
    if (s.project.length > 0) count += 1;
    if (s.salesAgent.length > 0) count += 1;
    if (s.channelPartner.length > 0) count += 1;
    if (s.teams.length > 0) count += 1;
    if (s.datePreset) count += 1;
    else {
        if (s.dateFrom) count += 1;
        if (s.dateTo) count += 1;
    }
    if (s.minValue) count += 1;
    if (s.maxValue) count += 1;
    return count;
};

export const buildBookingApiParams = (
    filters: Partial<BookingFilters>,
    sortConfig: BookingSortConfig = DEFAULT_BOOKING_SORT,
    search: string = ''
): Record<string, string | number> => {
    const s = sanitizeBookingFilters(filters);
    const params: Record<string, string | number> = {
        limit: 50,
        includeFacets: 'true',
        includeStats: 'true',
        sortBy: sortConfig.sortBy || 'unitNo',
        sortOrder: sortConfig.sortOrder ?? 1,
    };

    if (s.type) params.type = s.type;
    if (s.status.length) params.status = s.status.join(',');
    if (s.rentalStatus.length) params.rentalStatus = s.rentalStatus.join(',');
    if (s.health.length) params.health = s.health.join(',');
    if (s.paymentStatus.length) params.paymentStatus = s.paymentStatus.join(',');
    if (s.commissionStatus.length) params.commissionStatus = s.commissionStatus.join(',');
    if (s.closingStatus.length) params.closingStatus = s.closingStatus.join(',');
    if (s.dealLink) params.dealLink = s.dealLink;
    if (s.project.length) params.project = s.project.join(',');
    if (s.salesAgent.length) params.salesAgent = s.salesAgent.join(',');
    if (s.channelPartner.length) params.channelPartner = s.channelPartner.join(',');
    if (s.teams.length) params.teams = s.teams.join(',');
    if (s.dateField && s.dateField !== 'bookingDate') params.dateField = s.dateField;
    if (s.datePreset) {
        params.datePreset = s.datePreset;
        if (!s.dateFrom && !s.dateTo) {
            const bounds = getIstPresetDateRange(s.datePreset);
            if (bounds.start) params.dateFrom = bounds.start;
            if (bounds.end) params.dateTo = bounds.end;
        }
    }
    if (s.dateFrom) params.dateFrom = s.dateFrom;
    if (s.dateTo) params.dateTo = s.dateTo;
    if (s.minValue) params.minValue = s.minValue;
    if (s.maxValue) params.maxValue = s.maxValue;
    if (s.view) params.view = s.view;
    if (search.trim()) params.search = search.trim();

    return params;
};

const LABEL_MAP: Record<string, string> = {
    unpaid: 'Unpaid / No Payment',
    partial: 'Partial Paid',
    fully_paid: 'Fully Paid',
    balance_due: 'Balance Pending',
    overdue_installment: 'Installment Overdue',
    receipt_missing: 'Receipt Missing',
    pending: 'Commission Pending',
    received: 'Fully Received',
    unconfigured: 'Zero / Unconfigured',
    closed: 'Closed / Transferred',
    open: 'Pending Closing',
    checklist_incomplete: 'Checklist Incomplete',
    feedback_pending: 'Feedback Pending',
    deal_linked: 'Deal-Linked',
    manual: 'Direct / Manual',
    unassigned: 'Unassigned',
    direct: 'Direct (No CP)',
};

export interface BookingFilterChip {
    id: string;
    key: keyof BookingFilters;
    value?: string;
    label: string;
}

export const getActiveBookingChips = (
    filters: Partial<BookingFilters>,
    dictionaries: {
        agentMap?: Record<string, string>;
        teamMap?: Record<string, string>;
    } = {}
): BookingFilterChip[] => {
    const s = sanitizeBookingFilters(filters);
    const chips: BookingFilterChip[] = [];
    const { agentMap = {}, teamMap = {} } = dictionaries;

    if (s.type) chips.push({ id: `type:${s.type}`, key: 'type', label: `Type: ${s.type}` });
    s.status.forEach((v) => chips.push({ id: `status:${v}`, key: 'status', value: v, label: `Stage: ${v}` }));
    s.rentalStatus.forEach((v) => chips.push({ id: `rental:${v}`, key: 'rentalStatus', value: v, label: `Rental: ${v}` }));
    s.health.forEach((v) => chips.push({ id: `health:${v}`, key: 'health', value: v, label: `Health: ${v}` }));
    s.paymentStatus.forEach((v) => chips.push({ id: `pay:${v}`, key: 'paymentStatus', value: v, label: LABEL_MAP[v] || v }));
    s.commissionStatus.forEach((v) => chips.push({ id: `comm:${v}`, key: 'commissionStatus', value: v, label: `Comm: ${LABEL_MAP[v] || v}` }));
    s.closingStatus.forEach((v) => chips.push({ id: `close:${v}`, key: 'closingStatus', value: v, label: LABEL_MAP[v] || v }));
    if (s.dealLink) chips.push({ id: `link:${s.dealLink}`, key: 'dealLink', label: LABEL_MAP[s.dealLink] || s.dealLink });
    s.project.forEach((v) => chips.push({ id: `proj:${v}`, key: 'project', value: v, label: `Project: ${v}` }));
    s.salesAgent.forEach((v) => chips.push({ id: `agent:${v}`, key: 'salesAgent', value: v, label: `Agent: ${agentMap[v] || LABEL_MAP[v] || v}` }));
    s.teams.forEach((v) => chips.push({ id: `team:${v}`, key: 'teams', value: v, label: `Team: ${teamMap[v] || LABEL_MAP[v] || v}` }));
    if (s.datePreset) {
        const presetLabel = BOOKING_DATE_PRESET_OPTIONS.find((p) => p.value === s.datePreset)?.label || s.datePreset;
        chips.push({ id: `preset:${s.datePreset}`, key: 'datePreset', label: `Date: ${presetLabel}` });
    } else {
        if (s.dateFrom) chips.push({ id: `from:${s.dateFrom}`, key: 'dateFrom', label: `From: ${s.dateFrom}` });
        if (s.dateTo) chips.push({ id: `to:${s.dateTo}`, key: 'dateTo', label: `To: ${s.dateTo}` });
    }
    if (s.minValue) chips.push({ id: `min:${s.minValue}`, key: 'minValue', label: `Min: ₹${Number(s.minValue).toLocaleString('en-IN')}` });
    if (s.maxValue) chips.push({ id: `max:${s.maxValue}`, key: 'maxValue', label: `Max: ₹${Number(s.maxValue).toLocaleString('en-IN')}` });

    return chips;
};

export const removeBookingFilterChip = (
    filters: Partial<BookingFilters>,
    key: keyof BookingFilters,
    value?: string
): BookingFilters => {
    const next = { ...sanitizeBookingFilters(filters), view: '' };
    if (key === 'datePreset') {
        next.datePreset = '';
        next.dateFrom = '';
        next.dateTo = '';
        return next;
    }
    if (Array.isArray(next[key])) {
        (next[key] as string[]) = value
            ? (next[key] as string[]).filter((item) => item !== value)
            : [];
        return next;
    }
    (next[key] as string) = '';
    return next;
};

export const computeBookingHealthLabel = (booking: any): string => {
    if (booking?.health) return booking.health;
    const dateStr = booking?.dealDate || booking?.bookingDate;
    if (!dateStr) return 'On Track';
    const diffDays = (new Date(dateStr).getTime() - Date.now()) / 86400000;
    if (diffDays < 0) return 'Critical';
    if (diffDays <= 7) return 'At Risk';
    if (diffDays <= 14) return 'Delayed';
    return 'On Track';
};

export const applyLocalBookingFilters = (
    bookings: any[],
    filters: Partial<BookingFilters>,
    search: string
): any[] => {
    const s = sanitizeBookingFilters(filters);
    const q = search.trim().toLowerCase();

    return (bookings || []).filter((b) => {
        if (q) {
            const idMatch = (b.id || b.applicationNo || '').toLowerCase().includes(q);
            const nameMatch = (b.customer?.buyer?.name || b.lead?.name || '').toLowerCase().includes(q);
            const projectMatch = (b.property?.project || b.property?.projectName || b.resolvedProject || '').toLowerCase().includes(q);
            const unitMatch = (b.property?.unit || b.property?.unitNo || '').toLowerCase().includes(q);
            if (!idMatch && !nameMatch && !projectMatch && !unitMatch) return false;
        }

        if (s.type) {
            const isRental = b.type === 'Rent' || b.type === 'Lease' || b.type === 'Rental' || b.dealType === 'Rental' || Boolean(b.rentalBookingMeta?.tenancyId);
            if (s.type === 'Rental' && !isRental) return false;
            if (s.type === 'Sale' && isRental) return false;
        }

        if (s.status.length > 0) {
            const st = String(b.status || b.stage || 'Pending');
            if (!s.status.includes(st)) return false;
        }

        if (s.rentalStatus.length > 0) {
            const rst = String(b.rentalBookingMeta?.tenancyStatus || b.rentalStatus || '');
            if (!s.rentalStatus.includes(rst)) return false;
        }

        if (s.health.length > 0) {
            const hl = computeBookingHealthLabel(b);
            if (!s.health.includes(hl)) return false;
        }

        if (s.project.length > 0) {
            const proj = b.property?.project || b.property?.projectName || b.resolvedProject || '';
            if (!s.project.includes(proj)) return false;
        }

        const dealVal = Number(b.financials?.dealValue || b.totalDealAmount || 0);
        if (s.minValue && dealVal < Number(s.minValue)) return false;
        if (s.maxValue && dealVal > Number(s.maxValue)) return false;

        return true;
    });
};

const HEALTH_WEIGHT: Record<string, number> = {
    Critical: 4,
    Delayed: 3,
    'At Risk': 2,
    'On Track': 1,
};

export const sortBookingsLocally = (
    bookings: any[],
    sortConfig: BookingSortConfig = DEFAULT_BOOKING_SORT
): any[] => {
    const arr = [...(bookings || [])];
    const order = sortConfig?.sortOrder ?? -1;
    const by = sortConfig?.sortBy || 'bookingDate';

    return arr.sort((a, b) => {
        if (by === 'unitNo') {
            const ua = String(a?.property?.unitNo || a?.property?.unitNumber || a?.property?.unit || a?.unitNumber || a?.unitNo || a?.applicationNo || '').trim();
            const ub = String(b?.property?.unitNo || b?.property?.unitNumber || b?.property?.unit || b?.unitNumber || b?.unitNo || b?.applicationNo || '').trim();
            if (!ua && !ub) return 0;
            if (!ua) return 1;
            if (!ub) return -1;
            return ua.localeCompare(ub, undefined, { numeric: true, sensitivity: 'base' }) * order;
        }
        if (by === 'health') {
            const wa = HEALTH_WEIGHT[computeBookingHealthLabel(a)] || 1;
            const wb = HEALTH_WEIGHT[computeBookingHealthLabel(b)] || 1;
            return (wa - wb) * order;
        }
        if (by === 'totalDealAmount') {
            const va = Number(a.financials?.dealValue || a.totalDealAmount || 0);
            const vb = Number(b.financials?.dealValue || b.totalDealAmount || 0);
            return (va - vb) * order;
        }
        if (by === 'totalBalanceAmount') {
            const va = Number(a.financials?.totalBalanceAmount || a.totalBalanceAmount || 0);
            const vb = Number(b.financials?.totalBalanceAmount || b.totalBalanceAmount || 0);
            return (va - vb) * order;
        }
        if (by === 'commissionPending') {
            const va = Number(a.commissionPending ?? Math.max(0, Number(a.financials?.totalCommission || a.totalCommissionAmount || 0) - Number(a.commissionReceived || 0)));
            const vb = Number(b.commissionPending ?? Math.max(0, Number(b.financials?.totalCommission || b.totalCommissionAmount || 0) - Number(b.commissionReceived || 0)));
            return (va - vb) * order;
        }
        if (by === 'agreementDate' || by === 'finalPaymentDate' || by === 'bookingDate') {
            const rawA = by === 'bookingDate' ? (a.dealDate || a.bookingDate || a.createdAt) : (a[by] || a.financials?.[by]);
            const rawB = by === 'bookingDate' ? (b.dealDate || b.bookingDate || b.createdAt) : (b[by] || b.financials?.[by]);
            const ta = rawA ? new Date(rawA).getTime() : (order === 1 ? Number.MAX_SAFE_INTEGER : 0);
            const tb = rawB ? new Date(rawB).getTime() : (order === 1 ? Number.MAX_SAFE_INTEGER : 0);
            return (ta - tb) * order;
        }
        return 0;
    });
};
