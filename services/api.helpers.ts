/**
 * Centralized API response normalizer.
 * 
 * The backend uses inconsistent response shapes:
 *   - { success, data: [] }         → activities, projects, system-settings
 *   - { success, records: [] }      → leads, contacts, deals, inventory
 *   - { success, data: {records} }  → some paginated endpoints
 *   - []                            → some older endpoints
 *
 * Always call extractList(res) to get an array, regardless of backend shape.
 */

/**
 * Extract an array of items from any backend response shape.
 */
export function extractList(res: any): any[] {
    if (!res) {
        console.log("[DEBUG] extractList: res is null or undefined");
        return [];
    }
    // Already an array
    if (Array.isArray(res)) return res;
    // { success, records: [] }
    if (res.records && Array.isArray(res.records)) return res.records;
    // { success, data: [] }
    if (res.data && Array.isArray(res.data)) return res.data;
    // { success, data: { records: [] } }
    if (res.data?.records && Array.isArray(res.data.records)) return res.data.records;
    // { success, matchingLeads: [] }
    if (res.matchingLeads && Array.isArray(res.matchingLeads)) return res.matchingLeads;
    // { success, matchingDeals: [] }
    if (res.matchingDeals && Array.isArray(res.matchingDeals)) return res.matchingDeals;
    // { success, data: { data: [] } }
    if (res.data?.data && Array.isArray(res.data.data)) return res.data.data;

    if (typeof res === 'string' && res.includes('<!DOCTYPE html>')) {
        console.warn("[DEBUG] extractList: Detected Localtunnel Bypass HTML. Rejecting response.");
        throw new Error("Tunnel bypass required - please refresh again");
    }
    
    console.log("[DEBUG] extractList: Could not find array in keys:", Object.keys(res || {}));
    return [];
}

/**
 * Extract total count from any backend response shape.
 */
export function extractTotal(res: any): number {
    if (!res) return 0;
    if (typeof res.totalCount === "number") return res.totalCount;
    if (typeof res.total === "number") return res.total;
    if (typeof res.data?.totalCount === "number") return res.data.totalCount;
    const list = extractList(res);
    return list.length;
}

/**
 * Simple retry wrapper for async functions.
 */
async function withRetry<T>(fn: () => Promise<T>, retries = 2, delay = 1000): Promise<T> {
    try {
        return await fn();
    } catch (err: any) {
        // Don't retry client errors, rate limits, inventory write locks, or committed partial responses
        const status = err?.response?.status;
        const backendErrorCode = err?.response?.data?.error || err?.response?.data?.code;
        if (status && [400, 401, 403, 404, 409, 422, 429].includes(status)) {
            throw err;
        }
        if (status === 503 && (backendErrorCode === 'INVENTORY_WRITE_LOCK_ACTIVE' || err?.response?.data?.activityCommitted === true)) {
            throw err;
        }

        const method = String(err?.config?.method || '').toUpperCase();
        if (method === 'POST' || method === 'PATCH') {
            const headers = err?.config?.headers;
            const idemKey =
                typeof headers?.get === 'function'
                    ? headers.get('X-Idempotency-Key') || headers.get('x-idempotency-key') || headers.get('idempotency-key')
                    : headers?.['X-Idempotency-Key'] || headers?.['x-idempotency-key'] || headers?.['idempotency-key'];
            if (!idemKey) {
                throw err;
            }
        }

        const effectiveDelay = process.env.NODE_ENV === "test" ? Math.min(delay, 10) : delay;
        if (retries <= 0) throw err;
        console.log(`[withRetry] Retrying... (${retries} left)`);
        await new Promise(resolve => setTimeout(resolve, effectiveDelay));
        return withRetry(fn, retries - 1, delay * 2);
    }
}

export interface SafeApiResponse<T> {
    data: T[];
    total: number;
    activeCount?: number;
    inactiveCount?: number;
    stats?: any;
    error: string | null;
    httpStatus?: number;
    backendCode?: string;
    backendError?: string;
    backendMessage?: string;
}

/**
 * Safe API call wrapper for list endpoints.
 */
