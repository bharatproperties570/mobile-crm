describe('API Networking, Retry Policy & Fail-Closed Runtime Guards (M3)', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let originalDev: any;

  beforeEach(() => {
    originalEnv = process.env;
    originalDev = (global as any).__DEV__;
    jest.resetModules();
    process.env = {
      ...originalEnv,
      EXPO_PUBLIC_API_BASE_URL: 'https://api.bharatproperties.co/api',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    (global as any).__DEV__ = originalDev;
  });

  it('retries GET requests on transient 503/network errors but never 4xx', () => {
    (global as any).__DEV__ = false;
    const { shouldRetryRequest } = require('../api');

    expect(
      shouldRetryRequest({
        config: { method: 'get', url: '/leads' },
        response: { status: 503 },
      })
    ).toBe(true);

    expect(
      shouldRetryRequest({
        config: { method: 'get', url: '/leads' },
        request: {},
      })
    ).toBe(true);

    expect(
      shouldRetryRequest({
        config: { method: 'get', url: '/leads' },
        response: { status: 404 },
      })
    ).toBe(false);
  });

  it('blocks non-idempotent POST retries unless X-Idempotency-Key is present', () => {
    (global as any).__DEV__ = false;
    const { shouldRetryRequest } = require('../api');

    expect(
      shouldRetryRequest({
        config: { method: 'post', url: '/activities', headers: {} },
        code: 'ECONNABORTED',
      })
    ).toBe(false);

    expect(
      shouldRetryRequest({
        config: {
          method: 'post',
          url: '/activities',
          headers: { 'X-Idempotency-Key': 'idem-123' },
        },
        code: 'ECONNABORTED',
      })
    ).toBe(true);
  });

  it('never retries auth loop endpoints or binary file uploads', () => {
    (global as any).__DEV__ = false;
    const { shouldRetryRequest } = require('../api');

    expect(
      shouldRetryRequest({
        config: { method: 'post', url: '/auth/refresh', headers: { 'X-Idempotency-Key': 'k1' } },
        response: { status: 502 },
      })
    ).toBe(false);

    expect(
      shouldRetryRequest({
        config: { method: 'post', url: '/upload', headers: { 'X-Idempotency-Key': 'k2' } },
        response: { status: 503 },
      })
    ).toBe(false);

    expect(
      shouldRetryRequest({
        config: {
          method: 'post',
          url: '/documents/doc-1/content',
          headers: { 'X-Idempotency-Key': 'k3' },
        },
        code: 'ECONNABORTED',
      })
    ).toBe(false);
  });

  it('enforces exact production API allowlist in setApiBaseUrl while keeping dev overrides functional', () => {
    (global as any).__DEV__ = false;
    const { default: api, setApiBaseUrl } = require('../api');

    const invalidProdTargets = [
      'http://192.168.1.13:4000/api',
      'http://localhost:4000/api',
      'https://localhost/api',
      'https://127.0.0.1/api',
      'https://bharat-properties-crm-v3.loca.lt/api',
      'https://evil.example.com/api',
      'https://api.bharatproperties.co.evil.com/api',
      'http://api.bharatproperties.co/api',
      'https://user:pass@api.bharatproperties.co/api',
      'https://token@api.bharatproperties.co/api',
      'https://api.bharatproperties.co:8443/api',
      'https://api.bharatproperties.co:443/api',
      'https://api.bharatproperties.co/v2',
      'https://api.bharatproperties.co/api/',
      'https://api.bharatproperties.co/api?redirect=https://evil.com',
      'https://api.bharatproperties.co/api#fragment',
      'https://evil.com\\@api.bharatproperties.co/api',
    ];

    for (const target of invalidProdTargets) {
      expect(setApiBaseUrl(target)).toBe(false);
      expect(api.defaults.baseURL).toBe('https://api.bharatproperties.co/api');
    }

    expect(setApiBaseUrl('https://api.bharatproperties.co/api')).toBe(true);
    expect(api.defaults.baseURL).toBe('https://api.bharatproperties.co/api');

    // Development custom URL switching remains functional
    (global as any).__DEV__ = true;
    expect(setApiBaseUrl('http://192.168.1.99:4000/api')).toBe(true);
    expect(api.defaults.baseURL).toBe('http://192.168.1.99:4000/api');
    expect(setApiBaseUrl('http://user:pass@192.168.1.99:4000/api')).toBe(false);
  });

  it('prevents authenticated production requests from being redirected or sent to any untrusted host', async () => {
    (global as any).__DEV__ = false;
    const { storage } = require('../storage');
    await storage.setItem('authToken', 'sensitive-jwt-token');

    const { default: api } = require('../api');
    const mockAdapter = jest.fn(async (config: any) => ({
      data: { ok: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));
    api.defaults.adapter = mockAdapter;

    // 1. Untrusted absolute URL passed directly to axios
    await expect(api.get('https://evil.example.com/steal')).rejects.toThrow(
      /Blocked unapproved API request target/
    );
    // 2. Protocol-relative URL redirect attempt
    await expect(api.get('//evil.example.com/api/leads')).rejects.toThrow(
      /Blocked unapproved API request target/
    );
    // 3. Path traversal outside /api base path
    await expect(api.get('../other-service/secret')).rejects.toThrow(
      /Blocked unapproved API request target/
    );
    // 4. Per-request baseURL override attempt
    await expect(
      api.get('/leads', { baseURL: 'https://attacker.example.com/api' })
    ).rejects.toThrow(/Blocked unapproved API request target/);
    // 5. Embedded credentials in request URL
    await expect(
      api.get('https://user:pass@api.bharatproperties.co/api/leads')
    ).rejects.toThrow(/Blocked unapproved API request target/);

    expect(mockAdapter).not.toHaveBeenCalled();

    // Legitimate request attaches Bearer token and sets maxRedirects: 0 in production
    const res = await api.get('/leads');
    expect(res.status).toBe(200);
    expect(mockAdapter).toHaveBeenCalledTimes(1);
    const sentCfg = mockAdapter.mock.calls[0][0];
    expect(sentCfg.baseURL).toBe('https://api.bharatproperties.co/api');
    expect(sentCfg.maxRedirects).toBe(0);
    expect(sentCfg.headers.Authorization).toBe('Bearer sensitive-jwt-token');

    const { getObservabilitySnapshot } = require('../observability.service');
    const telemetry = JSON.stringify(getObservabilitySnapshot());
    expect(telemetry).not.toContain('sensitive-jwt-token');
    expect(telemetry).not.toContain('user:pass');
  });
});
