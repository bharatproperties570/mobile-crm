import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    AppState,
    AppStateStatus,
    ActivityIndicator,
    Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import {
    authenticateWithBiometrics,
    BIOMETRIC_LOCK_GRACE_MS,
    getBiometricCapability,
    getBiometricPreference,
    subscribeBiometricPreference,
    BiometricCapability,
} from "@/services/biometricAuth.service";

export default function BiometricLockGate() {
    const auth = useAuth() as any;
    const { isAuthenticated, user, logout, loading: authLoading } = auth;
    const themeCtx = useTheme() as any;
    const accents = resolveThemeAccents(themeCtx);

    const [enabled, setEnabled] = useState(false);
    const [locked, setLocked] = useState(false);
    const [unlocking, setUnlocking] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [capability, setCapability] = useState<BiometricCapability>({
        supported: false,
        hardwareAvailable: false,
        enrolled: false,
        label: "Biometrics",
    });

    const isPromptingRef = useRef(false);
    const backgroundedAtRef = useRef<number | null>(null);
    const prevAuthRef = useRef<boolean | null>(null);
    const appStateRef = useRef<AppStateStatus>(AppState.currentState || "active");

    const attemptUnlock = useCallback(async () => {
        if (isPromptingRef.current) return;
        isPromptingRef.current = true;
        setUnlocking(true);
        setErrorMsg(null);
        try {
            const label = capability.label || "Biometrics";
            const res = await authenticateWithBiometrics(`Unlock Bharat Properties CRM with ${label}`);
            if (res.success) {
                setLocked(false);
                setErrorMsg(null);
                backgroundedAtRef.current = null;
            } else {
                setErrorMsg(res.error || "Verification failed. Please try again.");
            }
        } finally {
            setUnlocking(false);
            // Delay clearing slightly so Android BiometricPrompt focus transitions don't re-trigger lock
            setTimeout(() => {
                isPromptingRef.current = false;
            }, 600);
        }
    }, [capability.label]);

    // Sync preference & capability on mount and auth changes
    useEffect(() => {
        if (Platform.OS === "web") return;
        let cancelled = false;

        Promise.all([getBiometricPreference(), getBiometricCapability()])
            .then(([prefEnabled, cap]) => {
                if (cancelled) return;
                setCapability(cap);
                const active = Boolean(prefEnabled && cap.supported);
                setEnabled(active);

                // Cold start with pre-existing authenticated session
                if (
                    prevAuthRef.current === null &&
                    !authLoading &&
                    isAuthenticated &&
                    active
                ) {
                    setLocked(true);
                }
            })
            .catch(() => {});

        const unsub = subscribeBiometricPreference(async (nextEnabled) => {
            if (cancelled) return;
            if (!nextEnabled) {
                setEnabled(false);
                setLocked(false);
                return;
            }
            const cap = await getBiometricCapability();
            if (!cancelled) {
                setCapability(cap);
                setEnabled(Boolean(nextEnabled && cap.supported));
            }
        });

        return () => {
            cancelled = true;
            unsub();
        };
    }, [authLoading, isAuthenticated]);

    // Track auth transitions: never lock immediately after interactive login; clear on logout
    useEffect(() => {
        if (authLoading) return;
        if (!isAuthenticated) {
            setLocked(false);
            setErrorMsg(null);
            backgroundedAtRef.current = null;
            prevAuthRef.current = false;
            return;
        }
        // Restoring session from storage when prevAuthRef was null triggers cold-start lock above;
        // interactive login (false -> true) should NOT re-lock immediately.
        prevAuthRef.current = true;
    }, [authLoading, isAuthenticated]);

    // Automatically launch biometric prompt when locked
    useEffect(() => {
        if (locked && isAuthenticated && enabled && !isPromptingRef.current) {
            attemptUnlock();
        }
    }, [locked, isAuthenticated, enabled, attemptUnlock]);

    // Lock on AppState resume after grace period
    useEffect(() => {
        if (Platform.OS === "web") return;
        const sub = AppState.addEventListener?.("change", (nextState: AppStateStatus) => {
            const prevState = appStateRef.current;
            appStateRef.current = nextState;

            if (!isAuthenticated || !enabled) return;

            if (nextState === "background" || nextState === "inactive") {
                if (!isPromptingRef.current && backgroundedAtRef.current === null) {
                    backgroundedAtRef.current = Date.now();
                }
            } else if (nextState === "active" && prevState !== "active") {
                const bgAt = backgroundedAtRef.current;
                backgroundedAtRef.current = null;
                if (
                    bgAt !== null &&
                    Date.now() - bgAt >= BIOMETRIC_LOCK_GRACE_MS &&
                    !isPromptingRef.current
                ) {
                    setLocked(true);
                }
            }
        });

        return () => sub?.remove?.();
    }, [isAuthenticated, enabled]);

    if (!locked || !isAuthenticated || Platform.OS === "web") {
        return null;
    }

    const displayName = user?.fullName || user?.name || "Bharat Properties";
    const displayEmail = user?.email || "";

    return (
        <View
            style={[styles.overlay, { backgroundColor: accents.heroBg }]}
            accessibilityViewIsModal
            accessibilityLabel="Biometric lock screen"
        >
            <View style={[styles.glow, { backgroundColor: accents.heroGlow }]} pointerEvents="none" />

            <View style={styles.card}>
                <View style={[styles.shieldCircle, { backgroundColor: accents.primary + "24", borderColor: accents.primary + "55" }]}>
                    <Ionicons
                        name={capability.label === "Face ID" ? "scan-outline" : "finger-print"}
                        size={42}
                        color="#FFFFFF"
                    />
                </View>

                <Text style={styles.title}>Session Locked</Text>
                <Text style={styles.subtitle}>
                    Verify your {capability.label || "identity"} to access Bharat Properties CRM
                </Text>

                <View style={styles.userPill}>
                    <Ionicons name="person-circle-outline" size={18} color="#93C5FD" />
                    <View style={styles.userTextCol}>
                        <Text style={styles.userName} numberOfLines={1}>{displayName}</Text>
                        {displayEmail ? (
                            <Text style={styles.userEmail} numberOfLines={1}>{displayEmail}</Text>
                        ) : null}
                    </View>
                </View>

                {errorMsg ? (
                    <View style={styles.errorBox}>
                        <Ionicons name="alert-circle-outline" size={16} color="#FCA5A5" />
                        <Text style={styles.errorText}>{errorMsg}</Text>
                    </View>
                ) : null}

                <TouchableOpacity
                    style={[styles.unlockBtn, { backgroundColor: accents.primary }]}
                    onPress={attemptUnlock}
                    disabled={unlocking}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Unlock with ${capability.label}`}
                >
                    {unlocking ? (
                        <ActivityIndicator color="#FFFFFF" />
                    ) : (
                        <>
                            <Ionicons name="lock-open-outline" size={18} color="#FFFFFF" />
                            <Text style={styles.unlockText}>Unlock with {capability.label}</Text>
                        </>
                    )}
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.logoutLink}
                    onPress={() => logout?.()}
                    accessibilityRole="button"
                    accessibilityLabel="Sign out and use password"
                >
                    <Text style={styles.logoutLinkText}>Sign Out & Use Password</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    overlay: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 99999,
        elevation: 99999,
        justifyContent: "center",
        alignItems: "center",
        padding: 24,
    },
    glow: {
        position: "absolute",
        top: -120,
        right: -80,
        width: 320,
        height: 320,
        borderRadius: 160,
        opacity: 0.28,
    },
    card: {
        width: "100%",
        maxWidth: 380,
        alignItems: "center",
        backgroundColor: "rgba(15, 23, 42, 0.72)",
        borderRadius: 24,
        borderWidth: 1,
        borderColor: "rgba(148, 163, 184, 0.2)",
        padding: 26,
    },
    shieldCircle: {
        width: 82,
        height: 82,
        borderRadius: 41,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 18,
    },
    title: {
        color: "#FFFFFF",
        fontSize: 22,
        fontWeight: "800",
        marginBottom: 6,
    },
    subtitle: {
        color: "#CBD5E1",
        fontSize: 13.5,
        textAlign: "center",
        lineHeight: 19,
        marginBottom: 18,
    },
    userPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        backgroundColor: "rgba(255,255,255,0.07)",
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        width: "100%",
        marginBottom: 18,
    },
    userTextCol: {
        flex: 1,
    },
    userName: {
        color: "#F8FAFC",
        fontSize: 13.5,
        fontWeight: "700",
    },
    userEmail: {
        color: "#94A3B8",
        fontSize: 12,
        marginTop: 1,
    },
    errorBox: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: "rgba(239, 68, 68, 0.16)",
        borderColor: "rgba(248, 113, 113, 0.35)",
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        width: "100%",
        marginBottom: 14,
    },
    errorText: {
        flex: 1,
        color: "#FECACA",
        fontSize: 12.5,
        fontWeight: "600",
    },
    unlockBtn: {
        width: "100%",
        height: 48,
        borderRadius: 12,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
    },
    unlockText: {
        color: "#FFFFFF",
        fontSize: 15,
        fontWeight: "700",
    },
    logoutLink: {
        marginTop: 16,
        paddingVertical: 8,
        paddingHorizontal: 12,
    },
    logoutLinkText: {
        color: "#94A3B8",
        fontSize: 13,
        fontWeight: "600",
    },
});
