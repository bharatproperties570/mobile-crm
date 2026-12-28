import api from "./api";
import { lookupVal } from "./api.helpers";

export interface Lead {
    _id: string;
    firstName?: string;
    lastName?: string;
    mobile?: string;
    email?: string;
    status?: { _id: string; lookup_value: string } | string;
    stage?: { _id: string; lookup_value: string } | string;
    source?: { _id: string; lookup_value: string } | string;
    requirement?: { _id: string; lookup_value: string } | string;
    budget?: { _id: string; lookup_value: string } | string;
    location?: { _id: string; lookup_value: string } | string;
    owner?: { _id: string; name?: string; fullName?: string } | string;
    assignment?: {
        assignedTo?: { _id: string; name?: string; fullName?: string } | string;
        team?: string[];
        visibleTo?: string;
    };
    createdAt?: string;
    description?: string;
    salutation?: string;
    // Extended fields
    locCity?: string;
    locArea?: string;
    budgetMin?: number;
    budgetMax?: number;
    projectName?: string[];
    subRequirement?: { _id: string; lookup_value: string } | string;
    subType?: ({ _id: string; lookup_value: string } | string)[];
    unitType?: ({ _id: string; lookup_value: string } | string)[];
    propertyType?: ({ _id: string; lookup_value: string } | string)[];
    tags?: string[];
    locRange?: number;
    projectTowers?: string[];
    propertyNo?: string;
    propertyNoEnd?: string;
    unitSelectionMode?: string;
    // Enrichment fields
    intent_index?: number;
    lead_classification?: string;
    intent_tags?: string[];
    documents?: any[];
    vault?: any[];
    notes?: any[];
    closingDetails?: {
        isClosed?: boolean;
        closingDate?: string;
        lostAt?: string;
        lostDate?: string;
        lossReasons?: string[];
        lostReason?: string;
        competitorName?: string;
        lostPrice?: number;
        remarks?: string;
        revivedAt?: string;
        revivalCount?: number;
        revivalReason?: string;
    };
}

export function leadName(lead: Lead | null | undefined): string {
    if (!lead) return "Unknown";
    const resolve = (val: any) => {
        if (!val) return "";
        if (typeof val === 'object') return val.lookup_value || val.fullName || val.name || "";
        if (typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val)) return ""; // Filter out raw IDs
        return String(val);
    };
    
    const salutation = resolve(lead.salutation).trim();
    const first = resolve(lead.firstName).trim();
    const last = resolve(lead.lastName).trim();

    const firstHasTitle = /^(mr|mrs|ms|miss|dr|prof|er|adv|shri|sri|smt)\.?\s+/i.test(first);
    const effectiveSalutation = salutation && !firstHasTitle && !first.toLowerCase().startsWith(salutation.toLowerCase())
        ? salutation
        : "";

    return [effectiveSalutation, first, last].filter(Boolean).join(" ") || "Unknown";
}


export const getLeads = async (params?: Record<string, any>, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/leads", { params: { limit: "200", ...params }, signal: options?.signal });
    return res.data;
};

export const getLeadById = async (id: string) => {
    const res = await api.get(`/leads/${id}`);
    return res.data;
};

export const getActivities = async (leadId: string) => {
    const res = await api.get(`/activities?lead=${leadId}`);
    return res.data;
};

export const getMatchingInventory = async (leadId: string) => {
    const res = await api.get(`/inventory/match?leadId=${leadId}`);
    return res.data;
};

export const addLead = async (data: Partial<Lead>) => {
    // Sanitize data: convert empty strings to undefined or null for ObjectId/Reference fields
    const sanitizedData = { ...data };
    Object.keys(sanitizedData).forEach(key => {
        if ((sanitizedData as any)[key] === "") {
            (sanitizedData as any)[key] = undefined;
        }
    });

    const res = await api.post("/leads", sanitizedData);
    return res.data;
};

