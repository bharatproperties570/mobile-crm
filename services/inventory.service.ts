import api from "./api";

export interface Inventory {
    _id: string;
    category?: any;
    subCategory?: any;
    unitType?: any;
    projectName?: string;
    block?: string;
    location?: string;
    unitNumber?: string;
    unitNo?: string;
    intent?: any;
    status?: any;
    price?: any;
    score?: number;
    owners?: any[]; // For compatibility with inventory data actions
    size?: any;
    sizeUnit?: string;
    sizeConfig?: any;
    sizeLabel?: string;
    city?: string;
    sector?: string;
    associates?: any[];
    ownerName?: string;
    ownerPhone?: string;
    inventoryDocuments?: any[];
    tags?: string[];
    media?: any[];
    assignedTo?: any;
    createdAt?: string;
    associatedContact?: string;
    associatedPhone?: string;
    hasDeal?: boolean;
    dealIntents?: string[];
    primaryDealIntent?: string | null;
}

export const getInventory = async (params?: Record<string, any>, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/inventory", { params: { limit: "200", ...params }, signal: options?.signal });
    return res.data;
};

export const getInventoryById = async (id: string) => {
    const res = await api.get(`/inventory/${id}`);
    return res.data;
};

export const updateInventory = async (id: string, data: any) => {
    const res = await api.put(`/inventory/${id}`, data);
    return res.data;
};

export const getInventoryByContact = async (contactId: string) => {
    const res = await api.get("/inventory", { params: { contactId, limit: "100" } });
    return res.data;
};

export const getInventoryHistoryByContact = async (contactId: string) => {
    const res = await api.get("/inventory", { params: { contactId, history: "true", limit: "100" } });
    return res.data;
};

export const deleteInventory = async (id: string) => {
    const res = await api.delete(`/inventory/${id}`);
    return res.data;
};

export const getSuggestedOwners = async (id: string) => {
    const res = await api.get(`/inventory/${encodeURIComponent(id)}/suggested-owners`);
    return res.data;
};

export const getAuthorityVerificationLinks = async (inventoryId: string) => {
    const res = await api.get(`/authority-verification/links/${encodeURIComponent(inventoryId)}`);
    return res.data;
};

export const getAuthorityVerificationHistory = async (inventoryId: string) => {
    const res = await api.get(`/authority-verification/history/${encodeURIComponent(inventoryId)}`);
    return res.data;
};

export const getInventoryMatchingLeads = async (inventoryId: string) => {
    const res = await api.get("/inventory/match", { params: { inventoryId } });
    return res.data;
};

