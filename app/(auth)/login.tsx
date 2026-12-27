import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    ActivityIndicator, KeyboardAvoidingView, Platform, Alert, ScrollView,
    Dimensions, Image
} from "react-native";
import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import api from "@/services/api";

const logoImg = require("../../assets/images/crm-logo.png");

const { width, height } = Dimensions.get("window");

export default function LoginScreen() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const { login } = useAuth();

    const handleLogin = async () => {
        if (!email.trim() || !password.trim()) {
            Alert.alert("Required", "Please provide email and password.");
            return;
        }
        setLoading(true);
        try {
            const response = await api.post("/auth/login", { email, password });
            const token = response.data?.token || response.data?.accessToken;
            const refreshToken = response.data?.refreshToken;
            if (token) {
                await login(token, refreshToken, response.data?.user);
                // AuthContext handles redirection to (tabs)
            } else {
                Alert.alert("Security Check", "We couldn't verify those credentials. Please try again.");
            }
        } catch (error: any) {
            console.warn("Login attempt failed:", error?.response?.status || "NETWORK_ERROR");
            const message =
                error?.response?.data?.message ||
                error?.message ||
                "Ensure your server is reachable and try again.";
            Alert.alert("Authentication Failed", message);
        } finally {
            setLoading(false);
        }
    };

    const handleForgotPassword = async () => {
        const cleanEmail = email.trim();
        if (!cleanEmail) {
            Alert.alert("Reset Password", "Enter your corporate email above first, then tap Forgot password.");
            return;
        }
        try {
            setLoading(true);
            await api.post("/auth/forgot-password", { email: cleanEmail });
            Alert.alert("Reset Link Sent", "If an account exists for that email, reset instructions have been sent.");
        } catch (error: any) {
            const msg = error?.response?.data?.message || "Unable to send password reset email right now.";
            Alert.alert("Reset Password", msg);
        } finally {
            setLoading(false);
        }
    };

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
            <ScrollView 
                contentContainerStyle={styles.scroll} 
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                {/* Top Section / Branding */}
                <View style={styles.headerSection}>
                    <View style={styles.logoContainer}>
                        <Image 
                            source={logoImg} 
                            style={styles.logo} 
                            resizeMode="contain"
                        />
                    </View>
                    <Text style={styles.brandName}>Bharat Properties</Text>
                    <Text style={styles.brandSlogan}>Mobile Sales Command Center</Text>
                </View>

                {/* Login Card */}
                <View style={styles.authCard}>
                    <Text style={styles.welcomeText}>Welcome Back</Text>
                    <Text style={styles.loginInstruction}>Sign in to access your dashboard</Text>

                    <View style={styles.inputGroup}>
                        <Text style={styles.inputLabel}>Corporate Email</Text>
                        <View style={styles.inputWrapper}>
                            <Ionicons name="mail-outline" size={20} color="#94A3B8" style={styles.inputIcon} />
                            <TextInput
                                style={styles.textInput}
                                placeholder="name@bharatproperties.com"
                                placeholderTextColor="#94A3B8"
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                keyboardType="email-address"
                                editable={!loading}
                            />
                        </View>
                    </View>

                    <View style={styles.inputGroup}>
                        <Text style={styles.inputLabel}>Security Password</Text>
                        <View style={styles.inputWrapper}>
                            <Ionicons name="lock-closed-outline" size={20} color="#94A3B8" style={styles.inputIcon} />
                            <TextInput
                                style={styles.textInput}
                                placeholder="Your Secure Password"
                                placeholderTextColor="#94A3B8"
                                value={password}
                                onChangeText={setPassword}
                                secureTextEntry
                                editable={!loading}
                            />
                        </View>
                    </View>

                    <TouchableOpacity 
                        style={styles.forgotPassword}
                        onPress={handleForgotPassword}
                        disabled={loading}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.forgotText}>Forgot password?</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.primaryButton, loading && styles.buttonDisabled]}
                        onPress={handleLogin}
                        disabled={loading}
                        activeOpacity={0.8}
                    >
                        {loading ? (
                            <ActivityIndicator color="#fff" />
                        ) : (
                            <View style={styles.buttonContent}>
                                <Text style={styles.buttonLabel}>Authenticate</Text>
                                <Ionicons name="arrow-forward" size={20} color="#fff" />
                            </View>
                        )}
                    </TouchableOpacity>
                </View>

                {/* System Info */}
                <View style={styles.systemFooter}>
                    <Text style={styles.versionTag}>BP-CRM Mobile Version 2.0</Text>
                    <Text style={styles.securitySeal}>
                        <Ionicons name="shield-checkmark" size={14} color="#CBD5E1" /> Secure Encrypted Connection
                    </Text>
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: { 
        flex: 1, 
        backgroundColor: "#121212" 
    },
    scroll: { 
        flexGrow: 1, 
        justifyContent: "space-between",
        paddingBottom: 40 
    },
    headerSection: {
        backgroundColor: "#121212",
        height: height * 0.35,
        justifyContent: "center",
        alignItems: "center",
        borderBottomLeftRadius: 60,
        borderBottomRightRadius: 60,
        paddingBottom: 40,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.25,
        shadowRadius: 15,
        elevation: 10,
    },
    logoContainer: {
        width: 118,
        height: 118,
        borderRadius: 26,
        backgroundColor: "#FFFFFF",
        padding: 14,
        justifyContent: "center",
        alignItems: "center",
        marginBottom: 18,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
        elevation: 6,
    },
    logo: {
        width: "100%",
        height: "100%"
    },
    brandName: {
        fontSize: 28,
        fontWeight: "900",
        color: "#fff",
        letterSpacing: -1
    },
    brandSlogan: {
        fontSize: 14,
        color: "rgba(255, 255, 255, 0.7)",
        marginTop: 6,
        fontWeight: "500"
    },
    authCard: {
        backgroundColor: "#181818",
        borderRadius: 32,
        marginHorizontal: 20,
        marginTop: -60,
        padding: 30,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.3,
        shadowRadius: 30,
        elevation: 10,
        borderWidth: 1,
        borderColor: '#282828'
    },
    welcomeText: {
        fontSize: 24,
        fontWeight: "800",
        color: "#FFFFFF",
        textAlign: "left"
    },
    loginInstruction: {
        fontSize: 14,
        color: "#64748B",
        marginBottom: 35,
        marginTop: 4
    },
    inputGroup: {
        marginBottom: 20
    },
    inputLabel: {
        fontSize: 12,
        fontWeight: "700",
        color: "#B3B3B3",
        textTransform: "uppercase",
        letterSpacing: 1,
        marginBottom: 8,
        marginLeft: 4
    },
    inputWrapper: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "#282828",
        borderRadius: 15,
        paddingHorizontal: 15,
        borderWidth: 1,
        borderColor: "#333333"
    },
    inputIcon: {
        marginRight: 10
    },
    textInput: {
        flex: 1,
        paddingVertical: 15,
        fontSize: 16,
        color: "#FFFFFF",
        fontWeight: "600"
    },
    forgotPassword: {
        alignSelf: "flex-end",
        marginBottom: 30
    },
    forgotText: {
        fontSize: 13,
        color: "#B3B3B3",
        fontWeight: "700"
    },
    primaryButton: {
        backgroundColor: "#2563EB",
        borderRadius: 16,
        paddingVertical: 18,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: "#2563EB",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
    },
    buttonDisabled: {
        opacity: 0.7,
        backgroundColor: "#94A3B8"
    },
    buttonContent: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10
    },
    buttonLabel: {
        color: "#fff",
        fontSize: 17,
        fontWeight: "800"
    },
    systemFooter: {
        alignItems: "center",
        marginTop: 40
    },
    versionTag: {
        fontSize: 12,
        color: "#94A3B8",
        fontWeight: "600"
    },
    securitySeal: {
        fontSize: 11,
        color: "#CBD5E1",
        marginTop: 8,
        fontWeight: "500",
        flexDirection: "row",
        alignItems: "center"
    }
});
