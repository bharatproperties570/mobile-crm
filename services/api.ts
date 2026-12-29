import axios from "axios";
import { Platform } from "react-native";
import { storage } from "./storage";
import axiosRetry from "axios-retry";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { recordEvent, registerTelemetryEndpoint, reportError, sanitizeUrlPath, trackApiMetric } from "./observability.service";

// ============================================================
// API BASE URL CONFIGURATION
// On Web: localhost (same machine as backend)
// On Native (Expo Go on phone): use the Mac's LAN IP
// The env var EXPO_PUBLIC_API_BASE_URL can override this.
// ============================================================
const MACHINE_IP = "192.168.1.13";
const BACKEND_PORT = "4000";

const WEB_URL = process.env.EXPO_PUBLIC_API_BASE_URL || `http://localhost:${BACKEND_PORT}/api`;
export const PROD_URL = "https://api.bharatproperties.co/api";
export const TUNNEL_URL = "https://bharat-properties-crm-v3.loca.lt/api";
const LAN_URL = `http://${MACHINE_IP}:${BACKEND_PORT}/api`;

const PROD_ORIGIN = "https://api.bharatproperties.co";
const PROD_BASE_PATH = "/api";

export const OFFLINE_CACHE_LEGACY_PREFIX = "@offline_cache_";
export const OFFLINE_CACHE_PREFIX = "@offline_cache_v2_";
const MAX_OFFLINE_CACHE_BYTES = 512 * 1024;

export const SAFE_OFFLINE_SYSTEM_SETTING_KEYS = new Set([
  "propertyconfig",
  "masterfields",
  "leadmasterfields",
  "dealmasterfields",
  "activity_master_fields",
  "company_master_fields",
]);

const SENSITIVE_QUERY_PARAM_PATTERN = /(?:^|[?&])(token|refreshToken|accessToken|authToken|signature|X-Amz-[^=]+|AWSAccessKeyId|secret|password|mobile|phone|email)=/i;
const SENSITIVE_PAYLOAD_MARKER_PATTERN = /(X-Amz-Signature|SignedHeaders|AWSAccessKeyId|"X-Amz-Algorithm"|"X-Amz-Credential")/;
const SENSITIVE_OBJECT_KEY_PATTERN = /^(?:password|pass|passphrase|api[_-]?key|secret|secret[_-]?key|app[_-]?secret|client[_-]?secret|webhook[_-]?secret|private[_-]?key|signing[_-]?key|encryption[_-]?key|verify[_-]?token|page[_-]?access[_-]?token|auth[_-]?token|access[_-]?token|refresh[_-]?token|bearer[_-]?token|token|signed[_-]?url|download[_-]?url|openai[_-]?key|eleven[_-]?labs[_-]?key|whatsapp[_-]?token|account[_-]?sid|merchant[_-]?key|salt|encrypted[a-z0-9_]*)$/i;
const ENCRYPTED_VALUE_PREFIX_PATTERN = /^enc:v\d+:/i;

