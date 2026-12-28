import React from "react";
import { Stack } from "expo-router";
import {
    View,
    Text,
    StyleSheet,
    LogBox,
    TouchableOpacity,
    Platform,
} from "react-native";
import { APP_MAX_WIDTH, useResponsiveLayout } from "../utils/responsive";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { UserProvider } from "../context/UserContext";
import { ProjectProvider } from "../context/ProjectContext";
import { ThemeProvider } from "../context/ThemeContext";
import { LookupProvider } from "../context/LookupContext";
import { DepartmentProvider } from "../context/DepartmentContext";
import { CallTrackingProvider } from "../context/CallTrackingContext";
import { NotificationProvider } from "../context/NotificationContext";
import * as SplashScreen from "expo-splash-screen";
import { useCallMonitor } from "../utils/CallMonitor";
import { OfflineSyncProvider } from "../hooks/useOfflineSync";
import { reportError } from "../services/observability.service";
import { useFonts } from "expo-font";
import { Ionicons } from "@expo/vector-icons";
import Toast from "react-native-toast-message";
import BiometricLockGate from "../components/auth/BiometricLockGate";

// ── Prevent native splash from auto-hiding ──────────────────────────────────
SplashScreen.preventAutoHideAsync().catch(() => {});

LogBox.ignoreLogs(['ViewPropTypes will be removed', 'ColorPropType will be removed']);

function ErrorFallback({ error, reset }: { error: Error; reset: () => void }) {
    return (
        <View style={styles.errorContainer}>
            <Ionicons name="alert-circle" size={64} color="#EF4444" />
            <Text style={styles.errorTitle}>System Initialization Failure</Text>
            <Text style={styles.errorText}>{error.message}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={reset}>
                <Text style={styles.retryText}>Restart Command Center</Text>
            </TouchableOpacity>
        </View>
    );
}

class ErrorBoundary extends React.Component<
    { children: React.ReactNode },
    { hasError: boolean; error: any }
> {
    constructor(props: any) {
        super(props);
        this.state = { hasError: false, error: null };
    }
    static getDerivedStateFromError(error: any) {
        return { hasError: true, error };
    }
    componentDidCatch(error: any, errorInfo: any) {
        reportError('crash', error, { boundary: 'RootErrorBoundary', hasComponentStack: Boolean(errorInfo?.componentStack) });
        SplashScreen.hideAsync().catch(() => {});
    }
    render() {
        if (this.state.hasError) {
            return <ErrorFallback error={this.state.error} reset={() => this.setState({ hasError: false })} />;
        }
        return this.props.children;
    }
}

function NavigatorContent({ fontsReady }: { fontsReady: boolean }) {
    useCallMonitor();
    const { loading: authLoading } = useAuth();
    const [authTimeoutReached, setAuthTimeoutReached] = React.useState(false);

    React.useEffect(() => {
        const timer = setTimeout(() => setAuthTimeoutReached(true), 3000);
        return () => clearTimeout(timer);
    }, []);

    React.useEffect(() => {
        if (fontsReady && (!authLoading || authTimeoutReached)) {
            SplashScreen.hideAsync().catch(() => {});
        }
    }, [fontsReady, authLoading, authTimeoutReached]);

    return (
        <Stack
            screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: "#121212" },
                animation: Platform.OS === "android" ? "fade" : "default",
                animationDuration: 150,
            }}
        >
            <Stack.Screen name="index" />
            <Stack.Screen name="(auth)/login" options={{ animation: 'fade' }} />
            <Stack.Screen name="(tabs)" />
        </Stack>
    );
}

function RootContent({ fontsReady }: { fontsReady: boolean }) {
    return (
        <AuthProvider>
            <OfflineSyncProvider>
                <NotificationProvider>
                    <UserProvider>
                        <ProjectProvider>
                            <ThemeProvider>
                                <LookupProvider>
                                    <DepartmentProvider>
                                        <CallTrackingProvider>
                                            <NavigatorContent fontsReady={fontsReady} />
                                            <BiometricLockGate />
                                        </CallTrackingProvider>
                                    </DepartmentProvider>
                                </LookupProvider>
                            </ThemeProvider>
                        </ProjectProvider>
                    </UserProvider>
                </NotificationProvider>
            </OfflineSyncProvider>
        </AuthProvider>
    );
}

export default function RootLayout() {
    const [fontsLoaded, fontError] = useFonts({
        ...Ionicons.font,
    });

    // ---- Global error handler – guarantee splash hides on any uncaught error ----
    React.useEffect(() => {
      if (global && typeof (global as any).ErrorUtils !== 'undefined') {
        const ErrorUtils = (global as any).ErrorUtils;
        const previousHandler = ErrorUtils.getGlobalHandler?.();
        ErrorUtils.setGlobalHandler((error: any, isFatal: boolean) => {
          reportError('crash', error, { globalHandler: true, isFatal: Boolean(isFatal) });
          SplashScreen.hideAsync().catch(() => {});
          if (previousHandler) previousHandler(error, isFatal);
        });
      }
    }, []);

    // ---- New: max‑timeout fallback so splash never hangs forever ----
    const [splashTimedOut, setSplashTimedOut] = React.useState(false);
    React.useEffect(() => {
        const timer = setTimeout(() => setSplashTimedOut(true), 2000); // 2 s max
        return () => clearTimeout(timer);
    }, []);

    // Log any font loading problem (useful for production debugging)
    React.useEffect(() => {
        if (fontError) {
            console.error('[RootLayout] Font load error:', fontError);
        }
    }, [fontError]);

    const readyToHide = Boolean(fontsLoaded || fontError || splashTimedOut);

    const { isWideViewport } = useResponsiveLayout();

    // If nothing is ready yet, keep the splash on screen (blank view underneath)
    if (!readyToHide) {
        return <View style={{ flex: 1, backgroundColor: "#121212" }} />;
    }

    return (
        <View style={[styles.outerBackdrop, isWideViewport && styles.outerBackdropWide]}>
            <View style={[styles.root, isWideViewport && styles.rootWide]}>
                <StatusBar style="light" />
                <ErrorBoundary>
                    <SafeAreaProvider style={styles.flex}>
                        <GestureHandlerRootView style={styles.flex}>
                            <RootContent fontsReady={readyToHide} />
                        </GestureHandlerRootView>
                    </SafeAreaProvider>
                </ErrorBoundary>
                <Toast />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    outerBackdrop: {
        flex: 1,
        backgroundColor: "#121212",
    },
    outerBackdropWide: {
        backgroundColor: "#0B1120",
    },
    root: {
        flex: 1,
        width: "100%",
        backgroundColor: "#121212",
    },
    rootWide: {
        maxWidth: APP_MAX_WIDTH,
        alignSelf: "center",
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderColor: "rgba(148, 163, 184, 0.16)",
        overflow: "hidden",
    },
    flex: {
        flex: 1,
    },
    errorContainer: {
        flex: 1,
        backgroundColor: "#121212",
        justifyContent: "center",
        alignItems: "center",
        padding: 30,
    },
    errorTitle: {
        fontSize: 22,
        fontWeight: "900",
        color: "#FFFFFF",
        marginTop: 20,
        textAlign: "center",
    },
    errorText: {
        fontSize: 15,
        color: "#94A3B8",
        textAlign: "center",
        marginTop: 12,
        lineHeight: 22,
    },
    retryButton: {
        marginTop: 30,
        backgroundColor: "#1DB954",
        paddingHorizontal: 25,
        paddingVertical: 14,
        borderRadius: 12,
    },
    retryText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 16,
    },
});
