import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import api from './api';
import { storage } from './storage';

export const CALLER_OVERLAY_PREF_KEY = '@pref_caller_overlay_enabled';

interface NativeCallerOverlayModule {
    isOverlaySupported?: () => Promise<boolean>;
    canDrawOverlays?: () => Promise<boolean>;
    requestOverlayPermission?: () => Promise<boolean>;
    setOverlayConfig?: (enabled: boolean, apiBaseUrl: string, authToken: string) => Promise<boolean>;
    clearOverlayConfig?: () => Promise<boolean>;
    showPreviewOverlay?: (
        name: string,
        phone: string,
        entityType: string,
        subtitle: string,
        budget: string,
        entityId: string
    ) => Promise<boolean>;
    dismissOverlay?: () => Promise<boolean>;
}

function getNativeModule(): NativeCallerOverlayModule | null {
    if (Platform.OS !== 'android') return null;
    const mod = (NativeModules as any)?.CallerOverlayModule;
    return mod || null;
}

export interface OverlayStatusSnapshot {
    nativeAvailable: boolean;
    supported: boolean;
    permissionGranted: boolean;
    enabled: boolean;
}

class CallerOverlayService {
    async isEnabledPreference(): Promise<boolean> {
        const val = await AsyncStorage.getItem(CALLER_OVERLAY_PREF_KEY).catch(() => null);
        return val === 'true';
    }

    async getStatus(): Promise<OverlayStatusSnapshot> {
        const mod = getNativeModule();
        const enabled = await this.isEnabledPreference();
        if (!mod) {
            return {
                nativeAvailable: false,
                supported: false,
                permissionGranted: false,
                enabled,
            };
        }

        try {
            const [supported, permissionGranted] = await Promise.all([
                mod.isOverlaySupported ? mod.isOverlaySupported() : Promise.resolve(true),
                mod.canDrawOverlays ? mod.canDrawOverlays() : Promise.resolve(false),
            ]);
            return {
                nativeAvailable: true,
                supported: Boolean(supported),
                permissionGranted: Boolean(permissionGranted),
                enabled,
            };
        } catch {
            return {
                nativeAvailable: true,
                supported: false,
                permissionGranted: false,
                enabled,
            };
        }
    }

    async syncOverlayConfig(): Promise<boolean> {
        const mod = getNativeModule();
        if (!mod?.setOverlayConfig) return false;

        try {
            const enabled = await this.isEnabledPreference();
            if (!enabled) {
                await mod.setOverlayConfig(false, '', '');
                return false;
            }

            const [token, canDraw] = await Promise.all([
                storage.getItem('authToken').catch(() => null),
                mod.canDrawOverlays ? mod.canDrawOverlays() : Promise.resolve(false),
            ]);

            if (!token || !canDraw) {
                await mod.setOverlayConfig(false, '', '');
                return false;
            }

            const baseUrl = String(api?.defaults?.baseURL || '').replace(/\/+$/, '');
            if (!baseUrl) return false;

            await mod.setOverlayConfig(true, baseUrl, token);
            return true;
        } catch {
            return false;
        }
    }

    async clearOverlayCredentials(): Promise<void> {
        const mod = getNativeModule();
        if (!mod?.clearOverlayConfig) return;
        try {
            await mod.clearOverlayConfig();
        } catch {
            // Non-blocking cleanup
        }
    }

    async setOverlayEnabled(enabled: boolean): Promise<{
        enabled: boolean;
        nativeAvailable: boolean;
        needsPermission: boolean;
    }> {
        await AsyncStorage.setItem(CALLER_OVERLAY_PREF_KEY, String(enabled)).catch(() => {});

        const mod = getNativeModule();
        if (!mod) {
            return { enabled, nativeAvailable: false, needsPermission: false };
        }

        if (!enabled) {
            await mod.setOverlayConfig?.(false, '', '').catch(() => {});
            await mod.dismissOverlay?.().catch(() => {});
            return { enabled: false, nativeAvailable: true, needsPermission: false };
        }

        const hasPerm = mod.canDrawOverlays ? await mod.canDrawOverlays() : false;
        if (!hasPerm) {
            await mod.requestOverlayPermission?.().catch(() => {});
            return { enabled: true, nativeAvailable: true, needsPermission: true };
        }

        await this.syncOverlayConfig();
        return { enabled: true, nativeAvailable: true, needsPermission: false };
    }

    async showPreview(): Promise<boolean> {
        const mod = getNativeModule();
        if (!mod?.showPreviewOverlay) return false;
        const canDraw = mod.canDrawOverlays ? await mod.canDrawOverlays() : false;
        if (!canDraw) {
            await mod.requestOverlayPermission?.().catch(() => {});
            return false;
        }
        return Boolean(
            await mod.showPreviewOverlay(
                'Rohan Verma',
                '+91 9876543210',
                'Deal',
                'Sector 82 Green Homes · E-31',
                '₹1.25 Cr',
                'preview-demo'
            )
        );
    }
}

export default new CallerOverlayService();
