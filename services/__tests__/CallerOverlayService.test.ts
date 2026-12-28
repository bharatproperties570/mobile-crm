import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import CallerOverlayService, { CALLER_OVERLAY_PREF_KEY } from '../CallerOverlayService';
import { storage } from '../storage';

jest.mock('../api', () => ({
    __esModule: true,
    default: {
        defaults: { baseURL: 'https://api.bharatproperties.co/api/' },
    },
}));

jest.mock('../storage', () => ({
    storage: {
        getItem: jest.fn(),
    },
}));

describe('CallerOverlayService — Native Android Overlay Bridge & Credential Hygiene (Phase 4)', () => {
    const originalOs = Platform.OS;

    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        delete (NativeModules as any).CallerOverlayModule;
        (Platform as any).OS = 'android';
    });

    afterAll(() => {
        (Platform as any).OS = originalOs;
    });

    it('degrades gracefully when CallerOverlayModule is unavailable (Expo Go / Web / iOS)', async () => {
        const res = await CallerOverlayService.setOverlayEnabled(true);
        expect(res).toEqual({ enabled: true, nativeAvailable: false, needsPermission: false });
        expect(await AsyncStorage.getItem(CALLER_OVERLAY_PREF_KEY)).toBe('true');

        const status = await CallerOverlayService.getStatus();
        expect(status.nativeAvailable).toBe(false);
        expect(status.enabled).toBe(true);
    });

    it('requests Android draw-over-apps permission when missing and syncs token/url when granted', async () => {
        const mockMod = {
            isOverlaySupported: jest.fn().mockResolvedValue(true),
            canDrawOverlays: jest.fn().mockResolvedValueOnce(false),
            requestOverlayPermission: jest.fn().mockResolvedValue(false),
            setOverlayConfig: jest.fn().mockResolvedValue(true),
            clearOverlayConfig: jest.fn().mockResolvedValue(true),
            dismissOverlay: jest.fn().mockResolvedValue(true),
            showPreviewOverlay: jest.fn().mockResolvedValue(true),
        };
        (NativeModules as any).CallerOverlayModule = mockMod;
        (storage.getItem as jest.Mock).mockResolvedValue('jwt-token-123');

        // Permission missing -> opens Android settings instead of enabling
        const step1 = await CallerOverlayService.setOverlayEnabled(true);
        expect(step1).toEqual({ enabled: true, nativeAvailable: true, needsPermission: true });
        expect(mockMod.requestOverlayPermission).toHaveBeenCalledTimes(1);
        expect(mockMod.setOverlayConfig).not.toHaveBeenCalled();

        // Permission granted -> syncs trimmed base URL and Bearer token cleanly
        mockMod.canDrawOverlays.mockResolvedValue(true);
        const synced = await CallerOverlayService.syncOverlayConfig();
        expect(synced).toBe(true);
        expect(mockMod.setOverlayConfig).toHaveBeenCalledWith(
            true,
            'https://api.bharatproperties.co/api',
            'jwt-token-123'
        );

        // Logout / clear wipes native SharedPreferences credentials
        await CallerOverlayService.clearOverlayCredentials();
        expect(mockMod.clearOverlayConfig).toHaveBeenCalledTimes(1);
    });
});