function buildRequestCacheTarget(config: any): string {
  const rawUrl = String(config?.url || "");
  if (!config?.params || typeof config.params !== "object") {
    return rawUrl;
  }
  const entries = Object.entries(config.params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return rawUrl;
  const qs = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return rawUrl.includes("?") ? `${rawUrl}&${qs}` : `${rawUrl}?${qs}`;
}

export function normalizeOfflineCachePath(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (/[\u0000-\u001F\s\\]/.test(trimmed) || trimmed.includes("..")) {
    return null;
  }
  let pathPart = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      pathPart = new URL(trimmed).pathname;
    } else if (trimmed.startsWith("//")) {
      return null;
    } else {
      pathPart = trimmed.split(/[?#]/)[0];
    }
    pathPart = decodeURIComponent(pathPart);
  } catch {
    return null;
  }
  if (/[\u0000-\u001F\s\\]/.test(pathPart) || pathPart.includes("..")) {
    return null;
  }
  let normalized = pathPart.replace(/\/+/g, "/");
  if (!normalized.startsWith("/")) {
    normalized = `/${normalized}`;
  }
  if (normalized === "/api" || normalized.startsWith("/api/")) {
    normalized = normalized.slice(4) || "/";
  }
  if (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized.toLowerCase();
}

/**
 * Centralized, fail-closed GET offline cache eligibility policy.
 * Only explicitly allowlisted non-PII configuration/lookup endpoints may be cached in AsyncStorage.
 * Auth, signed URLs, documents, credentials, general system settings, unknown keys, and CRM PII/entity records are strictly excluded.
 */
export function isEligibleOfflineGetCacheUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  if (SENSITIVE_QUERY_PARAM_PATTERN.test(rawUrl)) return false;

  const pathname = normalizeOfflineCachePath(rawUrl);
  if (!pathname) return false;

  if (pathname === "/lookups") {
    return true;
  }

  if (pathname === "/public/parsing-rules") {
    return true;
  }

  if (/^\/field-rules\/module\/[a-z0-9_-]+$/.test(pathname)) {
    return true;
  }

  // Strictly disallow general /system-settings list endpoint and allow only verified non-sensitive keys
  const settingMatch = pathname.match(/^\/system-settings\/([a-z0-9_-]+)$/);
  if (settingMatch) {
    return SAFE_OFFLINE_SYSTEM_SETTING_KEYS.has(settingMatch[1]);
  }

  return false;
}

function hasSensitiveOrEncryptedPayload(node: unknown, depth = 0): boolean {
  if (depth > 25 || node === null || node === undefined) return false;
  if (typeof node === "string") {
    return ENCRYPTED_VALUE_PREFIX_PATTERN.test(node) || SENSITIVE_PAYLOAD_MARKER_PATTERN.test(node);
  }
  if (typeof node !== "object") return false;
  if (Array.isArray(node)) {
    return node.some((item) => hasSensitiveOrEncryptedPayload(item, depth + 1));
  }
  const obj = node as Record<string, unknown>;
  if (obj.isEncrypted === true) {
    return true;
  }
  if (
    typeof obj.iv === "string" &&
    obj.iv.length > 0 &&
    typeof obj.content === "string" &&
    obj.content.length > 0
  ) {
    return true;
  }
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_OBJECT_KEY_PATTERN.test(key)) {
      if (val !== null && val !== undefined && val !== "" && val !== false) {
        return true;
      }
    }
    if (hasSensitiveOrEncryptedPayload(val, depth + 1)) {
      return true;
    }
  }
  return false;
}

export function isSafeOfflineCachePayload(data: unknown): boolean {
  if (data === null || data === undefined) return false;
  let serialized = "";
  try {
    serialized = JSON.stringify(data);
  } catch {
    return false;
  }
  if (!serialized || serialized.length > MAX_OFFLINE_CACHE_BYTES) {
    return false;
  }
  if (SENSITIVE_PAYLOAD_MARKER_PATTERN.test(serialized)) {
    return false;
  }
  if (hasSensitiveOrEncryptedPayload(data)) {
    return false;
  }
  return true;
}

function extractTargetFromCacheStorageKey(cacheKey: string): string | null {
  if (cacheKey.startsWith(OFFLINE_CACHE_PREFIX)) {
    const rest = cacheKey.slice(OFFLINE_CACHE_PREFIX.length);
    if (rest.startsWith("anon_")) return rest.slice(5);
    if (rest.startsWith("auth_")) return rest.slice(5);
    if (rest.startsWith("u_")) {
      const httpIdx = rest.search(/_https?:\/\//i);
      if (httpIdx !== -1) return rest.slice(httpIdx + 1);
      const slashIdx = rest.indexOf("/");
      if (slashIdx !== -1) return rest.slice(slashIdx);
    }
    return null;
  }
  if (cacheKey.startsWith(OFFLINE_CACHE_LEGACY_PREFIX)) {
    return cacheKey.slice(OFFLINE_CACHE_LEGACY_PREFIX.length);
  }
  return null;
}

let legacyCacheScrubDone = false;
let legacyCacheScrubPromise: Promise<void> | null = null;
const scrubbedForbiddenKeyPairSet = new Set<string>();

function runLegacyForbiddenCacheSweepOnce(): Promise<void> {
  if (legacyCacheScrubDone) return Promise.resolve();
  if (legacyCacheScrubPromise) return legacyCacheScrubPromise;
  legacyCacheScrubPromise = (async () => {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const staleForbiddenKeys = allKeys.filter((k) => {
        if (!k.startsWith(OFFLINE_CACHE_LEGACY_PREFIX)) return false;
        const target = extractTargetFromCacheStorageKey(k);
        return !target || !isEligibleOfflineGetCacheUrl(target);
      });
      if (staleForbiddenKeys.length > 0) {
        await AsyncStorage.multiRemove(staleForbiddenKeys);
      }
      legacyCacheScrubDone = true;
    } catch {
      // Non-fatal cache cleanup best effort
    } finally {
      legacyCacheScrubPromise = null;
    }
  })();
  return legacyCacheScrubPromise;
}

async function scrubForbiddenCacheEntries(
  legacyKey: string,
  scopedKey: string,
  forceRemovePair = false
): Promise<void> {
  if (!forceRemovePair && legacyCacheScrubDone && scrubbedForbiddenKeyPairSet.has(scopedKey)) {
    return;
  }
  await AsyncStorage.multiRemove([legacyKey, scopedKey]).catch(() => {});
  if (scrubbedForbiddenKeyPairSet.size >= 500) {
    scrubbedForbiddenKeyPairSet.clear();
  }
  scrubbedForbiddenKeyPairSet.add(scopedKey);
  await runLegacyForbiddenCacheSweepOnce();
}

