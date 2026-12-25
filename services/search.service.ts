import api from "./api";

export type GlobalSearchEntityType =
    | "all"
    | "lead"
    | "contact"
    | "deal"
    | "inventory"
    | "project"
    | "company";

export interface GlobalSearchResponse {
    success: boolean;
    contacts: any[];
    leads: any[];
    deals: any[];
    inventory: any[];
    projects: any[];
    companies: any[];
    counts: Record<GlobalSearchEntityType, number>;
}

export const globalSearch = async (
    params: { q: string; limit?: number; type?: GlobalSearchEntityType },
    options?: { signal?: AbortSignal }
): Promise<GlobalSearchResponse> => {
    const res = await api.get("/search", {
        params,
        signal: options?.signal,
    });
    return res.data;
};
