import api from "./api";

export const getEmails = async (params: any = {}, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/email/inbox", { params, signal: options?.signal });
    return res.data;
};

export const getAiConversations = async (params: any = {}, options?: { signal?: AbortSignal }) => {
    const res = await api.get("/conversations/active", { params, signal: options?.signal });
    return res.data;
};

export const updateAiConversationStatus = async (id: string, status: string) => {
    const res = await api.patch(`/conversations/${id}/status`, { status });
    return res.data;
};

export const markAiConversationRead = async (id: string) => {
    const res = await api.patch(`/conversations/${id}/read`);
    return res.data;
};

export const getConversationMessages = async (id: string) => {
    const res = await api.get(`/conversations/${id}/messages`);
    return res.data;
};

export const convertEmailToLead = async (uid: string) => {
    const res = await api.post(`/email/convert-to-lead/${encodeURIComponent(uid)}`);
    return res.data;
};

export const getOAuthUrl = async () => {
    const res = await api.get("/email/oauth/url");
    return res.data;
};

export const getUnreadConversations = async () => {
    const res = await api.get("/conversations/unread");
    return res.data;
};

export const getEmailContent = async (uid: string) => {
    const res = await api.get(`/email/content/${encodeURIComponent(uid)}`);
    return res.data;
};

export const sendEmail = async (payload: {
    to: string | string[];
    subject: string;
    body?: string;
    html?: string;
    entityId?: string;
    entityType?: string;
}) => {
    const res = await api.post("/email/send", payload);
    return res.data;
};

export const getWhatsAppAccounts = async () => {
    const res = await api.get("/whatsapp-actions/accounts");
    return res.data;
};

export const getWhatsAppTemplates = async () => {
    const res = await api.get("/whatsapp-actions/templates");
    return res.data;
};

export const previewWhatsAppTemplate = async (payload: any) => {
    const res = await api.post("/whatsapp-actions/preview", payload);
    return res.data;
};

export const sendWhatsAppTemplateMessage = async (payload: any) => {
    const res = await api.post("/whatsapp-actions/send", payload);
    return res.data;
};

export const getSmsTemplates = async () => {
    const res = await api.get("/sms-gateway/templates");
    return res.data;
};

export const sendSmsMessage = async (payload: {
    to: string;
    message: string;
    templateId?: string;
    entityId?: string;
    entityType?: string;
}) => {
    const res = await api.post("/sms-gateway/send", payload);
    return res.data;
};

export const getBaileysGroups = async (accountId: string) => {
    const res = await api.get(`/social/whatsapp/baileys/groups/${encodeURIComponent(accountId)}`);
    return res.data;
};

export const getThreadHistory = async (
    identifier: string,
    params?: { via?: string; businessPhoneNumberId?: string; integrationId?: string }
) => {
    const res = await api.get(`/activities/messaging/thread/${encodeURIComponent(identifier)}`, { params });
    return res.data;
};

export const requestActivityStreamTicket = async () => {
    const res = await api.post("/activities/stream/ticket");
    return res.data;
};

export const getPendingCoexistenceSession = async () => {
    const res = await api.get("/whatsapp-onboarding/pending");
    return res.data;
};

export const cancelPendingCoexistenceSession = async (sessionId?: string) => {
    const res = await api.post("/whatsapp-onboarding/cancel", { ...(sessionId ? { sessionId } : {}) });
    return res.data;
};

export const getCoexistenceStatus = async (sessionId: string) => {
    const res = await api.get(`/whatsapp-onboarding/status/${encodeURIComponent(sessionId)}`);
    return res.data;
};

export const getWhatsAppAccountHealth = async (accountId: string) => {
    const res = await api.get(`/whatsapp-actions/accounts/${encodeURIComponent(accountId)}/health`);
    return res.data;
};

export const disconnectWhatsAppAccount = async (accountId: string, reason = "User requested disconnect") => {
    const res = await api.post(`/whatsapp-actions/accounts/${encodeURIComponent(accountId)}/disconnect`, { reason });
    return res.data;
};

export const syncCoexistenceWebhooks = async () => {
    const res = await api.post("/whatsapp-actions/coexistence/sync-app-webhooks");
    return res.data;
};
