/**
 * Enterprise Observability & Redacted Diagnostics Service (M13)
 * - Bounded in-memory event ring buffer (no sensitive payload persistence)
 * - Strict redaction for tokens, AWS signatures, signed URLs, passwords, and PII
 * - Safe API latency/error telemetry and fatal crash capture
 */

export type ObservabilitySeverity = 'info' | 'warn' | 'error' | 'fatal';
export type ObservabilityCategory =
  | 'api'
  | 'auth'
  | 'ai'
  | 'offline'
  | 'crash'
  | 'perf'
  | 'telephony'
  | 'ui';

export interface ObservabilityEvent {
  id: string;
  timestamp: string;
  severity: ObservabilitySeverity;
  category: ObservabilityCategory;
  message: string;
  context?: Record<string, unknown>;
}

export interface ApiMetricRecord {
  method: string;
  path: string;
  status?: number;
  durationMs: number;
  ok: boolean;
  offlineCache?: boolean;
  errorCode?: string;
  timestamp: string;
}

const MAX_EVENTS = 120;
const MAX_API_METRICS = 120;
const SLOW_API_THRESHOLD_MS = 2500;
const MIN_TELEMETRY_FLUSH_INTERVAL_MS = 30_000;

const SENSITIVE_KEY_PATTERN =
  /(token|authorization|password|secret|signedurl|presigned|aws|credential|cookie|apikey|api_key|mobile|phone|email|pan|aadhaar)/i;

const eventBuffer: ObservabilityEvent[] = [];
const apiMetricBuffer: ApiMetricRecord[] = [];
let pendingRumQueue: Array<{ name: string; value: number; rating: 'good' | 'needs-improvement' | 'poor'; detail?: string }> = [];
let eventCounter = 0;
let telemetryEndpointUrl = '';
let lastTelemetryFlushAt = 0;

/**
 * Strip signed URL query params, Bearer tokens, and query secret tokens from URLs/strings.
 */
export function redactSensitiveText(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let result = input;
  // Redact Bearer tokens
  result = result.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
  // Redact MongoDB SRV / credential URIs and HTTP(S) embedded URL credentials
  result = result.replace(/mongodb(\+srv)?:\/\/[^/\s]+/gi, 'mongodb$1://[REDACTED]');
  result = result.replace(/([a-zA-Z][a-zA-Z\d+\-.]*:\/\/)[^/\s@]+@/g, '$1[REDACTED]@');
  // Redact AWS presigned / token query parameters
  result = result.replace(
    /([?&])(X-Amz-[^=]+|AWSAccessKeyId|Signature|Expires|token|refreshToken|accessToken|authToken|key|apiKey|password)=([^&\s]+)/gi,
    '$1$2=[REDACTED]'
  );
  // Redact Indian mobile numbers (with or without +91 prefix) & email addresses in free text logs
  result = result.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  result = result.replace(/(^|[^\d])(?:\+?91[-.\s]?)?[6-9]\d{9}(?=\D|$)/g, '$1[REDACTED_PHONE]');
  return result;
}

/**
 * Recursively sanitize an arbitrary context object before logging or storing diagnostics.
 */
