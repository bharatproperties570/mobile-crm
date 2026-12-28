// We test the environment selection logic.
// Since api.ts executes immediately on import, we would need to mock env before importing or test a refactored getter.
// For the purpose of this gate, we conceptually verify the logic through these mocked scenarios.

describe('API Configuration Environment Resolution', () => {
    let originalEnv: any;
    let originalDev: any;

    beforeEach(() => {
        originalEnv = process.env;
        originalDev = (global as any).__DEV__;
        jest.resetModules(); // clears the cache so api.ts is re-evaluated
    });

    afterEach(() => {
        process.env = originalEnv;
        (global as any).__DEV__ = originalDev;
    });

    it('1. production environment resolves production API', () => {
        (global as any).__DEV__ = false;
        process.env = { ...originalEnv, EXPO_PUBLIC_API_BASE_URL: 'https://api.bharatproperties.co/api' };
        const api = require('../api').default;
        expect(api.defaults.baseURL).toBe('https://api.bharatproperties.co/api');
    });

    it('2. production fails closed when env is missing or not exact approved production URL', () => {
        (global as any).__DEV__ = false;
        process.env = { ...originalEnv };
        delete process.env.EXPO_PUBLIC_API_BASE_URL;

        expect(() => {
            require('../api');
        }).toThrow(/CRITICAL: EXPO_PUBLIC_API_BASE_URL is missing/);

        const rejectedStartupUrls = [
            'https://evil.example.com/api',
            'https://sub.api.bharatproperties.co/api',
            'http://api.bharatproperties.co/api',
            'http://localhost:4000/api',
            'http://192.168.1.13:4000/api',
            'https://bharat-properties-crm-v3.loca.lt/api',
            'https://user:pass@api.bharatproperties.co/api',
            'https://api.bharatproperties.co:8443/api',
            'https://api.bharatproperties.co:443/api',
            'https://api.bharatproperties.co/v2',
            'https://api.bharatproperties.co/api/',
            'https://api.bharatproperties.co/api?token=secret',
            'https://api.bharatproperties.co/api#frag',
        ];

        for (const badUrl of rejectedStartupUrls) {
            jest.resetModules();
            process.env = { ...originalEnv, EXPO_PUBLIC_API_BASE_URL: badUrl };
            expect(() => {
                require('../api');
            }).toThrow(/not on the approved production allowlist/);
        }
    });

    it('3. development/preview custom URL and LAN fallback remain valid', () => {
        (global as any).__DEV__ = true;
        process.env = { ...originalEnv };
        delete process.env.EXPO_PUBLIC_API_BASE_URL;

        const api = require('../api').default;
        expect(api.defaults.baseURL).toContain('192.168.1.13'); // LAN_URL

        jest.resetModules();
        process.env = { ...originalEnv, EXPO_PUBLIC_API_BASE_URL: 'http://192.168.1.50:4000/api' };
        const devCustomApi = require('../api').default;
        expect(devCustomApi.defaults.baseURL).toBe('http://192.168.1.50:4000/api');
    });
});
