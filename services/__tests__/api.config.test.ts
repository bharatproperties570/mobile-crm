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

    it('2. production does not resolve LAN_URL (fails closed when env is missing)', () => {
        (global as any).__DEV__ = false;
        process.env = { ...originalEnv };
        delete process.env.EXPO_PUBLIC_API_BASE_URL;
        
        expect(() => {
            require('../api');
        }).toThrow(/CRITICAL: EXPO_PUBLIC_API_BASE_URL is missing/);
    });

    it('4. preview/development behavior remains valid', () => {
        (global as any).__DEV__ = true;
        process.env = { ...originalEnv };
        delete process.env.EXPO_PUBLIC_API_BASE_URL;
        
        const api = require('../api').default;
        expect(api.defaults.baseURL).toContain('192.168.1.13'); // LAN_URL
    });
});