export function sanitizeContext(
  value: unknown,
  depth = 0
): Record<string, unknown> | unknown {
  if (depth > 3) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveText(value.message || 'Unknown error'),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeContext(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeContext(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Remove query string parameters before recording endpoint telemetry so signed URLs or tokens
 * in query strings can never be stored.
 */
export function sanitizeUrlPath(url?: string): string {
  if (!url) return '/';
  const [pathOnly] = String(url).split(/[?#]/);
  return redactSensitiveText(pathOnly || '/');
}

function pushEvent(event: ObservabilityEvent) {
  eventBuffer.push(event);
  if (eventBuffer.length > MAX_EVENTS) {
    eventBuffer.splice(0, eventBuffer.length - MAX_EVENTS);
  }
}

export function recordEvent(
  severity: ObservabilitySeverity,
  category: ObservabilityCategory,
  message: string,
  context?: Record<string, unknown>
): ObservabilityEvent {
  eventCounter += 1;
  const safeMessage = redactSensitiveText(message);
  const safeContext = context
    ? (sanitizeContext(context) as Record<string, unknown>)
    : undefined;

  const entry: ObservabilityEvent = {
    id: `evt_${Date.now()}_${eventCounter}`,
    timestamp: new Date().toISOString(),
    severity,
    category,
    message: safeMessage,
    ...(safeContext ? { context: safeContext } : {}),
  };

  pushEvent(entry);

  if (severity === 'error' || severity === 'fatal') {
    console.warn(`[OBS:${category.toUpperCase()}] ${safeMessage}`, safeContext || '');
  }

  return entry;
}

export function reportError(
  category: ObservabilityCategory,
  error: unknown,
  context?: Record<string, unknown>
): ObservabilityEvent {
  const errObj =
    error instanceof Error
      ? error
      : new Error(typeof error === 'string' ? error : 'Unknown error');
  return recordEvent('error', category, errObj.message || 'Unhandled error', {
    ...context,
    errorName: errObj.name,
  });
}

export function trackApiMetric(record: Omit<ApiMetricRecord, 'timestamp' | 'path'> & { url?: string }) {
  const entry: ApiMetricRecord = {
    method: (record.method || 'GET').toUpperCase(),
    path: sanitizeUrlPath(record.url),
    status: record.status,
    durationMs: Math.max(0, Math.round(record.durationMs || 0)),
    ok: Boolean(record.ok),
    ...(record.offlineCache ? { offlineCache: true } : {}),
    ...(record.errorCode ? { errorCode: redactSensitiveText(record.errorCode) } : {}),
    timestamp: new Date().toISOString(),
  };

  apiMetricBuffer.push(entry);
  if (apiMetricBuffer.length > MAX_API_METRICS) {
    apiMetricBuffer.splice(0, apiMetricBuffer.length - MAX_API_METRICS);
  }

  if (entry.durationMs >= 3000) {
    recordEvent('warn', 'perf', `Slow API response (${entry.durationMs}ms)`, {
      method: entry.method,
      path: entry.path,
      status: entry.status,
    });
  }

  if (entry.durationMs >= SLOW_API_THRESHOLD_MS && !entry.path.includes('telemetry/vitals')) {
    const cleanDetailPath = entry.path.replace(/\/[0-9a-f]{24}(?=\/|$)/gi, '/:id');
    pendingRumQueue.push({
      name: 'API_SLOW',
      value: entry.durationMs,
      rating: entry.durationMs >= 4000 ? 'poor' : 'needs-improvement',
      detail: `${entry.method} ${cleanDetailPath} (${entry.status || 0})`.slice(0, 80),
    });
    if (pendingRumQueue.length > 20) {
      pendingRumQueue = pendingRumQueue.slice(-20);
    }
    if (telemetryEndpointUrl && !process.env.JEST_WORKER_ID) {
      void flushMobileTelemetry(telemetryEndpointUrl);
    }
  }
}

export function registerTelemetryEndpoint(endpointUrl: string) {
  telemetryEndpointUrl = endpointUrl || '';
}

export async function flushMobileTelemetry(
  endpointUrl: string = telemetryEndpointUrl,
  options: { force?: boolean; platform?: string } = {}
): Promise<boolean> {
  if (!endpointUrl || pendingRumQueue.length === 0) return false;
  if (process.env.JEST_WORKER_ID && !options.force) return false;

  const now = Date.now();
  if (!options.force && now - lastTelemetryFlushAt < MIN_TELEMETRY_FLUSH_INTERVAL_MS) {
    return false;
  }

  const fetchFn = typeof globalThis.fetch === 'function' ? globalThis.fetch : null;
  if (!fetchFn) return false;

  lastTelemetryFlushAt = now;
  const metricsBatch = pendingRumQueue.splice(0, 20);

  try {
    await fetchFn(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        route: 'mobile-app',
        connection: options.platform || 'mobile',
        metrics: metricsBatch,
      }),
    });
    return true;
  } catch {
    return false;
  }
}

export function getObservabilitySnapshot() {
  const totalApi = apiMetricBuffer.length;
  const failedApi = apiMetricBuffer.filter((m) => !m.ok).length;
  const avgDurationMs =
    totalApi > 0
      ? Math.round(apiMetricBuffer.reduce((acc, m) => acc + m.durationMs, 0) / totalApi)
      : 0;

  return {
    events: [...eventBuffer],
    apiMetrics: [...apiMetricBuffer],
    summary: {
      totalEvents: eventBuffer.length,
      errorEvents: eventBuffer.filter((e) => e.severity === 'error' || e.severity === 'fatal').length,
      totalApiCalls: totalApi,
      failedApiCalls: failedApi,
      avgApiDurationMs: avgDurationMs,
    },
  };
}

export function clearObservabilityBuffers() {
  eventBuffer.length = 0;
  apiMetricBuffer.length = 0;
  pendingRumQueue = [];
  lastTelemetryFlushAt = 0;
}