function decodeBase64UrlToJson(segment: string): Record<string, any> | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4;
    const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
    const decoded =
      typeof globalThis.atob === "function"
        ? globalThis.atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function decodeJwtUserIdFromToken(token: unknown): string | null {
  if (typeof token !== "string" || !token.trim()) return null;
  const parts = token.trim().split(".");
  if (parts.length < 2) return null;
  const payload = decodeBase64UrlToJson(parts[1]);
  const rawId = payload?.id || payload?._id || payload?.sub;
  if (rawId === undefined || rawId === null) return null;
  const clean = String(rawId).trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64);
  return clean || null;
}

function validatePinnedSessionToken(config: any, token: string | null): Error | null {
  if (config?.signal?.aborted) {
    const abortErr = new Error("canceled");
    (abortErr as any).code = "ERR_CANCELED";
    (abortErr as any).name = "CanceledError";
    return abortErr;
  }
  const expectedUserId = config?._expectedSessionUserId;
  if (!expectedUserId) {
    return null;
  }
  const cleanToken = typeof token === "string" && token.trim() ? token.trim() : null;
  if (!cleanToken) {
    const err = new Error("Session cleared before request dispatch");
    (err as any).code = "SESSION_IDENTITY_CHANGED";
    return err;
  }
  const jwtUserId = decodeJwtUserIdFromToken(cleanToken);
  if (jwtUserId) {
    if (jwtUserId !== expectedUserId) {
      const err = new Error("Session identity changed before request dispatch");
      (err as any).code = "SESSION_IDENTITY_CHANGED";
      return err;
    }
    return null;
  }
  const expectedOpaqueToken = config?._expectedOpaqueToken;
  if (expectedOpaqueToken && cleanToken !== expectedOpaqueToken) {
    const err = new Error("Session token changed before request dispatch");
    (err as any).code = "SESSION_IDENTITY_CHANGED";
    return err;
  }
  if (!jwtUserId && !expectedOpaqueToken) {
    const err = new Error("Unable to verify session token identity");
    (err as any).code = "SESSION_IDENTITY_CHANGED";
    return err;
  }
  return null;
}

export function resolveOfflineCacheUserScope(config?: any): string {
  const headers = config?.headers;
  const rawAuth =
    typeof headers?.get === "function"
      ? headers.get("Authorization") || headers.get("authorization")
      : headers?.Authorization || headers?.authorization;

  if (typeof rawAuth === "string" && rawAuth.startsWith("Bearer ")) {
    const jwtToken = rawAuth.slice(7).trim();
    const parts = jwtToken.split(".");
    if (parts.length >= 2) {
      const payload = decodeBase64UrlToJson(parts[1]);
      const rawId = payload?.id || payload?._id || payload?.sub;
      if (rawId !== undefined && rawId !== null) {
        const clean = String(rawId).replace(/[^a-zA-Z0-9_-]/g, "");
        if (clean) return `u_${clean.slice(0, 48)}`;
      }
    }
    return "auth";
  }
  return "anon";
}

export function buildOfflineCacheKey(targetUrl: string, config?: any): string {
  const scope = resolveOfflineCacheUserScope(config);
  return `${OFFLINE_CACHE_PREFIX}${scope}_${targetUrl}`;
}

export type RefreshFailureKind = "explicit_invalid_session" | "transient_failure";

export interface RefreshFailureClassification {
  kind: RefreshFailureKind;
  clearSession: boolean;
  reason: string;
}

const CONFIRMED_AUTH_ERROR_CODES = new Set([
  "SESSION_EXPIRED",
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
  "INVALID_TOKEN",
  "INVALID_REFRESH_TOKEN",
  "TOKEN_REVOKED",
  "REFRESH_TOKEN_EXPIRED",
  "REFRESH_TOKEN_INVALID",
  "ACCOUNT_INACTIVE",
  "USER_SUSPENDED",
]);

function isConfirmedBackendInvalidCredential403(data: any): boolean {
  if (!data || typeof data !== "object" || data.success !== false) {
    return false;
  }
  const rawCode = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
  const rawErrCode = typeof data.error === "string" ? data.error.trim().toUpperCase() : "";
  if (CONFIRMED_AUTH_ERROR_CODES.has(rawCode) || CONFIRMED_AUTH_ERROR_CODES.has(rawErrCode)) {
    return true;
  }
  const msg = typeof data.message === "string" ? data.message.trim().toLowerCase() : "";
  return (
    msg === "refresh token expired or invalid" ||
    msg.startsWith("invalid token payload") ||
    msg === "invalidated token" ||
    msg === "token has been revoked" ||
    msg === "user account is suspended"
  );
}

