import { BuiltinPreset } from '@/components/filter/EnterpriseFilterPrimitives';

export interface ProjectFilters {
    status: string[];
    hasBlocks: string;
    reraStatus: string;
    isPublished: string;
    inventoryHealth: string;
    dealActivity: string;
    category: string[];
    subCategory: string[];
    developer: string[];
    city: string[];
    locality: string[];
    location: string;
    readiness: string[];
    teams: string[];
    assignedTo: string[];
}

export const EMPTY_PROJECT_FILTERS: ProjectFilters = {
    status: [],
    hasBlocks: '',
    reraStatus: '',
    isPublished: '',
    inventoryHealth: '',
    dealActivity: '',
    category: [],
    subCategory: [],
    developer: [],
    city: [],
    locality: [],
    location: '',
    readiness: [],
    teams: [],
    assignedTo: [],
};

export const BUILT_IN_PROJECT_PRESETS: BuiltinPreset<ProjectFilters>[] = [
    { id: 'all', label: 'All Projects', filters: {} },
    { id: 'live', label: 'Live on Site', filters: { isPublished: 'true' } },
    { id: 'ready', label: 'Ready to Move', filters: { status: ['Ready to Move'] } },
    { id: 'under_const', label: 'Under Construction', filters: { status: ['Under Construction'] } },
    { id: 'rera', label: 'RERA Registered', filters: { reraStatus: 'registered' } },
    { id: 'available_inv', label: 'Available Units', filters: { inventoryHealth: 'has_available' } },
    { id: 'open_deals', label: 'Active Deals', filters: { dealActivity: 'has_open_deals' } },
];

export const PROJECT_STATUS_OPTIONS = [
    { value: 'Ready to Move', label: 'Ready to Move' },
    { value: 'Under Construction', label: 'Under Construction' },
    { value: 'New Launch', label: 'New Launch' },
    { value: 'Pre-Launch', label: 'Pre-Launch' },
    { value: 'Upcoming', label: 'Upcoming' },
];

export const PROJECT_INVENTORY_HEALTH_OPTIONS = [
    { value: 'has_inventory', label: 'Has Inventory' },
    { value: 'has_active', label: 'Has Active Units' },
    { value: 'has_available', label: 'Available Units' },
    { value: 'has_sold_booked', label: 'Sold / Booked Units' },
    { value: 'no_inventory', label: 'No Inventory' },
];

export const PROJECT_DEAL_ACTIVITY_OPTIONS = [
    { value: 'has_open_deals', label: 'Open Deals' },
    { value: 'has_negotiation', label: 'Negotiation' },
    { value: 'has_booked', label: 'Booked Deals' },
    { value: 'has_won', label: 'Closed Won' },
    { value: 'has_lost', label: 'Closed Lost' },
    { value: 'has_bookings', label: 'Has Bookings' },
    { value: 'has_deals', label: 'Has Any Deals' },
    { value: 'no_deals', label: 'No Deals' },
];

export const PROJECT_READINESS_OPTIONS = [
    { value: 'has_master_plan', label: 'Master Plan' },
    { value: 'has_pricing', label: 'Pricing Sheet' },
    { value: 'has_docs', label: 'Documents' },
    { value: 'has_photos', label: 'Photos' },
    { value: 'has_coords', label: 'GPS Coordinates' },
];

const toStrArr = (v: any): string[] =>
    Array.isArray(v)
        ? v.map((x) => String(x || '').trim()).filter(Boolean)
        : typeof v === 'string' && v.trim()
        ? v.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

export function sanitizeProjectFilters(raw: Partial<ProjectFilters> = {}): ProjectFilters {
    const s = raw || {};
    return {
        status: toStrArr(s.status),
        hasBlocks: String(s.hasBlocks || '').trim(),
        reraStatus: String(s.reraStatus || '').trim(),
        isPublished: String(s.isPublished || '').trim(),
        inventoryHealth: String(s.inventoryHealth || '').trim(),
        dealActivity: String(s.dealActivity || '').trim(),
        category: toStrArr(s.category),
        subCategory: toStrArr(s.subCategory),
        developer: toStrArr(s.developer),
        city: toStrArr(s.city),
        locality: toStrArr(s.locality),
        location: String(s.location || '').trim(),
        readiness: toStrArr(s.readiness),
        teams: toStrArr(s.teams),
        assignedTo: toStrArr(s.assignedTo),
    };
}

export function countActiveProjectFilters(raw: Partial<ProjectFilters> = {}): number {
    const f = sanitizeProjectFilters(raw);
    let c = 0;
    if (f.status.length) c++;
    if (f.hasBlocks) c++;
    if (f.reraStatus) c++;
    if (f.isPublished) c++;
    if (f.inventoryHealth) c++;
    if (f.dealActivity) c++;
    if (f.category.length) c++;
    if (f.subCategory.length) c++;
    if (f.developer.length) c++;
    if (f.city.length) c++;
    if (f.locality.length) c++;
    if (f.location) c++;
    if (f.readiness.length) c++;
    if (f.teams.length) c++;
    if (f.assignedTo.length) c++;
    return c;
}

export function buildProjectApiParams(raw: Partial<ProjectFilters>): Record<string, string> {
    const f = sanitizeProjectFilters(raw);
    const params: Record<string, string> = {};
    if (f.status.length) params.status = f.status.join(',');
    if (f.hasBlocks) params.hasBlocks = f.hasBlocks;
    if (f.reraStatus) params.reraStatus = f.reraStatus;
    if (f.isPublished) params.isPublished = f.isPublished;
    if (f.inventoryHealth) params.inventoryHealth = f.inventoryHealth;
    if (f.dealActivity) params.dealActivity = f.dealActivity;
    if (f.category.length) params.category = f.category.join(',');
    if (f.subCategory.length) params.subCategory = f.subCategory.join(',');
    if (f.developer.length) params.developer = f.developer.join(',');
    if (f.city.length) params.city = f.city.join(',');
    if (f.locality.length) params.locality = f.locality.join(',');
    if (f.location) params.location = f.location;
    if (f.readiness.length) params.readiness = f.readiness.join(',');
    if (f.teams.length) params.teams = f.teams.join(',');
    if (f.assignedTo.length) params.assignedTo = f.assignedTo.join(',');
    return params;
}
