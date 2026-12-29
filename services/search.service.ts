import api from "./api";

export type GlobalSearchEntityType =
    | "all"
    | "lead"
    | "contact"
    | "deal"
    | "inventory"
    | "project"
    | "company"
    | "tenancy"
    | "mandate";

export interface GlobalSearchResponse {
    success: boolean;
    contacts: any[];
    leads: any[];
    deals: any[];
    inventory: any[];
    projects: any[];
    companies: any[];
    tenancies?: any[];
    mandates?: any[];
    counts: Record<GlobalSearchEntityType, number>;
}

export const globalSearch = async (
    params: { q: string; limit?: number; type?: GlobalSearchEntityType },
    options?: { signal?: AbortSignal }
): Promise<GlobalSearchResponse> => {
    const type = params.type || "all";
    const includeRental = type === "all" || type === "tenancy" || type === "mandate";
    const coreType = type === "tenancy" || type === "mandate" ? "all" : type;

    const [coreRes, tenanciesRes, mandatesRes] = await Promise.all([
        type === "tenancy" || type === "mandate"
            ? Promise.resolve({
                  data: {
                      success: true,
                      contacts: [],
                      leads: [],
                      deals: [],
                      inventory: [],
                      projects: [],
                      companies: [],
                      counts: {},
                  },
              })
            : api.get("/search", {
                  params: { q: params.q, limit: params.limit, type: coreType },
                  signal: options?.signal,
              }),
        includeRental && (type === "all" || type === "tenancy")
            ? api
                  .get("/rental/tenancies", {
                      params: { search: params.q, limit: params.limit || 6 },
                      signal: options?.signal,
                  })
                  .catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
        includeRental && (type === "all" || type === "mandate")
            ? api
                  .get("/rental/mandates", {
                      params: { search: params.q, limit: params.limit || 6 },
                      signal: options?.signal,
                  })
                  .catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
    ]);

    const coreData = coreRes?.data || {};
    const tenancies = Array.isArray(tenanciesRes?.data?.data) ? tenanciesRes.data.data : [];
    const mandates = Array.isArray(mandatesRes?.data?.data) ? mandatesRes.data.data : [];

    return {
        ...coreData,
        tenancies,
        mandates,
        counts: {
            ...(coreData.counts || {}),
            tenancy: tenancies.length,
            mandate: mandates.length,
        },
    };
};