/**
 * Distinguishes confirmed invalid/expired refresh credentials from transient
 * network/5xx/local-storage failures. Arbitrary error messages are never treated as expiration.
 */
export function classifyRefreshFailure(refreshErr: any): RefreshFailureClassification {
  const code = typeof refreshErr?.code === "string" ? refreshErr.code.trim().toUpperCase() : "";
  if (
    code === "SECURESTORE_WRITE_FAILED" ||
    code === "SECURESTORE_READ_FAILED" ||
    code === "SESSION_IDENTITY_CHANGED" ||
    code === "ERR_CANCELED"
  ) {
    return { kind: "transient_failure", clearSession: false, reason: code };
  }
  if (code === "SESSION_EXPIRED" || refreshErr?.message === "SESSION_EXPIRED") {
    return { kind: "explicit_invalid_session", clearSession: true, reason: "SESSION_EXPIRED" };
  }

  const status = refreshErr?.response?.status;
  if (!refreshErr?.response || typeof status !== "number") {
    return {
      kind: "transient_failure",
      clearSession: false,
      reason: code || "NETWORK_OR_TIMEOUT",
    };
  }

  if (status === 401) {
    return { kind: "explicit_invalid_session", clearSession: true, reason: "HTTP_401" };
  }

  if (status === 403) {
    if (isConfirmedBackendInvalidCredential403(refreshErr.response?.data)) {
      return {
        kind: "explicit_invalid_session",
        clearSession: true,
        reason: "CONFIRMED_BACKEND_403",
      };
    }
    return {
      kind: "transient_failure",
      clearSession: false,
      reason: "UNCONFIRMED_403",
    };
  }

  if (status >= 500 || status === 429 || status === 408) {
    return { kind: "transient_failure", clearSession: false, reason: `HTTP_${status}` };
  }

  return { kind: "transient_failure", clearSession: false, reason: code || `HTTP_${status}` };
}

function setHeaderValue(config: any, headerName: string, value: string): void {
  if (!config) return;
  config.headers = config.headers || {};
  if (typeof config.headers.set === "function") {
    config.headers.set(headerName, value);
  } else {
    config.headers[headerName] = value;
  }
}

/**
 * Exact allowlist check for production API base URL.
 * Rejects non-HTTPS, alternate hosts/subdomains, credentials, ports, paths, queries, and fragments.
 */
export const isApprovedProductionApiUrl = (rawUrl: unknown): boolean => {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  if (/[\s\\\u0000-\u001F]/.test(rawUrl) || rawUrl.includes("@") || rawUrl.includes("?") || rawUrl.includes("#")) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.hostname !== "api.bharatproperties.co" ||
      parsed.port !== "" ||
      parsed.pathname !== PROD_BASE_PATH ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return false;
    }
    return parsed.href === PROD_URL && rawUrl === PROD_URL;
  } catch {
    return false;
  }
};

/**
 * Validates that an outbound request target in production stays strictly within
 * the approved production origin and `/api` base path without credentials or redirects.
 */
export const isAllowedProductionRequestTarget = (rawTarget: unknown): boolean => {
  if (rawTarget === undefined || rawTarget === null || rawTarget === "") return true;
  if (typeof rawTarget !== "string") return false;
  if (/[\s\\\u0000-\u001F]/.test(rawTarget) || rawTarget.includes("@")) return false;
  if (rawTarget.startsWith("//")) return false;

  const hasSchemeOrAuthority = /^([a-zA-Z][a-zA-Z\d+\-.]*:|\/\/)/.test(rawTarget);
  try {
    if (hasSchemeOrAuthority) {
      const idx = rawTarget.indexOf("://");
      if (idx === -1) return false;
      const afterProto = rawTarget.slice(idx + 3);
      const authority = afterProto.split(/[/?#]/)[0];
      if (authority !== "api.bharatproperties.co") return false;
      const parsed = new URL(rawTarget);
      return (
        parsed.protocol === "https:" &&
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.hostname === "api.bharatproperties.co" &&
        parsed.port === "" &&
        (parsed.pathname === PROD_BASE_PATH || parsed.pathname.startsWith(`${PROD_BASE_PATH}/`))
      );
    }

    const cleanRel = rawTarget.replace(/^\/+/, "");
    const joined = new URL(cleanRel, `${PROD_URL}/`);
    return (
      joined.origin === PROD_ORIGIN &&
      (joined.pathname === PROD_BASE_PATH || joined.pathname.startsWith(`${PROD_BASE_PATH}/`))
    );
  } catch {
    return false;
  }
};

let NATIVE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
if (!__DEV__) {
  if (!NATIVE_URL) {
    throw new Error("CRITICAL: EXPO_PUBLIC_API_BASE_URL is missing in a production build. Failing closed.");
  }
  if (!isApprovedProductionApiUrl(NATIVE_URL)) {
    throw new Error("CRITICAL: EXPO_PUBLIC_API_BASE_URL is not on the approved production allowlist. Failing closed.");
  }
} else if (!NATIVE_URL) {
  NATIVE_URL = LAN_URL;
}
const BASE_URL = !__DEV__ ? PROD_URL : Platform.OS === "web" ? WEB_URL : NATIVE_URL;
registerTelemetryEndpoint(`${String(BASE_URL).replace(/\/$/, "")}/telemetry/vitals`);

if (__DEV__) {
  console.log(`[API] Configuration Initialized:`);
  console.log(`- Platform: ${Platform.OS}`);
  console.log(`- Base URL: ${BASE_URL}`);
  if (NATIVE_URL === TUNNEL_URL) console.warn(`[API] ⚠️ Using unstable LocalTunnel fallback.`);
}

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 20000,
  maxRedirects: !__DEV__ ? 0 : 5,
  headers: {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Bypass-Tunnel-Reminder": "true",
  },
});

