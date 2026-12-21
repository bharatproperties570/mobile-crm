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

  it('blocks dynamic LAN/localhost/tunnel baseURL switching in production (!__DEV__)', () => {
    (global as any).__DEV__ = false;
    const { default: api, setApiBaseUrl } = require('../api');

    expect(setApiBaseUrl('http://192.168.1.13:4000/api')).toBe(false);
    expect(setApiBaseUrl('http://localhost:4000/api')).toBe(false);
    expect(setApiBaseUrl('https://bharat-properties-crm-v3.loca.lt/api')).toBe(false);
    expect(api.defaults.baseURL).toBe('https://api.bharatproperties.co/api');

    expect(setApiBaseUrl('https://api.bharatproperties.co/api')).toBe(true);
  });
});
