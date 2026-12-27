import api from "./api";
import { createIdempotencyKey } from "./offlineQueue.service";

export interface Activity {
    _id?: string;
    type: "Call" | "Meeting" | "Site Visit" | "Task" | "Email";
    subject: string;
    entityType: string;
    entityId: string;
    relatedTo?: Array<{
        id: string;
        name: string;
        model: string;
        mobile?: string;
    }>;
    dueDate: string;
    dueTime?: string;
    priority: "Low" | "Normal" | "High";
    status: "Pending" | "Scheduled" | "In Progress" | "Completed" | "Deferred" | "Overdue" | "Cancelled" | string;
    description?: string;
    details?: any;
    assignedTo?: any;
    performedBy?: string;
    createdAt?: string;
}

export const getActivities = async (params: any = {}, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/activities", { params: { limit: "200", ...params }, signal: options?.signal });
    return res.data;
};

export const getActivityById = async (id: string) => {
    const res = await api.get(`/activities/${id}`);
    return res.data;
};

export function isActivityCommittedPartialResponse(status?: number, data?: any): boolean {
    return Boolean(
        status === 503 &&
        data?.activityCommitted === true &&
        (data?.code === 'SIDE_EFFECT_RETRY_ENQUEUE_FAILED' || data?.partial === true) &&
        (data?.data?._id || data?.data?.id)
    );
}

export function isActivityCommittedPartialError(error: any): boolean {
    return isActivityCommittedPartialResponse(error?.response?.status, error?.response?.data);
}

export function extractCommittedActivity(responseOrError: any): any | null {
    if (!responseOrError) return null;
    if (isActivityCommittedPartialError(responseOrError)) {
        return responseOrError.response.data.data || null;
    }
    if (isActivityCommittedPartialResponse(responseOrError?.status, responseOrError?.data)) {
        return responseOrError.data.data || null;
    }
    if (responseOrError?.activityCommitted === true && (responseOrError?.data?._id || responseOrError?.data?.id)) {
        return responseOrError.data;
    }
    return responseOrError?.data?.data || responseOrError?.data || null;
}

export function buildPartialCommitResponse(rawData: any) {
    return {
        success: true,
        partial: true,
        activityCommitted: true,
        code: rawData?.code || 'SIDE_EFFECT_RETRY_ENQUEUE_FAILED',
        data: rawData?.data,
        transition: rawData?.transition ?? null,
        failedRetryEffects: Array.isArray(rawData?.failedRetryEffects) ? rawData.failedRetryEffects : [],
        message: rawData?.error || 'Activity was saved, but background notifications were deferred.',
    };
}

export interface AddActivityOptions {
    idempotencyKey?: string;
    headers?: Record<string, string>;
}

export const addActivity = async (data: any, options?: AddActivityOptions) => {
    const explicitKey =
        (typeof options?.idempotencyKey === 'string' && options.idempotencyKey.trim()) ||
        (typeof options?.headers?.['X-Idempotency-Key'] === 'string' && options.headers['X-Idempotency-Key'].trim()) ||
        (typeof options?.headers?.['x-idempotency-key'] === 'string' && options.headers['x-idempotency-key'].trim()) ||
        '';

    const requestConfig =
        explicitKey || options?.headers
            ? {
                headers: {
                    ...(options?.headers || {}),
                    ...(explicitKey ? { 'X-Idempotency-Key': explicitKey } : {}),
                },
            }
            : undefined;

    try {
        const res = requestConfig
            ? await api.post("/activities", data, requestConfig)
            : await api.post("/activities", data);
        return res.data;
    } catch (err: any) {
        if (isActivityCommittedPartialError(err)) {
            if (explicitKey) {
                try {
                    const verifyRes = await api.post("/activities", data, requestConfig);
                    if (verifyRes?.data) {
                        return verifyRes.data;
                    }
                } catch {
                    // Server already confirmed activityCommitted: true with data._id in the 503 payload
                }
            }
            return buildPartialCommitResponse(err.response.data);
        }
        throw err;
    }
};

export const updateActivity = async (id: string, data: any) => {
    const res = await api.put(`/activities/${id}`, data);
    return res.data;
};

export const completeActivity = async (id: string, data: {
    outcome: string,
    outcomeReason?: string,
    completionNotes?: string,
    stageFormData?: any
}) => {
    const res = await api.post(`/activities/${id}/complete`, data);
    return res.data;
};

export const deleteActivity = async (id: string) => {
    const res = await api.delete(`/activities/${id}`);
    return res.data;
};

export const getOrCreateCallActivity = async (
    entityId: string,
    entityType: string,
    subject: string,
    mobile?: string,
    idempotencyKey?: string
) => {
    try {
        // 1. Search for existing pending call activities
        const actRes = await getActivities({
            entityId,
            entityType,
            type: "Call",
            status: "Pending",
            limit: "1"
        });

        const activities = actRes?.data ?? actRes;
        if (Array.isArray(activities) && activities.length > 0) {
            return activities[0];
        }

        // 2. If no pending call activity, create one for 'Now' with a single stable key
        const now = new Date();
        const resolvedKey = idempotencyKey || createIdempotencyKey('call_act');
        const newActivity = {
            type: "Call",
            subject: `Call: ${subject}`,
            entityType,
            entityId,
            relatedTo: [{
                id: entityId,
                name: subject,
                model: entityType,
                mobile: mobile
            }],
            dueDate: now.toISOString().split('T')[0],
            dueTime: now.toTimeString().slice(0, 5),
            priority: "Normal",
            status: "Pending",
            description: "Automatically created for call outcome tracking."
        };

        const createRes = await addActivity(newActivity, { idempotencyKey: resolvedKey });
        return createRes?.data ?? createRes;
    } catch (e) {
        console.error("Error in getOrCreateCallActivity:", e);
        throw e;
    }
};
export const getUnifiedTimeline = async (entityType: string, entityId: string) => {
    const res = await api.get(`/activities/unified/${entityType}/${entityId}`);
    return res.data;
};

