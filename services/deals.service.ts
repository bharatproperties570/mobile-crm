import api from "./api";

export interface Deal {
    _id: string;
    dealId?: string; // SELL-345-2026
    name?: string;
    title?: string;
    projectName?: string;
    unitNo?: string;
    unitNumber?: string;
    subCategory?: string;
    price?: number;
    amount?: number; // fallback
    stage?: string;
    status?: string | { lookup_value: string };
    owner?: string | { name?: string; firstName?: string; lastName?: string; phone?: string; email?: string; mobile?: string };
    associatedContact?: string | { name?: string; firstName?: string; lastName?: string; phone?: string; email?: string; mobile?: string };
    contact?: any; // legacy fallback
    lead?: any;
    inventory?: any;
    projectId?: {
        _id: string;
        name?: string;
    } | string;
    inventoryId?: {
        _id: string;
        unitNumber?: string;
        unitNo?: string;
        subCategory?: string;
        unitType?: string;
        projectName?: string;
        block?: string;
        location?: string;
        size?: number | string;
        sizeUnit?: string;
    } | string;
    location?: string;
    closingDate?: string;
    date?: string;
    assignedTo?: string | { _id: string; name?: string; fullName?: string };
    createdAt?: string;
    tags?: string[];
    remarks?: string;
    block?: string;
    isPublished?: boolean;
    publishedAt?: string | null;
    websiteMetadata?: {
        shareUnitNumber?: boolean;
        shareLocation?: boolean;
    };
    unitType?: string;
    size?: string;
    sizeUnit?: string;
    sizeConfig?: any;
    sizeLabel?: string;
    floor?: number | string | null;
    floorKey?: string;
    rentalScope?: 'WHOLE_UNIT' | 'FLOOR_WISE';
    floorBuiltupSummary?: {
        floor?: string;
        totalArea?: number;
        areaUnit?: string;
        rowCount?: number;
        clusters?: string[];
        images?: string[];
        videos?: string[];
    } | null;
    builtupDetails?: any[];
    corner?: string;
    intent?: string | { lookup_value: string };
    quotePrice?: number;
    ratePrice?: number;
    pricingMode?: string;
    dealProbability?: number | string;
    pricingNature?: { negotiable?: boolean; fixed?: boolean };
    transactionType?: string | { lookup_value: string };
    dealType?: string | { lookup_value: string };
    commission?: {
        brokeragePercent?: number | string;
        expectedAmount?: number;
        actualAmount?: number;
        internalSplit?: { listingRM?: number; closingRM?: number };
        channelPartnerShare?: number;
    };
    partyStructure?: {
        buyer?: any;
        owner?: any;
        channelPartner?: any;
        internalRM?: any;
    };
    source?: string;
    category?: string;
    propertyType?: string;
    score?: number;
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

export const getDeals = async (params?: Record<string, any>, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/deals", { params, signal: options?.signal });
    return res.data;
};

export const getDealBlocks = async (projects: string[] | string): Promise<string[]> => {
    const list = Array.isArray(projects) ? projects : [projects];
    const clean = list.map((p) => String(p || "").trim()).filter(Boolean);
    if (clean.length === 0) return [];
    const res = await api.get("/deals/blocks", { params: { project: clean.join(",") } });
    const raw = res.data?.blocks || res.data?.data || [];
    if (!Array.isArray(raw)) return [];
    return raw.map((b: any) => String(typeof b === "object" ? b.name || b.lookup_value || b._id : b)).filter(Boolean);
};

export const getDealById = async (id: string) => {
    const res = await api.get(`/deals/${id}`);
    return res.data;
};

export const addDeal = async (data: Partial<Deal>) => {
    const res = await api.post("/deals", data);
    return res.data;
};

export const updateDeal = async (id: string, data: Partial<Deal>) => {
    const res = await api.put(`/deals/${id}`, data);
    return res.data;
};

export interface DealMatchTuneParams {
    budgetFlexibility?: number;
    sizeFlexibility?: number;
    showOtherCities?: boolean;
    weights?: Record<string, number>;
}

export const getMatchingDeals = async (leadId: string, tune?: DealMatchTuneParams) => {
    const params: Record<string, any> = { leadId };
    if (tune) {
        if (tune.budgetFlexibility !== undefined) params.budgetFlexibility = tune.budgetFlexibility;
        if (tune.sizeFlexibility !== undefined) params.sizeFlexibility = tune.sizeFlexibility;
        if (tune.showOtherCities !== undefined) params.showOtherCities = String(tune.showOtherCities);
        if (tune.weights) params.weights = JSON.stringify(tune.weights);
    }
    const res = await api.get("/deals/match", { params });
    return res.data;
};

export const deleteDeal = async (id: string) => {
    const res = await api.delete(`/deals/${id}`);
    return res.data;
};

export const sanitizeDeal = async (id: string) => {
    const res = await api.post(`/deals/${id}/sanitize`);
    return res.data;
};

export const getDealAnalytics = async (id: string) => {
    const res = await api.get(`/marketing/broadcast/analytics/${id}`);
    return res.data;
};

export const closeDeal = async (id: string, payload: {
    closingDate?: string;
    checklist?: {
        noc?: boolean;
        originalDocuments?: boolean;
        keysHandedOver?: boolean;
        finalPaymentReceived?: boolean;
    };
    remarks?: string;
    newOwnerId?: string;
}) => {
    const res = await api.post(`/deals/${encodeURIComponent(id)}/close`, payload);
    return res.data;
};

export const verifyDeal = async (id: string) => {
    const res = await api.post(`/deals/${encodeURIComponent(id)}/verify`);
    return res.data;
};

export const addDealOffer = async (id: string, payload: Record<string, any>) => {
    const res = await api.post(`/deals/${encodeURIComponent(id)}/offers`, payload);
    return res.data;
};

export const getPriceSuggestion = async (inventoryId: string) => {
    const res = await api.get("/pricing/suggest", { params: { inventoryId } });
    return res.data;
};

export const getCollectorRates = async (params: Record<string, any> = {}) => {
    const res = await api.get("/collector-rates", { params });
    return res.data;
};

export const getInventoryBuiltupFloors = async (inventoryId: string) => {
    const res = await api.get(`/inventory/${encodeURIComponent(inventoryId)}/builtup-floors`);
    return res.data;
};

export const syncDealRentalMandate = async (dealId: string, payload: Record<string, any> = {}) => {
    const res = await api.post(`/rental/deals/${encodeURIComponent(dealId)}/sync-mandate`, payload);
    return res.data;
};

export interface MarkDealLostPayload {
    lossReasons?: string[];
    lostReason?: string;
    competitorName?: string;
    lostPrice?: number;
    lostDate?: string;
    remarks?: string;
}

export const markDealAsLost = async (id: string, payload: MarkDealLostPayload) => {
    const res = await api.post(`/deals/${encodeURIComponent(id)}/mark-lost`, payload);
    return res.data;
};

export const reviveDeal = async (id: string, payload: { targetStage?: string; reason?: string } = {}) => {
    const res = await api.post(`/deals/${encodeURIComponent(id)}/revive`, payload);
    return res.data;
};

