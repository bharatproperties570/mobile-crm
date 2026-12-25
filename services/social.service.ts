import { Platform } from "react-native";
import api from "./api";

export type SocialPlatformKey =
    | "facebook"
    | "instagram"
    | "linkedin"
    | "google_business"
    | "youtube"
    | "twitter";

export type SocialPostFormat = "post" | "story" | "reel";
export type SocialCopyTone = "urgent" | "luxury" | "investor" | "short_hook";

export interface SocialPrivacyGuard {
    hideUnitNo: boolean;
    hideLocation: boolean;
    priceOnRequest: boolean;
}

export interface PublishSocialPostPayload {
    platform: SocialPlatformKey;
    text: string;
    imageUrl?: string;
    videoUrl?: string;
    videoPath?: string;
    format: SocialPostFormat;
    entityId?: string;
    entityType?: "Deal" | "Project" | "System";
    scheduledTime?: string;
    locationId?: string;
    privacy?: SocialPrivacyGuard;
}

export const socialService = {
    getUnifiedStatus: async () => {
        try {
            const { data } = await api.get("/social/status/unified");
            return data;
        } catch (error: any) {
            return { success: false, error: error?.response?.data?.error || error?.message || "Unavailable" };
        }
    },

    getFacebookStatus: async () => {
        try {
            const { data } = await api.get("/social/facebook/status");
            return data;
        } catch (error: any) {
            return {
                success: false,
                facebook: { connected: false },
                instagram: { connected: false },
                error: error?.response?.data?.error || error?.message,
            };
        }
    },

    getLinkedInStatus: async () => {
        try {
            const { data } = await api.get("/marketing/linkedin/status");
            return data;
        } catch (error: any) {
            return {
                success: false,
                connected: false,
                error: error?.response?.data?.error || error?.message,
            };
        }
    },

    getGoogleStatus: async () => {
        try {
            const { data } = await api.get("/settings/google/status");
            return data;
        } catch (error: any) {
            return {
                success: false,
                connected: false,
                error: error?.response?.data?.error || error?.message,
            };
        }
    },

    generateSocialCopy: async (params: {
        dealId: string;
        platform: SocialPlatformKey;
        tone?: SocialCopyTone;
        format?: SocialPostFormat;
    }) => {
        const { data } = await api.post("/marketing/generate-social", params);
        return data;
    },

    publishPost: async (payload: PublishSocialPostPayload) => {
        try {
            const { data } = await api.post("/social/post", payload);
            return data;
        } catch (error: any) {
            const status = error?.response?.status;
            const respData = error?.response?.data || {};
            if (status === 422 || respData.reconnectRequired) {
                return {
                    success: false,
                    reconnectRequired: true,
                    error: respData.message || respData.error || "Platform account requires reconnection in Settings.",
                };
            }
            return {
                success: false,
                error: respData.message || respData.error || error?.message || "Failed to publish post.",
            };
        }
    },

    uploadMediaAsset: async (asset: { uri: string; fileName?: string | null; name?: string | null; mimeType?: string | null; file?: any }) => {
        const formData = new FormData();
        const fileName = asset.fileName || asset.name || `promo_${Date.now()}.jpg`;
        const mimeType = asset.mimeType || "image/jpeg";

        if (Platform.OS === "web") {
            if (asset.file) {
                formData.append("file", asset.file);
            } else {
                const resp = await fetch(asset.uri);
                const blob = await resp.blob();
                formData.append("file", blob, fileName);
            }
            const { data } = await api.post("/upload", formData);
            return data;
        }

        const fileUri = Platform.OS === "android" ? String(asset.uri) : String(asset.uri).replace("file://", "");
        formData.append("file", {
            uri: fileUri,
            name: fileName,
            type: mimeType,
        } as any);
        const { data } = await api.post("/upload", formData, {
            headers: { "Content-Type": "multipart/form-data" },
        });
        return data;
    },

    getPortalStatuses: async () => {
        try {
            const { data } = await api.get("/marketing/portals/status");
            return data;
        } catch (error: any) {
            return {
                success: false,
                portals: [],
                statuses: {},
                error: error?.response?.data?.error || error?.message,
            };
        }
    },

    syndicateToPortals: async (payload: {
        id: string;
        type: "deal" | "project";
        portalIds?: string[];
        platforms?: Record<string, boolean>;
        privacy?: SocialPrivacyGuard;
        propertyData?: Record<string, any>;
        preview?: boolean;
    }) => {
        const { data } = await api.post("/marketing/portals/syndicate", payload);
        return data;
    },

    getSocialAnalytics: async (params?: { objectId?: string; platform?: string }) => {
        try {
            const { data } = await api.get("/social/analytics", { params });
            return data;
        } catch {
            return { success: false, data: null };
        }
    },
};