// Safe Retry Predicate: never retry canceled requests, auth loops, binary uploads, or non-idempotent POST/PATCH without X-Idempotency-Key
export const shouldRetryRequest = (error: any): boolean => {
  if (
    error?.code === 'ERR_CANCELED' ||
    error?.name === 'CanceledError' ||
    error?.name === 'AbortError' ||
    Boolean(error?.config?.signal?.aborted)
  ) {
    return false;
  }

  const isTransient =
    error?.code === 'ECONNABORTED' ||
    (!error?.response && Boolean(error?.request)) ||
    Boolean(error?.response?.status && error.response.status >= 500);

  if (!isTransient) return false;

  const url = String(error?.config?.url || '');
  if (
    url.includes('/auth/login') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout') ||
    url.includes('/upload') ||
    /\/documents\/[^/]+\/content/.test(url)
  ) {
    return false;
  }

  const method = String(error?.config?.method || 'GET').toUpperCase();
  if (method === 'POST' || method === 'PATCH') {
    const headers = error?.config?.headers;
    const idemKey =
      typeof headers?.get === 'function'
        ? headers.get('X-Idempotency-Key') || headers.get('x-idempotency-key') || headers.get('idempotency-key')
        : headers?.['X-Idempotency-Key'] || headers?.['x-idempotency-key'] || headers?.['idempotency-key'];
    return Boolean(idemKey);
  }

  return true;
};

// Configure Exponential Backoff Retries
axiosRetry(api, {
  retries: 3,
  retryDelay: axiosRetry.exponentialDelay,
  retryCondition: shouldRetryRequest,
});

