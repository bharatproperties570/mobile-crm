import api from "./api";

/**
 * MarketingService.ts (Mobile)
 * API client for the senior professional Marketing OS v3.0 features.
 */
export const marketingService = {
  /**
   * Fetch Real-time Dashboard Stats (Common to Web & Mobile)
   */
  getStats: async () => {
    try {
      const { data } = await api.get("/marketing/stats");
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to fetch stats", error?.message || error);
      return { success: false, totalCaptured: 0, hotLeads: 0, totalPipelineValue: "₹0" };
    }
  },

  /**
   * Fetch Real-time SMS Gateway Status & Balance
   */
  getSmsStatus: async () => {
    try {
      const { data } = await api.get("/sms-gateway/status");
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: SMS status unavailable, using fallback", error?.message || error);
      return { success: false, status: "DISCONNECTED", balance: "0" };
    }
  },

  /**
   * Fetch Omnichannel Campaign Reports (Professional feature)
   */
  getCampaignReports: async (params: Record<string, any> = {}, options?: { signal?: AbortSignal }) => {
    try {
      const { data } = await api.get("/marketing/campaign-runs", { params, signal: options?.signal });
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to fetch campaign reports", error?.message || error);
      return { success: false, data: [] };
    }
  },

  /**
   * Fetch Campaigns Registry (with server search & pagination)
   */
  getCampaigns: async (params: Record<string, any> = {}, options?: { signal?: AbortSignal }) => {
    const { data } = await api.get("/marketing/campaigns", { params, signal: options?.signal });
    return data;
  },

  /**
   * Fetch Automated Marketing Engine Configuration / Autopilot Status
   */
  getAutoPilotStatus: async () => {
    try {
      const { data } = await api.get("/marketing/autopilot-config");
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to fetch autopilot config", error?.message || error);
      return { success: false, isActive: false, error: error?.response?.data?.error || error?.message || "Failed to fetch autopilot status" };
    }
  },

  /**
   * Trigger AI Visual Generation (Designer Studio)
   */
  generateDesignerMedia: async (params: {
    dealId?: string;
    format?: string;
    location?: string;
    type?: "image" | "video";
    entityType?: "Deal" | "Project" | "Inventory";
    customPrompt?: string;
  }) => {
    try {
      const { data } = await api.post("/marketing/generate-visual", params);
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to generate visual media", error?.message || error);
      return {
        success: false,
        error: error?.response?.data?.message || error?.response?.data?.error || "Visual generation unavailable",
      };
    }
  },
  /**
   * Launch an Omnichannel Marketing Campaign
   */
  sendCampaign: async (payload: any) => {
    try {
      const { data } = await api.post("/marketing/send-campaign", payload);
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to send campaign", error?.message || error);
      return { success: false, error: error.response?.data?.error || "Dispatch failed" };
    }
  },

  /**
   * Fetch Scheduled & Repeatable Campaigns
   */
  getScheduledCampaigns: async () => {
    try {
      const { data } = await api.get("/marketing/scheduled");
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to fetch scheduled campaigns", error?.message || error);
      return { success: false, delayed: [], repeatable: [], error: error?.response?.data?.error || "Failed to fetch scheduled campaigns" };
    }
  },

  /**
   * Fetch WhatsApp/SMS Templates (Meta Verified & DLT)
   */
  getTemplates: async (channel: string) => {
    try {
      let endpoint = "/marketing/sms/templates";
      if (channel.toLowerCase() === 'whatsapp') {
        endpoint = "/marketing/whatsapp/templates";
      } else if (channel.toLowerCase() === 'email') {
        endpoint = "/marketing/content?type=Email";
      }
      
      const { data } = await api.get(endpoint);
      return data;
    } catch (error: any) {
      console.warn(`[MARKETING SERVICE]: Failed to fetch ${channel} templates`, error?.message || error);
      return { success: false, templates: [] };
    }
  },

  /**
   * Calculate Real-time Audience Size based on filters
   */
  getAudienceCount: async (params: any) => {
    try {
      const { data } = await api.post("/marketing/audience-count", params);
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to fetch audience count", error?.message || error);
      return { success: false, count: 0, error: error?.response?.data?.error || "Audience count failed" };
    }
  },

  /**
   * Import Audience from Excel/CSV
   */
  importAudience: async (formData: any) => {
    try {
      // 🧠 SENIOR PROFESSIONAL: Force-disable global JSON headers for binary data
      const { data } = await api.post("/marketing/import-audience", formData, {
        headers: {
          'Content-Type': undefined, // Force axios to calculate the boundary
        }
      });
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Failed to import audience", error?.message || error);
      return { success: false, error: "File parsing failed" };
    }
  },

  /**
   * Fetch Live Active WhatsApp / Omnichannel Broadcasts
   */
  getLiveBroadcasts: async (params: { dealId?: string; projectId?: string; limit?: number } = {}) => {
    try {
      const { data } = await api.get("/marketing/broadcast/live", { params });
      return data;
    } catch {
      return { success: false, data: [] };
    }
  },

  /**
   * Refresh & Sanitize Deal Broadcast Metadata
   */
  sanitizeDealBroadcast: async (dealId: string) => {
    const { data } = await api.post(`/deals/${encodeURIComponent(dealId)}/sanitize`);
    return data;
  },

  /**
   * Launch BNA / Omnichannel Deal or Project Broadcast
   */
  launchBnaBroadcast: async (payload: Record<string, any>) => {
    const { data } = await api.post("/marketing/broadcast/bna", payload);
    return data;
  },

  /**
   * Pause / Resume / Cancel / Retry-Failed on live broadcast
   */
  controlBroadcast: async (campaignId: string, action: "pause" | "resume" | "cancel" | "retry-failed") => {
    const { data } = await api.post(`/marketing/broadcast/${encodeURIComponent(campaignId)}/${action}`);
    return data;
  },

  /**
   * Fetch single campaign run metrics
   */
  getCampaignRunMetrics: async (runId: string) => {
    const { data } = await api.get(`/marketing/campaign-runs/${encodeURIComponent(runId)}/metrics`);
    return data;
  },

  /**
   * Cancel a scheduled orchestration
   */
  cancelScheduledCampaign: async (id: string) => {
    const { data } = await api.delete(`/marketing/scheduled/${encodeURIComponent(id)}`);
    return data;
  },

  /**
   * Fetch Omnichannel Telemetry (Email, RCS, SMS credits, Groups)
   */
  getOmnichannelTelemetry: async () => {
    try {
      const { data } = await api.get("/marketing/omnichannel/telemetry");
      return data;
    } catch (error: any) {
      console.warn("[MARKETING SERVICE]: Omnichannel telemetry unavailable", error?.message || error);
      return { success: false, telemetry: null };
    }
  }
};
