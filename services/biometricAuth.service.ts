import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { storage } from "@/services/storage";

export const BIOMETRIC_PREF_KEY = "@pref_biometrics";
export const BIOMETRIC_LOCK_GRACE_MS = 15_000;

export interface BiometricCapability {
    supported: boolean;
    hardwareAvailable: boolean;
    enrolled: boolean;
    label: string;
    reason?: string;
}

export interface BiometricPromptResult {
    success: boolean;
    error?: string;
}

type PrefListener = (enabled: boolean) => void;
const listeners = new Set<PrefListener>();

let cachedLocalAuth: any | null | undefined = undefined;
function getLocalAuthentication(): any | null {
    if (Platform.OS === "web") return null;
    if (cachedLocalAuth !== undefined) return cachedLocalAuth;
    try {
        // Optional runtime require so Web, Expo Go, or Jest environments never crash
        cachedLocalAuth = require("expo-local-authentication");
    } catch {
        cachedLocalAuth = null;
    }
    return cachedLocalAuth;
}

export function subscribeBiometricPreference(listener: PrefListener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function notifyPreferenceChange(enabled: boolean) {
    listeners.forEach((listener) => {
        try {
            listener(enabled);
        } catch {
            // Isolate listener errors
        }
    });
}

export async function getBiometricCapability(): Promise<BiometricCapability> {
    if (Platform.OS === "web") {
        return {
            supported: false,
            hardwareAvailable: false,
            enrolled: false,
            label: "Biometric Lock",
            reason: "Biometric unlock is only supported on iOS and Android devices.",
        };
    }

    const LocalAuth = getLocalAuthentication();
    if (!LocalAuth?.hasHardwareAsync) {
        return {
            supported: false,
            hardwareAvailable: false,
            enrolled: false,
            label: "Biometric Lock",
            reason: "Biometric native module is not available in this build.",
        };
    }

    try {
        const hardwareAvailable = Boolean(await LocalAuth.hasHardwareAsync());
        if (!hardwareAvailable) {
            return {
                supported: false,
                hardwareAvailable: false,
                enrolled: false,
                label: "Biometric Lock",
                reason: "This device does not have biometric hardware.",
            };
        }

        const enrolled = Boolean(await LocalAuth.isEnrolledAsync());
        let label = "Biometrics";
        try {
            const types: number[] = (await LocalAuth.supportedAuthenticationTypesAsync?.()) || [];
            const AuthType = LocalAuth.AuthenticationType || {};
            if (Platform.OS === "ios" && types.includes(AuthType.FACIAL_RECOGNITION ?? 2)) {
                label = "Face ID";
            } else if (types.includes(AuthType.FINGERPRINT ?? 1)) {
                label = Platform.OS === "ios" ? "Touch ID" : "Fingerprint";
            } else if (types.includes(AuthType.FACIAL_RECOGNITION ?? 2)) {
                label = "Face Unlock";
            }
        } catch {
            // Keep default label
        }

        return {
            supported: enrolled,
            hardwareAvailable: true,
            enrolled,
            label,
            reason: enrolled
                ? undefined
                : `No ${label.toLowerCase()} is enrolled in device Settings.`,
        };
    } catch {
        return {
            supported: false,
            hardwareAvailable: false,
            enrolled: false,
            label: "Biometric Lock",
            reason: "Unable to query biometric availability on this device.",
        };
    }
}

export async function authenticateWithBiometrics(
    promptMessage = "Unlock Bharat Properties CRM"
): Promise<BiometricPromptResult> {
    const LocalAuth = getLocalAuthentication();
    if (!LocalAuth?.authenticateAsync) {
        return { success: false, error: "Biometric authentication is unavailable on this platform." };
    }

    try {
        const res = await LocalAuth.authenticateAsync({
            promptMessage,
            cancelLabel: "Cancel",
            fallbackLabel: "Use Device Passcode",
            disableDeviceFallback: false,
        });
        if (res?.success) {
            return { success: true };
        }
        return {
            success: false,
            error: res?.error === "user_cancel" ? "Verification cancelled." : "Biometric verification failed.",
        };
    } catch (err: any) {
        return {
            success: false,
            error: err?.message || "Biometric verification error.",
        };
    }
}

export async function getBiometricPreference(): Promise<boolean> {
    try {
        const secureVal = await storage.getItem(BIOMETRIC_PREF_KEY).catch(() => null);
        if (secureVal === "true") return true;
        if (secureVal === "false") return false;
        const asyncVal = await AsyncStorage.getItem(BIOMETRIC_PREF_KEY).catch(() => null);
        return asyncVal === "true";
    } catch {
        return false;
    }
}

export async function setBiometricPreference(enabled: boolean): Promise<void> {
    const str = enabled ? "true" : "false";
    await Promise.allSettled([
        storage.setItem(BIOMETRIC_PREF_KEY, str),
        AsyncStorage.setItem(BIOMETRIC_PREF_KEY, str),
    ]);
    notifyPreferenceChange(enabled);
}

export async function clearBiometricPreference(): Promise<void> {
    await Promise.allSettled([
        storage.deleteItem(BIOMETRIC_PREF_KEY),
        AsyncStorage.removeItem(BIOMETRIC_PREF_KEY),
    ]);
    notifyPreferenceChange(false);
}
