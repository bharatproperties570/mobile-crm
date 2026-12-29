import { Platform } from "react-native";

export type HapticKind = "light" | "medium" | "heavy" | "success" | "warning" | "selection";

/**
 * Triggers native tactile feedback asynchronously without blocking the UI/JS thread.
 * Safe no-op on Web, Jest, or devices without haptic engines.
 */
export function triggerHaptic(kind: HapticKind = "light"): void {
    if (Platform.OS === "web") return;
    try {
        const Haptics = require("expo-haptics");
        if (!Haptics) return;
        if (kind === "selection" && typeof Haptics.selectionAsync === "function") {
            void Haptics.selectionAsync().catch(() => {});
            return;
        }
        if ((kind === "success" || kind === "warning") && typeof Haptics.notificationAsync === "function") {
            const typeMap = Haptics.NotificationFeedbackType || {};
            const feedbackType = kind === "success" ? typeMap.Success : typeMap.Warning;
            if (feedbackType !== undefined) {
                void Haptics.notificationAsync(feedbackType).catch(() => {});
                return;
            }
        }
        if (typeof Haptics.impactAsync === "function") {
            const styleMap = Haptics.ImpactFeedbackStyle || {};
            const style =
                kind === "heavy"
                    ? styleMap.Heavy
                    : kind === "medium"
                    ? styleMap.Medium
                    : styleMap.Light;
            if (style !== undefined) {
                void Haptics.impactAsync(style).catch(() => {});
            }
        }
    } catch {
        // Ignore missing native module or simulator unsupported errors
    }
}
