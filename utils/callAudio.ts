import api from "@/services/api";
import { storage } from "@/services/storage";

const AUDIO_EXT_MIME_MAP: Record<string, string> = {
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".aac": "audio/aac",
    ".amr": "audio/amr",
    ".awb": "audio/amr-wb",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".opus": "audio/opus",
    ".webm": "audio/webm",
    ".3gp": "audio/3gpp",
    ".3gpp": "audio/3gpp",
    ".3g2": "audio/3gpp2",
    ".flac": "audio/flac",
};

/**
 * Infer a normalized audio filename and MIME type for backend / Drive uploads.
 */
export function inferAudioUploadMeta(uri: string): { filename: string; mimeType: string } {
    const clean = String(uri || "").split("?")[0];
    let decodedName = clean.split("/").pop() || "voice_memo.m4a";
    try {
        decodedName = decodeURIComponent(decodedName);
    } catch {
        // Keep raw decodedName
    }
    const extMatch = /\.(m4a|mp4|mp3|aac|amr|awb|wav|ogg|opus|webm|3gp|3gpp|3g2|flac)$/i.exec(decodedName);
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : ".m4a";
    const filename = extMatch ? decodedName : `${decodedName}.m4a`;
    const mimeType = AUDIO_EXT_MIME_MAP[ext] || "audio/mp4";
    return { filename, mimeType };
}

/**
 * Extract canonical recording URL from Activity or Timeline payloads.
 */
export function extractActivityRecordingUrl(activity: any): string {
    if (!activity || typeof activity !== "object") return "";
    const details = activity?.metadata?.details || activity?.details || {};
    const candidate =
        details?.audioUrl ||
        details?.recordingUrl ||
        details?.callRecording ||
        activity?.audioUrl ||
        activity?.recordingUrl ||
        "";
    return typeof candidate === "string" ? candidate.trim() : "";
}

/**
 * Resolve server-relative `/api/upload/file/:id` or `/uploads/:file` paths into a full URL
 * without duplicating `/api`.
 */
export function resolveRecordingMediaUri(rawUrl: string): string {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) return "";
    if (/^(https?:|file:|content:|blob:|data:)/i.test(trimmed)) {
        return trimmed;
    }

    const base = String(api?.defaults?.baseURL || "").trim().replace(/\/+$/, "");
    if (!base) return trimmed;

    // Strip trailing /api from base if path already starts with /api/ or /uploads/
    const origin = base.replace(/\/api$/i, "");
    if (trimmed.startsWith("/api/") || trimmed.startsWith("/uploads/")) {
        return `${origin}${trimmed}`;
    }
    if (trimmed.startsWith("/")) {
        return `${origin}${trimmed}`;
    }
    return `${origin}/${trimmed}`;
}

/**
 * Build an expo-av Audio source with authenticated Bearer headers when targeting CRM endpoints.
 */
export async function buildRecordingAudioSource(
    rawUrl: string
): Promise<{ uri: string; headers?: Record<string, string> }> {
    const uri = resolveRecordingMediaUri(rawUrl);
    if (!uri) return { uri: "" };

    if (/^(file:|content:|blob:|data:)/i.test(uri)) {
        return { uri };
    }

    try {
        const token = await storage.getItem("authToken");
        if (token) {
            return {
                uri,
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            };
        }
    } catch {
        // Non-fatal fallback
    }
    return { uri };
}