// Duplicate setApiBaseUrl removed – using later definition
// Removed duplicate
// Removed duplicate
// End of removed duplicate
api.interceptors.request.use(
  async (config) => {
    (config as any)._reqStartMs = Date.now();
    if (config.signal?.aborted) {
      const abortErr = new Error("canceled");
      (abortErr as any).code = "ERR_CANCELED";
      (abortErr as any).name = "CanceledError";
      return Promise.reject(abortErr);
    }
    if (!__DEV__) {
      const effectiveBase = String(config.baseURL ?? api.defaults.baseURL ?? "");
      if (!isApprovedProductionApiUrl(effectiveBase) || !isAllowedProductionRequestTarget(config.url)) {
        reportError("api", new Error("Blocked unapproved API request target in production"), {
          base: sanitizeUrlPath(effectiveBase),
          target: sanitizeUrlPath(config.url),
        });
        return Promise.reject(new Error("Blocked unapproved API request target in production"));
      }
      config.maxRedirects = 0;
    }
    let token: string | null = null;
    try {
      token = await storage.getItem("authToken");
    } catch (storageErr) {
      if ((config as any)._expectedSessionUserId) {
        return Promise.reject(storageErr);
      }
    }
    const pinnedErr = validatePinnedSessionToken(config, token);
    if (pinnedErr) {
      return Promise.reject(pinnedErr);
    }
    if (token) {
      (config as any)._dispatchedAuthToken = token;
      setHeaderValue(config, "Authorization", `Bearer ${token}`);
    }
    if (Platform.OS === "web" && typeof FormData !== "undefined" && config.data instanceof FormData) {
      const headers = config.headers as any;
      if (headers && typeof headers.delete === "function") {
        headers.delete("Content-Type");
      } else if (headers) {
        delete headers["Content-Type"];
        delete headers["content-type"];
      }
    }
    const reqUrl = String(config.url || "");
    const contentTypeHeader =
      typeof (config.headers as any)?.get === "function"
        ? (config.headers as any).get("Content-Type") || (config.headers as any).get("content-type")
        : (config.headers as any)?.["Content-Type"] || (config.headers as any)?.["content-type"];
    const isMultipartOrUpload =
      reqUrl.includes("/upload") ||
      /\/documents\/[^/]+\/(content|upload)/.test(reqUrl) ||
      (typeof FormData !== "undefined" && config.data instanceof FormData) ||
      String(contentTypeHeader || "").toLowerCase().includes("multipart/form-data");
    if (isMultipartOrUpload && (!config.timeout || config.timeout <= 20000)) {
      config.timeout = 120000;
    }
    if (__DEV__) {
      console.log(`[API] ${config.method?.toUpperCase()} ${sanitizeUrlPath(config.url)}`);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// --- Silent Token Refresh Implementation ---
type RefreshSubscriber = (token: string | null, error?: any) => void;
let isRefreshing = false;
let refreshSubscribers: RefreshSubscriber[] = [];

const subscribeTokenRefresh = (cb: RefreshSubscriber) => {
  refreshSubscribers.push(cb);
};

const settleRefreshSubscribers = (token: string | null, error?: any) => {
  const pending = refreshSubscribers.splice(0, refreshSubscribers.length);
  for (const cb of pending) {
    try {
      cb(token, error);
    } catch {
      // Subscriber errors must not prevent remaining subscribers from settling
    }
  }
};

let on401Callback: (() => void) | null = null;

export const set401Callback = (callback: () => void) => {
  on401Callback = callback;
};

// Expose reset strictly for isolated Jest test cases
export const __resetAuthRefreshStateForTests = () => {
  isRefreshing = false;
  refreshSubscribers = [];
  legacyCacheScrubDone = false;
  legacyCacheScrubPromise = null;
  scrubbedForbiddenKeyPairSet.clear();
};


// --- Response Interceptor: Offline Caching (Allowlisted Non-PII Only) & Handle 401 ---
api.interceptors.response.use(
  async (response) => {
    const reqStartMs = (response.config as any)?._reqStartMs;
    const durationMs = typeof reqStartMs === 'number' ? Date.now() - reqStartMs : 0;
    trackApiMetric({
      method: response.config.method || 'GET',
      url: response.config.url,
      status: response.status,
      durationMs,
      ok: true,
    });
    if (__DEV__) {
      console.log(`[API] ✅ ${response.status} ${sanitizeUrlPath(response.config.url)}`);
    }

    // Strict GET-cache eligibility check: never cache auth, signed URLs, documents, or CRM PII
    if (response.config.method?.toUpperCase() === 'GET' && response.data !== undefined) {
      const targetUrl = buildRequestCacheTarget(response.config);
      const rawUrl = String(response.config.url || '');
      const legacyKey = `${OFFLINE_CACHE_LEGACY_PREFIX}${rawUrl}`;
      const scopedKey = buildOfflineCacheKey(targetUrl, response.config);

      if (isEligibleOfflineGetCacheUrl(targetUrl) && isSafeOfflineCachePayload(response.data)) {
        try {
          await AsyncStorage.setItem(scopedKey, JSON.stringify(response.data));
        } catch {
          console.warn(`[API] Failed to cache eligible endpoint ${sanitizeUrlPath(response.config.url)}`);
        }
      } else {
        // Clear forbidden or unsafe legacy/v2 stale cache entries
        await scrubForbiddenCacheEntries(legacyKey, scopedKey);
      }
    }

    return response;
  },
  async (error) => {
    const rawStatus = error?.response?.status;
    const reqStartMs = (error?.config as any)?._reqStartMs;
    const durationMs = typeof reqStartMs === 'number' ? Date.now() - reqStartMs : 0;
    const url = error?.config?.url || "";

    trackApiMetric({
      method: error?.config?.method || 'GET',
      url,
      status: rawStatus,
      durationMs,
      ok: false,
      errorCode: error?.code || error?.response?.data?.code,
    });

    const isNetworkError = !error.response && error.request;
    const isTimeout = error.code === 'ECONNABORTED';

    // Offline Fallback for Eligible Non-Sensitive GET Requests Only
    if ((isNetworkError || isTimeout) && error.config?.method?.toUpperCase() === 'GET') {
      const targetUrl = buildRequestCacheTarget(error.config);
      const rawUrl = String(error.config.url || '');
      const legacyKey = `${OFFLINE_CACHE_LEGACY_PREFIX}${rawUrl}`;
      const scopedKey = buildOfflineCacheKey(targetUrl, error.config);

      if (!isEligibleOfflineGetCacheUrl(targetUrl)) {
        // Never serve previously cached forbidden entries; remove stale legacy and v2 keys safely
        await scrubForbiddenCacheEntries(legacyKey, scopedKey, true);
      } else {
        try {
          const cachedPayload = await AsyncStorage.getItem(scopedKey);
          if (cachedPayload) {
            let parsedData: any = null;
            try {
              parsedData = JSON.parse(cachedPayload);
            } catch {
              console.error(`[API] Corrupted cache detected for ${sanitizeUrlPath(error.config.url)}. Clearing entry.`);
              await AsyncStorage.removeItem(scopedKey).catch(() => {});
            }

            if (parsedData && isSafeOfflineCachePayload(parsedData)) {
              return Promise.resolve({
                data: parsedData,
                status: 200,
                statusText: 'OK (Offline Cache)',
                headers: {},
                config: error.config,
                isOfflineVal: true
              });
            }
            if (parsedData) {
              await AsyncStorage.removeItem(scopedKey).catch(() => {});
            }
          }
          // Scrub any stale unscoped legacy entry so cross-user leakage cannot persist
          await AsyncStorage.removeItem(legacyKey).catch(() => {});
        } catch {
          console.warn(`[API] Cache retrieval failed for ${sanitizeUrlPath(error.config.url)}`);
        }
      }
    }

    const status = error?.response?.status;
    let msg = error?.response?.data?.message || error?.message || "Unknown error";

    // Normalize Network & Timeout Errors
    if (isTimeout || msg.includes('timeout') || msg.includes('secureConnect')) {
        msg = "Server is unreachable. Please check your connection or try again later.";
    } else if (isNetworkError) {
        msg = "Network Error. Please ensure you are connected to the internet.";
    }

    if (__DEV__) {
      console.warn(`[API] ❌ ${status || "NO_RESPONSE"} ${sanitizeUrlPath(url)}`);
    }

    // Inject the normalized message back into the error object so components can use it
    if (!error.response) {
        error.response = { data: { message: msg } };
    }

    if (status === 401 && !error.config?._retry) {
      // Never intercept bad credentials on login with refresh/logout
      if (url.includes('/auth/login')) {
        return Promise.reject(error);
      }

      // If /auth/refresh or /auth/logout directly returned 401, clear session cleanly
      if (url.includes('/auth/refresh') || url.includes('/auth/logout')) {
        recordEvent('warn', 'auth', 'Refresh or logout returned 401; clearing session');
        await storage.deleteItem("authToken");
        await storage.deleteItem("refreshToken");
        if (on401Callback) await Promise.resolve(on401Callback()).catch(() => {});
        return Promise.reject(error);
      }

      // Coalesce simultaneous 401 requests onto a single refresh flight
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          let settled = false;
          subscribeTokenRefresh((newToken, refreshErr) => {
            if (settled) return;
            settled = true;
            if (refreshErr || typeof newToken !== 'string' || !newToken.trim()) {
              return reject(refreshErr || new Error('SESSION_REFRESH_FAILED'));
            }
            const retryErr = validatePinnedSessionToken(error.config, newToken);
            if (retryErr) {
              return reject(retryErr);
            }
            const retryConfig = {
              ...error.config,
              _retry: true,
              _dispatchedAuthToken: newToken,
            };
            setHeaderValue(retryConfig, 'Authorization', `Bearer ${newToken}`);
            resolve(api(retryConfig));
          });
        });
      }

      error.config._retry = true;
      isRefreshing = true;

      try {
        let savedRefreshToken: string | null = null;
        try {
          savedRefreshToken = await storage.getItemStrict('refreshToken');
        } catch (readErr: any) {
          const storageReadErr = new Error(readErr?.message || 'SecureStore read failed');
          (storageReadErr as any).code = 'SECURESTORE_READ_FAILED';
          throw storageReadErr;
        }

        if (!savedRefreshToken) {
          const sessionErr = new Error('SESSION_EXPIRED');
          (sessionErr as any).code = 'SESSION_EXPIRED';
          throw sessionErr;
        }

        if (!__DEV__ && !isApprovedProductionApiUrl(BASE_URL)) {
          throw new Error("Blocked unapproved refresh target in production");
        }
        if (__DEV__) {
          console.log("[API] Attempting silent token refresh...");
        }
        const res = await axios.post(`${BASE_URL}/auth/refresh`, {
          refreshToken: savedRefreshToken
        }, {
          timeout: 15000,
          maxRedirects: !__DEV__ ? 0 : 5,
          headers: { 
            "Content-Type": "application/json",
            "Bypass-Tunnel-Reminder": "true"
          }
        });

        const newToken = res?.data?.token;
        const newRefreshToken = res?.data?.refreshToken;
        const hasValidNewToken =
          res?.data?.success === true &&
          typeof newToken === 'string' &&
          newToken.trim().length > 0 &&
          !/\s/.test(newToken.trim());

        if (!hasValidNewToken) {
          const invalidRespErr = new Error('INVALID_REFRESH_RESPONSE');
          (invalidRespErr as any).code = 'INVALID_REFRESH_RESPONSE';
          throw invalidRespErr;
        }

        const cleanAccess = newToken.trim();
        const cleanRefresh =
          typeof newRefreshToken === 'string' && newRefreshToken.trim().length > 0
            ? newRefreshToken.trim()
            : null;

        // Validate refreshed token against pinned session identity BEFORE persisting credentials or settling subscribers
        const prePersistPinErr = validatePinnedSessionToken(error.config, cleanAccess);
        if (prePersistPinErr) {
          throw prePersistPinErr;
        }

        let priorAccessToken: string | null = null;
        try {
          priorAccessToken = await storage.getItem('authToken');
          await storage.setItemStrict('authToken', cleanAccess);
          if (cleanRefresh) {
            try {
              await storage.setItemStrict('refreshToken', cleanRefresh);
            } catch (rotErr: any) {
              if (priorAccessToken) {
                await storage.setItemStrict('authToken', priorAccessToken).catch(() => {});
              }
              throw rotErr;
            }
          }
        } catch (persistErr: any) {
          const writeErr = new Error(persistErr?.message || 'Failed to persist refreshed credentials');
          (writeErr as any).code = 'SECURESTORE_WRITE_FAILED';
          throw writeErr;
        }

        isRefreshing = false;
        settleRefreshSubscribers(cleanAccess);

        const retryErr = validatePinnedSessionToken(error.config, cleanAccess);
        if (retryErr) {
          return Promise.reject(retryErr);
        }
        (error.config as any)._dispatchedAuthToken = cleanAccess;
        setHeaderValue(error.config, 'Authorization', `Bearer ${cleanAccess}`);
        return api(error.config);
      } catch (refreshErr: any) {
        isRefreshing = false;
        settleRefreshSubscribers(null, refreshErr);

        const classification = classifyRefreshFailure(refreshErr);
        recordEvent(
          classification.clearSession ? 'warn' : 'info',
          'auth',
          `Token refresh failed (${classification.reason})`,
          { clearSession: classification.clearSession }
        );

        const isPublicRoute = url.includes('/public/') || url.includes('/health') || url.includes('/sms-gateway/status');
        if (classification.clearSession && !isPublicRoute) {
          await storage.deleteItem("authToken").catch(() => {});
          await storage.deleteItem("refreshToken").catch(() => {});
          if (on401Callback) {
            await Promise.resolve(on401Callback()).catch(() => {});
          }
        }

        return Promise.reject(refreshErr);
      } finally {
        if (isRefreshing) {
          isRefreshing = false;
          settleRefreshSubscribers(null, new Error('REFRESH_ABORTED'));
        }
      }
    }

    return Promise.reject(error);
  }
);