export const getMessagingStream = async (params: any = {}, options?: { signal?: AbortSignal }) => {
    // Correcting mismatch: Backend uses /messaging for the unified stream
    const res = await api.get("/activities/messaging", { params, signal: options?.signal });
    return res.data;
};

export const sendReply = async (data: {
    phoneNumber: string,
    message?: string,
    channel: string,
    entityId?: string,
    entityType?: string,
    integrationId?: string,
    fromPhoneNumberId?: string,
    idempotencyKey?: string,
    attachment?: {
        type: 'image' | 'video' | 'audio' | 'document' | 'location',
        documentId?: string,
        url?: string,
        filename?: string,
        caption?: string
    }
}) => {
    const { idempotencyKey, ...payload } = data;
    const config = idempotencyKey ? { headers: { 'X-Idempotency-Key': idempotencyKey } } : undefined;
    const res = config
        ? await api.post("/activities/messaging/reply", payload, config)
        : await api.post("/activities/messaging/reply", payload);
    return res.data;
};

export const completeActivityWithForm = async (id: string, data: {
    outcome: string;
    outcomeReason?: string;
    completionNotes?: string;
    stageFormData?: Record<string, any>;
}) => {
    const res = await api.post(`/activities/${id}/complete-with-form`, data);
    return res.data;
};

export const scheduleSiteVisit = async (data: {
    leadId: string;
    date: string;
    time: string;
    properties?: Array<{
        order?: number;
        project?: string;
        block?: string;
        property?: string;
        unitNo?: string;
        inventoryId?: string | null;
        notes?: string;
        result?: string;
    }>;
    assignedTo?: string;
    pickupRequired?: boolean;
    pickupAddress?: string;
    remarks?: string;
    source?: string;
    priority?: string;
}) => {
    const res = await api.post('/site-visits', data);
    return res.data;
};

export const getSiteVisitJourneyLink = async (id: string, rotate = false) => {
    const endpoint = rotate ? `/site-visits/${id}/journey-link/rotate` : `/site-visits/${id}/journey-link`;
    const res = await api.post(endpoint, rotate ? { reason: "Rotated from Mobile CRM" } : {});
    return res.data;
};

export const revokeSiteVisitJourneyLink = async (id: string, reason = "Revoked from Mobile CRM") => {
    const res = await api.post(`/site-visits/${id}/journey-link/revoke`, { reason });
    return res.data;
};

export const resendSiteVisitJourney = async (id: string) => {
    const res = await api.post(`/site-visits/${id}/resend-journey`);
    return res.data;
};

export const rescheduleSiteVisit = async (id: string, data: { newDate?: string; newTime?: string; dueDate?: string; dueTime?: string; reason: string }) => {
    const payload = {
        newDate: data.newDate || data.dueDate,
        newTime: data.newTime || data.dueTime,
        reason: data.reason,
    };
    const res = await api.post(`/site-visits/${id}/reschedule`, payload);
    return res.data;
};

export const cancelSiteVisit = async (id: string, data: { reason: string }) => {
    const res = await api.post(`/site-visits/${id}/cancel`, data);
    return res.data;
};

export const completeSiteVisit = async (id: string, data: {
    outcome: string;
    visitedProperties?: any[];
    dealId?: string;
    completionNotes?: string;
    clientRating?: number;
}) => {
    const res = await api.post(`/site-visits/${id}/complete`, data);
    return res.data;
};

export const optimizeSiteVisitRoute = async (visitedProperties: any[]) => {
    const propIds = (visitedProperties || [])
        .map((p) => String(p?.inventoryId || p?._id || ''))
        .filter((id) => id.length >= 12);
    if (propIds.length < 2) {
        return { ordered: visitedProperties, optimized: false, reason: 'Select at least 2 inventory units to optimize route order.' };
    }
    const res = await api.post('/rental/visits/optimize-route', { propertyIds: propIds });
    const data = res.data?.data || res.data || {};
    const orderedIds: string[] = Array.isArray(data.orderedIds) ? data.orderedIds.map(String) : [];
    if (orderedIds.length < 2) {
        return { ordered: visitedProperties, optimized: false, reason: data.reason || 'Using current stop sequence.' };
    }
    const map = new Map(visitedProperties.map((p) => [String(p?.inventoryId || p?._id || ''), p]));
    const reordered = orderedIds.map((id) => map.get(id)).filter(Boolean);
    const extras = visitedProperties.filter((p) => !orderedIds.includes(String(p?.inventoryId || p?._id || '')));
    return {
        ordered: [...reordered, ...extras],
        optimized: Boolean(data.optimized),
        optimizationSource: data.optimizationSource || 'GOOGLE_ROUTES_API',
        reason: data.reason,
    };
};

export const getSiteVisitSchedulers = async () => {
    const res = await api.get('/dynamic-forms', { params: { category: 'site_visit' } });
    return res.data?.data || res.data || [];
};