export async function safeApiCall<T>(fn: () => Promise<any>): Promise<SafeApiResponse<T>> {
    try {
        const res = await fn();
        return {
            data: extractList(res),
            total: extractTotal(res),
            activeCount: res.activeCount ?? res.data?.activeCount,
            inactiveCount: res.inactiveCount ?? res.data?.inactiveCount,
            stats: res.stats || res.data?.stats,
            error: null
        };
    } catch (err: any) {
        const backendMessage = err?.response?.data?.message;
        const backendError = err?.response?.data?.error;
        const backendCode =
            err?.response?.data?.code ||
            (typeof backendError === "string" && /^[A-Z][A-Z0-9_]+$/.test(backendError)
                ? backendError
                : undefined);
        const httpStatus = err?.response?.status;
        const msg = backendMessage || backendError || err?.message || "Network error — check your connection";
        
        console.log("[safeApiCall] Network Alert:", msg, httpStatus);
        return { 
            data: [], 
            total: 0, 
            error: msg,
            httpStatus,
            backendCode,
            backendError,
            backendMessage
        };
    }
}

export interface SafeApiSingleResponse<T> {
    data: T | null;
    raw?: any;
    error: string | null;
    httpStatus?: number;
    backendCode?: string;
    backendError?: string;
    backendMessage?: string;
    activityCommitted?: boolean;
    partial?: boolean;
    idempotentReplay?: boolean;
    failedRetryEffects?: string[];
}

/**
 * Safe API call wrapper for single-resource endpoints.
 */
export async function safeApiCallSingle<T>(fn: () => Promise<any>): Promise<SafeApiSingleResponse<T>> {
    try {
        const res = await withRetry(fn);
        
        // Handle both raw Axios responses ({ status, data }) and unwrapped service payloads ({ success, data })
        const body =
            res && typeof res.success === 'boolean'
                ? res
                : res?.data !== undefined
                    ? res.data
                    : res;

        // If backend (or service reconciler) returns { success: true, data: { ... } }
        if (body && body.success === true && body.data && typeof body.data === 'object' && !Array.isArray(body.data)) {
            return {
                data: body.data,
                raw: body,
                error: null,
                ...(body.activityCommitted === true ? { activityCommitted: true } : {}),
                ...(body.partial === true ? { partial: true } : {}),
                ...(body.idempotentReplay === true ? { idempotentReplay: true } : {}),
                ...(Array.isArray(body.failedRetryEffects) ? { failedRetryEffects: body.failedRetryEffects } : {}),
            };
        }

        // Standard fallback (for [ ] or { ... } directly)
        const data = res && typeof res.success === 'boolean'
            ? (res.data && !Array.isArray(res.data) ? res.data : res)
            : (res?.data && !Array.isArray(res.data) ? res.data : res);
        return { data, raw: body, error: null };
    } catch (err: any) {
        const respData = err?.response?.data;
        const backendMessage = respData?.message;
        const backendError = respData?.error;
        const backendCode =
            respData?.code ||
            (typeof backendError === "string" && /^[A-Z][A-Z0-9_]+$/.test(backendError)
                ? backendError
                : undefined);
        const httpStatus = err?.response?.status;

        if (httpStatus === 503 && respData?.activityCommitted === true && respData?.data) {
            return {
                data: respData.data,
                error: null,
                httpStatus,
                backendCode,
                backendError,
                backendMessage,
                activityCommitted: true,
                partial: true,
                failedRetryEffects: Array.isArray(respData.failedRetryEffects) ? respData.failedRetryEffects : [],
            };
        }

        const msg = backendMessage || backendError || err?.message || "Network error";
        
        return { 
            data: null, 
            error: msg,
            httpStatus,
            backendCode,
            backendError,
            backendMessage
        };
    }
}

/**
 * Generic lookup value extractor.
 * Handles objects with lookup_value, name, or fullName keys, systems strings, and arrays.
 */
export function lookupVal(field: unknown): string {
    if (field === null || field === undefined || field === "" || field === "null" || field === "undefined") return "—";
    if (Array.isArray(field)) {
        return field.map(f => lookupVal(f)).filter(v => v && v !== "—").join(", ") || "—";
    }
    if (typeof field === "object" && field !== null) {
        const obj = field as any;
        const resolved = obj.lookup_value ?? obj.fullName ?? obj.name ?? obj.label ?? obj.value;
        if (resolved !== undefined && resolved !== null && typeof resolved !== "object") {
            const s = String(resolved).trim();
            return s && !/^[a-f0-9]{24}$/i.test(s) ? s : "—";
        }
        return "—";
    }
    const str = String(field).trim();
    if (!str || str === "[object Object]" || /^[a-f0-9]{24}$/i.test(str)) return "—";
    return str;
}