// Helper to update base URL in development builds (fail-closed exact allowlist in production)
export const setApiBaseUrl = (newBaseUrl: string): boolean => {
  if (!newBaseUrl || typeof newBaseUrl !== "string") return false;
  if (!__DEV__) {
    if (!isApprovedProductionApiUrl(newBaseUrl)) {
      reportError("api", new Error("Blocked unsafe dynamic base URL change in production"), {
        target: sanitizeUrlPath(newBaseUrl),
      });
      return false;
    }
    api.defaults.baseURL = PROD_URL;
    return true;
  }
  if (/[\s\\\u0000-\u001F]/.test(newBaseUrl)) {
    return false;
  }
  try {
    const parsed = new URL(newBaseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (parsed.username !== "" || parsed.password !== "") {
      return false;
    }
  } catch {
    return false;
  }
  api.defaults.baseURL = newBaseUrl;
  recordEvent("info", "api", "Base URL updated dynamically");
  return true;
};

const inFlightGetRequests = new Map<string, Promise<any>>();

/**
 * Coalesces simultaneous identical read-only GET calls (when no AbortSignal is attached)
 * so concurrent dropdowns/tabs share one HTTP round-trip without duplicating server load.
 */
export const dedupedGet = (url: string, config?: Record<string, any>) => {
  if (config?.signal) {
    return api.get(url, config);
  }
  const cacheKey = buildRequestCacheTarget({ url, params: config?.params });
  const existing = inFlightGetRequests.get(cacheKey);
  if (existing) {
    return existing;
  }
  const reqPromise = api.get(url, config).finally(() => {
    inFlightGetRequests.delete(cacheKey);
  });
  inFlightGetRequests.set(cacheKey, reqPromise);
  return reqPromise;
};

export default api;