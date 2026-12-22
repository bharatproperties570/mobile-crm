import axios from "axios";
import { Platform } from "react-native";
import { storage } from "./storage";
import axiosRetry from "axios-retry";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { recordEvent, reportError, sanitizeUrlPath, trackApiMetric } from "./observability.service";

// ============================================================
// API BASE URL CONFIGURATION
// On Web: localhost (same machine as backend)
// On Native (Expo Go on phone): use the Mac's LAN IP
// The env var EXPO_PUBLIC_API_BASE_URL can override this.
// ============================================================
const MACHINE_IP = "192.168.1.13";
const BACKEND_PORT = "4000";

const WEB_URL = `http://localhost:${BACKEND_PORT}/api`;
export const PROD_URL = "https://api.bharatproperties.co/api";
export const TUNNEL_URL = "https://bharat-properties-crm-v3.loca.lt/api";
const LAN_URL = `http://${MACHINE_IP}:${BACKEND_PORT}/api`;

const PROD_ORIGIN = "https://api.bharatproperties.co";
const PROD_BASE_PATH = "/api";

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

if (__DEV__) {
  console.log(`[API] Configuration Initialized:`);
  console.log(`- Platform: ${Platform.OS}`);
  console.log(`- Base URL: ${BASE_URL}`);
  if (NATIVE_URL === TUNNEL_URL) console.warn(`[API] ⚠️ Using unstable LocalTunnel fallback.`);
}

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 120000,
  maxRedirects: !__DEV__ ? 0 : 5,
  headers: {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Bypass-Tunnel-Reminder": "true",
  },
});

// Safe Retry Predicate: never retry auth loops, binary uploads, or non-idempotent POST/PATCH without X-Idempotency-Key
export const shouldRetryRequest = (error: any): boolean => {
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
    try {
      const token = await storage.getItem("authToken");
      if (token) {
        config.headers = config.headers || ({} as any);
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (_) { }
    if (__DEV__) {
      console.log(`[API] ${config.method?.toUpperCase()} ${sanitizeUrlPath(config.url)}`);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// --- Silent Token Refresh Implementation ---
let isRefreshing = false;
let refreshSubscribers: ((token: string | null, error?: any) => void)[] = [];

const subscribeTokenRefresh = (cb: (token: string | null, error?: any) => void) => {
  refreshSubscribers.push(cb);
};

const onRefreshed = (token: string) => {
  refreshSubscribers.map((cb) => cb(token));
  refreshSubscribers = [];
};

let on401Callback: (() => void) | null = null;

export const set401Callback = (callback: () => void) => {
  on401Callback = callback;
};


// --- Response Interceptor: Offline Caching & Handle 401 ---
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

    // Cache successful GET requests for offline fallback
    if (response.config.method?.toUpperCase() === 'GET' && response.data) {
      try {
        const cacheKey = `@offline_cache_${response.config.url}`;
        await AsyncStorage.setItem(cacheKey, JSON.stringify(response.data));
      } catch (err) {
        console.warn(`[API] Failed to cache data for ${sanitizeUrlPath(response.config.url)}`);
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

    // Offline Fallback for GET Requests
    if ((isNetworkError || isTimeout) && error.config?.method?.toUpperCase() === 'GET') {
      try {
        const cacheKey = `@offline_cache_${error.config.url}`;
        const cachedPayload = await AsyncStorage.getItem(cacheKey);
        if (cachedPayload) {
          console.log(`[API] 📴 Network failure. Attempting to serve offline cache for ${sanitizeUrlPath(error.config.url)}`);
          
          let parsedData = null;
          try {
            parsedData = JSON.parse(cachedPayload);
          } catch (e) {
            console.error(`[API] Corrupted cache detected for ${sanitizeUrlPath(error.config.url)}. Clearing entry.`);
            await AsyncStorage.removeItem(cacheKey);
          }

          if (parsedData) {
            return Promise.resolve({
              data: parsedData,
              status: 200,
              statusText: 'OK (Offline Cache)',
              headers: {},
              config: error.config,
              isOfflineVal: true
            });
          }
        }
      } catch (err) {
        console.warn(`[API] Cache retrieval failed for ${sanitizeUrlPath(error.config.url)}`);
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

      // 1. If the refresh or logout call itself returns 401, force logout cleanly
      if (url.includes('/auth/refresh') || url.includes('/auth/logout')) {
        recordEvent('warn', 'auth', 'Refresh or logout returned 401; clearing session');
        await storage.deleteItem("authToken");
        await storage.deleteItem("refreshToken");
        if (on401Callback) on401Callback();
        return Promise.reject(error);
      }

      // 2. Queue simultaneous requests while refreshing
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          subscribeTokenRefresh((newToken, err) => {
            if (err) return reject(err);
            error.config.headers.Authorization = `Bearer ${newToken}`;
            resolve(api(error.config));
          });
        });
      }

      // 3. Start refresh process
      error.config._retry = true;
      isRefreshing = true;

      try {
        const savedRefreshToken = await storage.getItem('refreshToken');
        if (!savedRefreshToken) {
          // Explicitly handle standard session expiry without a scary error
          console.warn('[API] Session expired (No refresh token). Redirecting to login.');
          throw new Error('SESSION_EXPIRED');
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
          maxRedirects: !__DEV__ ? 0 : 5,
          headers: { 
            "Content-Type": "application/json",
            "Bypass-Tunnel-Reminder": "true"
          }
        });

        if (res.data?.success && res.data?.token) {
          const newToken = res.data.token;
          const newRefreshToken = res.data.refreshToken;
          
          await storage.setItem('authToken', newToken);
          if (newRefreshToken) await storage.setItem('refreshToken', newRefreshToken);
          
          isRefreshing = false;
          onRefreshed(newToken);

          error.config.headers.Authorization = `Bearer ${newToken}`;
          return api(error.config);
        } else {
          throw new Error('INVALID_REFRESH_RESPONSE');
        }
      } catch (refreshErr: any) {
        isRefreshing = false;
        
        // Reject all queued promises so they don't hang forever
        refreshSubscribers.map((cb) => cb(null, refreshErr));
        refreshSubscribers = [];
        
        const status = refreshErr.response?.status;
        const isExpired = refreshErr.message === 'SESSION_EXPIRED' || 
                         refreshErr.message.includes('expired') || 
                         status === 403 || 
                         status === 401;

        if (isExpired) {
            console.warn('[API] Silent refresh skipped: Session is invalid or expired.');
        } else {
            console.warn(`[API] Refresh request failed (${status || 'NET_ERROR'}):`, refreshErr.message);
        }
        
        // Final fallback: real logout
        const isPublicRoute = url.includes('/public/') || url.includes('/health') || url.includes('/sms-gateway/status');
        if (!isPublicRoute) {
          await storage.deleteItem("authToken");
          await storage.deleteItem("refreshToken");
          if (on401Callback) on401Callback();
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

export default api;