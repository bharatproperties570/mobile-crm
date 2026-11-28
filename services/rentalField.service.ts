import api from "./api";
import {
    enqueueFieldAction,
    flushOutboxQueue,
    generateIdempotencyKey,
    type OfflineActionType,
} from "@/utils/offlineFieldQueue";

function isNetworkFailure(err: any): boolean {
    const status = err?.response?.status;
    const msg = String(err?.message || "").toLowerCase();
    return (
        !status ||
        status >= 500 ||
        msg.includes("network") ||
        msg.includes("timeout") ||
        msg.includes("unreachable")
    );
}

async function postWithOfflineQueue(
    type: OfflineActionType,
    title: string,
    method: "POST" | "PUT",
    endpoint: string,
    payload: Record<string, any>
): Promise<{ queued: boolean; idempotentReplay?: boolean; data?: any }> {
    const idempotencyKey = payload.idempotencyKey || generateIdempotencyKey(type);
    const body = {
        ...payload,
        idempotencyKey,
        capturedAt: payload.capturedAt || new Date().toISOString(),
    };
    try {
        const res = method === "PUT" ? await api.put(endpoint, body) : await api.post(endpoint, body);
        return {
            queued: false,
            idempotentReplay: Boolean(res.data?.idempotentReplay),
            data: res.data?.data ?? res.data,
        };
    } catch (err: any) {
        if (isNetworkFailure(err)) {
            await enqueueFieldAction({ type, title, method, endpoint, payload: body, idempotencyKey });
            return { queued: true };
        }
        throw err;
    }
}

export const getMobileFieldSummary = async () => {
    const res = await api.get("/rental/mobile/field-summary");
    return res.data?.data ?? res.data;
};

export const submitInspectionComplete = (
    inspectionId: string,
    title: string,
    payload: Record<string, any>
) =>
    postWithOfflineQueue(
        "COMPLETE_INSPECTION",
        title,
        "POST",
        `/rental/inspections/${inspectionId}/complete`,
        payload
    );

export const submitInspectionFail = (
    inspectionId: string,
    title: string,
    payload: Record<string, any>
) =>
    postWithOfflineQueue(
        "FAIL_INSPECTION",
        title,
        "POST",
        `/rental/inspections/${inspectionId}/fail`,
        payload
    );

export const submitOwnerMandateConsent = (
    mandateId: string,
    title: string,
    payload: Record<string, any>
) =>
    postWithOfflineQueue(
        "MANDATE_CONSENT",
        title,
        "POST",
        `/rental/mandates/${mandateId}/consent`,
        payload
    );

export const confirmDealHeartbeat = (dealId: string, title: string, remarks?: string) =>
    postWithOfflineQueue(
        "CONFIRM_HEARTBEAT",
        title,
        "POST",
        `/rental/heartbeat/${dealId}/confirm`,
        { confirmedByOwner: true, remarks: remarks || "Confirmed available from Field Mobile App" }
    );

export const updateVisitStopProgress = (
    batchId: string,
    visitId: string,
    title: string,
    payload: Record<string, any>
) =>
    postWithOfflineQueue(
        "VISIT_STOP_UPDATE",
        title,
        "PUT",
        `/rental/visit-batches/${batchId}/visits/${visitId}`,
        payload
    );

export const applyVisitSelection = async (batchId: string, payload: Record<string, any>) => {
    const res = await api.post(`/rental/visit-batches/${batchId}/select`, payload);
    return res.data?.data ?? res.data;
};

export const submitMoveInHandover = (tenancyTitle: string, payload: Record<string, any>) =>
    postWithOfflineQueue(
        "MOVE_IN_HANDOVER",
        tenancyTitle,
        "POST",
        "/rental/handovers/move-in",
        payload
    );

export const submitMoveOutHandover = (
    handoverId: string,
    tenancyTitle: string,
    payload: Record<string, any>
) =>
    postWithOfflineQueue(
        "MOVE_OUT_HANDOVER",
        tenancyTitle,
        "POST",
        `/rental/handovers/${handoverId}/move-out`,
        payload
    );

export const getMyRentalIncentives = async () => {
    const res = await api.get("/rental/incentives", { params: { employeeId: "me" } });
    return res.data;
};

export const revealRentalContact = async (contactId: string, purpose: string) => {
    const res = await api.post(`/rental/contacts/${contactId}/reveal-contact`, {
        entityType: "contact",
        entityId: contactId,
        purpose,
    });
    return res.data?.data ?? res.data;
};

export const dispatchPortalInvite = async (payload: {
    contactId: string;
    portalRole: "owner" | "tenant";
    actionType: string;
    dealId?: string;
    mandateId?: string;
    batchId?: string;
    tenancyId?: string;
}) => {
    const res = await api.post("/rental/portal-invites", payload);
    return res.data?.data ?? res.data;
};

export const flushPendingFieldActions = () =>
    flushOutboxQueue(async (method, endpoint, body) => {
        if (method === "PUT") return api.put(endpoint, body);
        return api.post(endpoint, body);
    });