export const checkDuplicates = async (data: any) => {
    const res = await api.post("/duplication-rules/check", {
        entityType: "Lead",
        data: {
            ...data,
            firstName: data.firstName || data.name || "",
            mobile: data.mobile || (data.phones?.[0]?.number) || "",
            email: data.email || (data.emails?.[0]?.address) || ""
        }
    });
    return res.data;
};

export const deleteLead = async (id: string) => {
    const res = await api.delete(`/leads/${id}`);
    return res.data;
};

export const updateLead = async (id: string, data: Partial<Lead>) => {
    const res = await api.put(`/leads/${id}`, data);
    return res.data;
};

export interface MatchTuneParams {
    budgetFlexibility?: number;
    sizeFlexibility?: number;
    showOtherCities?: boolean;
    weights?: Record<string, number>;
}

export const getMatchingLeads = async (dealId: string, tune?: MatchTuneParams) => {
    const params: Record<string, any> = { dealId };
    if (tune) {
        if (tune.budgetFlexibility !== undefined) params.budgetFlexibility = tune.budgetFlexibility;
        if (tune.sizeFlexibility !== undefined) params.sizeFlexibility = tune.sizeFlexibility;
        if (tune.showOtherCities !== undefined) params.showOtherCities = String(tune.showOtherCities);
    }
    const res = await api.get("/leads/match", { params });
    return res.data;
};

export const convertLeadToContact = async (id: string, payload: Record<string, any> = {}) => {
    const res = await api.post(`/leads/${encodeURIComponent(id)}/convert`, payload);
    return res.data;
};

export const pinLeadMatch = async (leadId: string, inventoryId: string) => {
    const res = await api.put(`/leads/${encodeURIComponent(leadId)}/pin-match/${encodeURIComponent(inventoryId)}`);
    return res.data;
};

export const snoozeLeadMatch = async (
    inventoryId: string,
    daysOrOptions: number | { leadId?: string; days?: number } = 7,
    leadIdArg?: string
) => {
    const payload =
        typeof daysOrOptions === "object" && daysOrOptions !== null
            ? { days: daysOrOptions.days ?? 7, ...(daysOrOptions.leadId ? { leadId: daysOrOptions.leadId } : {}) }
            : { days: daysOrOptions, ...(leadIdArg ? { leadId: leadIdArg } : {}) };
    const res = await api.put(`/leads/match/snooze/${encodeURIComponent(inventoryId)}`, payload);
    return res.data;
};

export const createCuratedPortfolio = async (payload: {
    leadId: string;
    dealIds?: string[];
    inventoryIds?: string[];
    itemIds?: string[];
    title?: string;
}) => {
    const resolvedItemIds =
        Array.isArray(payload.itemIds) && payload.itemIds.length > 0
            ? payload.itemIds
            : Array.isArray(payload.inventoryIds) && payload.inventoryIds.length > 0
              ? payload.inventoryIds
              : Array.isArray(payload.dealIds)
                ? payload.dealIds
                : [];
    const res = await api.post("/portfolios", {
        ...payload,
        itemIds: resolvedItemIds,
    });
    return res.data;
};

export const recalculateLeadScore = async (leadId: string) => {
    const res = await api.post(`/activities/completion/leads/${encodeURIComponent(leadId)}/recalculate-score`);
    return res.data;
};

export interface MarkLostPayload {
    lossReasons?: string[];
    lostReason?: string;
    competitorName?: string;
    lostPrice?: number;
    lostDate?: string;
    remarks?: string;
    cascadeDeals?: boolean;
}

export const markLeadAsLost = async (id: string, payload: MarkLostPayload) => {
    const res = await api.post(`/leads/${encodeURIComponent(id)}/mark-lost`, payload);
    return res.data;
};

export const reviveLead = async (id: string, payload: { targetStage?: string; reason?: string } = {}) => {
    const res = await api.post(`/leads/${encodeURIComponent(id)}/revive`, payload);
    return res.data;
};
