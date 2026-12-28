import React, { useMemo, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TextInput,
    TouchableOpacity,
    Alert,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
} from "react-native";
import { useRouter, useNavigation } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import api from "@/services/api";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormSectionHeader, useFormTheme } from "@/components/form/FormPrimitives";

interface PasswordRuleCheck {
    key: string;
    label: string;
    passed: boolean;
}

export function evaluatePasswordRules(password: string): {
    checks: PasswordRuleCheck[];
    score: number;
    allPassed: boolean;
    strengthLabel: string;
    strengthColor: string;
} {
    const checks: PasswordRuleCheck[] = [
        { key: "len", label: "At least 8 characters", passed: password.length >= 8 && password.length <= 128 },
        { key: "upper", label: "One uppercase letter (A-Z)", passed: /[A-Z]/.test(password) },
        { key: "lower", label: "One lowercase letter (a-z)", passed: /[a-z]/.test(password) },
        { key: "num", label: "One number (0-9)", passed: /[0-9]/.test(password) },
        { key: "spec", label: "One special character (!@#$...)", passed: /[^A-Za-z0-9]/.test(password) },
    ];
    const score = checks.filter((c) => c.passed).length;
    const allPassed = score === checks.length;
    const strengthLabel =
        !password
            ? "Enter new password"
            : score <= 2
            ? "Weak"
            : score <= 4
            ? "Good"
            : "Strong";
    const strengthColor =
        !password
            ? "#94A3B8"
            : score <= 2
            ? "#EF4444"
            : score <= 4
            ? "#F59E0B"
            : "#10B981";
    return { checks, score, allPassed, strengthLabel, strengthColor };
}

export default function ChangePasswordScreen() {
    const router = useRouter();
    const navigation = useNavigation();
    const auth = useAuth() as any;
    const { user, updateSessionTokens } = auth;
    const ft = useFormTheme();

    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");

    const [showCurrent, setShowCurrent] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const [submitting, setSubmitting] = useState(false);
    const [sendingReset, setSendingReset] = useState(false);
    const [errorText, setErrorText] = useState<string | null>(null);

    const policy = useMemo(() => evaluatePasswordRules(newPassword), [newPassword]);
    const passwordsMatch = Boolean(newPassword && confirmPassword && newPassword === confirmPassword);
    const differsFromCurrent = Boolean(newPassword && currentPassword !== newPassword);

    const handleBack = () => {
        if (navigation.canGoBack()) router.back();
        else router.replace("/settings");
    };

    const handleSubmit = async () => {
        setErrorText(null);
        if (!currentPassword.trim()) {
            setErrorText("Please enter your current password.");
            return;
        }
        if (!policy.allPassed) {
            setErrorText("New password does not meet all security requirements.");
            return;
        }
        if (!differsFromCurrent) {
            setErrorText("New password must be different from your current password.");
            return;
        }
        if (!passwordsMatch) {
            setErrorText("New password and confirm password do not match.");
            return;
        }

        setSubmitting(true);
        try {
            const res = await api.post("/auth/change-password", {
                currentPassword,
                newPassword,
            });
            const data = res?.data;
            if (!data?.success) {
                throw new Error(data?.message || "Failed to update password.");
            }
            if (data?.token && typeof updateSessionTokens === "function") {
                await updateSessionTokens(data.token, data.refreshToken);
            }
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");

            Alert.alert(
                "Password Updated",
                "Your account password has been changed securely.",
                [{ text: "OK", onPress: handleBack }]
            );
        } catch (err: any) {
            const msg =
                err?.response?.data?.message ||
                err?.response?.data?.error ||
                err?.message ||
                "Unable to change password right now.";
            setErrorText(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleSendForgotEmail = async () => {
        const email = user?.email;
        if (!email) {
            Alert.alert("Email Missing", "No registered email found on this account.");
            return;
        }
        setSendingReset(true);
        try {
            await api.post("/auth/forgot-password", { email });
            Alert.alert("Reset Link Sent", `Password reset instructions sent to ${email}.`);
        } catch (err: any) {
            Alert.alert(
                "Reset Failed",
                err?.response?.data?.message || "Unable to send password reset email right now."
            );
        } finally {
            setSendingReset(false);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Change Password"
                subtitle="Enterprise Credential Security"
                badgeLabel="SECURITY"
                onBack={handleBack}
            />

            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <ScrollView
                    style={styles.flex}
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                        <FormSectionHeader
                            title="Account Identity"
                            icon="shield-checkmark-outline"
                            color={ft.accentBlueSolid}
                        />
                        <View style={styles.identityRow}>
                            <View style={[styles.avatarBadge, { backgroundColor: ft.accentSoft }]}>
                                <Ionicons name="person-outline" size={18} color={ft.accentBlueSolid} />
                            </View>
                            <View style={styles.flex}>
                                <Text style={[styles.identityName, { color: ft.primaryText }]}>
                                    {user?.fullName || user?.name || "CRM Member"}
                                </Text>
                                <Text style={[styles.identityEmail, { color: ft.mutedText }]}>
                                    {user?.email || "Authenticated session"}
                                </Text>
                            </View>
                        </View>
                    </View>

                    <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                        <FormSectionHeader
                            title="Update Credentials"
                            icon="key-outline"
                            color="#F59E0B"
                        />

                        {errorText ? (
                            <View style={styles.errorBanner}>
                                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                                <Text style={styles.errorBannerText}>{errorText}</Text>
                            </View>
                        ) : null}

                        <Text style={[styles.label, { color: ft.secondaryText }]}>Current Password</Text>
                        <View style={[styles.inputBox, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]}>
                            <TextInput
                                style={[styles.input, { color: ft.primaryText }]}
                                value={currentPassword}
                                onChangeText={setCurrentPassword}
                                placeholder="Enter current password"
                                placeholderTextColor={ft.mutedText}
                                secureTextEntry={!showCurrent}
                                autoCapitalize="none"
                                autoCorrect={false}
                                accessibilityLabel="Current password"
                            />
                            <TouchableOpacity
                                onPress={() => setShowCurrent((v) => !v)}
                                style={styles.eyeBtn}
                                accessibilityLabel="Toggle current password visibility"
                            >
                                <Ionicons
                                    name={showCurrent ? "eye-off-outline" : "eye-outline"}
                                    size={19}
                                    color={ft.mutedText}
                                />
                            </TouchableOpacity>
                        </View>

                        <Text style={[styles.label, { color: ft.secondaryText }]}>New Password</Text>
                        <View style={[styles.inputBox, { backgroundColor: ft.inputBg, borderColor: ft.cardBorder }]}>
                            <TextInput
                                style={[styles.input, { color: ft.primaryText }]}
                                value={newPassword}
                                onChangeText={setNewPassword}
                                placeholder="Create strong password"
                                placeholderTextColor={ft.mutedText}
                                secureTextEntry={!showNew}
                                autoCapitalize="none"
                                autoCorrect={false}
                                accessibilityLabel="New password"
                            />
                            <TouchableOpacity
                                onPress={() => setShowNew((v) => !v)}
                                style={styles.eyeBtn}
                                accessibilityLabel="Toggle new password visibility"
                            >
                                <Ionicons
                                    name={showNew ? "eye-off-outline" : "eye-outline"}
                                    size={19}
                                    color={ft.mutedText}
                                />
                            </TouchableOpacity>
                        </View>

                        {/* Strength bar */}
                        <View style={styles.strengthRow}>
                            <View style={[styles.strengthTrack, { backgroundColor: ft.cardBorder }]}>
                                <View
                                    style={[
                                        styles.strengthFill,
                                        {
                                            width: `${(policy.score / 5) * 100}%`,
                                            backgroundColor: policy.strengthColor,
                                        },
                                    ]}
                                />
                            </View>
                            <Text style={[styles.strengthLabel, { color: policy.strengthColor }]}>
                                {policy.strengthLabel}
                            </Text>
                        </View>

                        <View style={[styles.checklistBox, { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                            {policy.checks.map((rule) => (
                                <View key={rule.key} style={styles.ruleRow}>
                                    <Ionicons
                                        name={rule.passed ? "checkmark-circle" : "ellipse-outline"}
                                        size={15}
                                        color={rule.passed ? "#10B981" : ft.mutedText}
                                    />
                                    <Text
                                        style={[
                                            styles.ruleText,
                                            { color: rule.passed ? ft.primaryText : ft.mutedText },
                                        ]}
                                    >
                                        {rule.label}
                                    </Text>
                                </View>
                            ))}
                        </View>

                        <Text style={[styles.label, { color: ft.secondaryText }]}>Confirm New Password</Text>
                        <View
                            style={[
                                styles.inputBox,
                                {
                                    backgroundColor: ft.inputBg,
                                    borderColor: confirmPassword
                                        ? passwordsMatch
                                            ? "#10B981"
                                            : "#EF4444"
                                        : ft.cardBorder,
                                },
                            ]}
                        >
                            <TextInput
                                style={[styles.input, { color: ft.primaryText }]}
                                value={confirmPassword}
                                onChangeText={setConfirmPassword}
                                placeholder="Re-enter new password"
                                placeholderTextColor={ft.mutedText}
                                secureTextEntry={!showConfirm}
                                autoCapitalize="none"
                                autoCorrect={false}
                                accessibilityLabel="Confirm new password"
                            />
                            <TouchableOpacity
                                onPress={() => setShowConfirm((v) => !v)}
                                style={styles.eyeBtn}
                                accessibilityLabel="Toggle confirm password visibility"
                            >
                                <Ionicons
                                    name={showConfirm ? "eye-off-outline" : "eye-outline"}
                                    size={19}
                                    color={ft.mutedText}
                                />
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                            style={[
                                styles.submitBtn,
                                {
                                    backgroundColor:
                                        submitting || !currentPassword || !policy.allPassed || !passwordsMatch
                                            ? ft.accentBlueSolid + "66"
                                            : ft.accentBlueSolid,
                                },
                            ]}
                            onPress={handleSubmit}
                            disabled={submitting}
                            accessibilityRole="button"
                            accessibilityLabel="Update Password"
                        >
                            {submitting ? (
                                <ActivityIndicator color="#FFFFFF" />
                            ) : (
                                <>
                                    <Ionicons name="shield-checkmark-outline" size={18} color="#FFFFFF" />
                                    <Text style={styles.submitBtnText}>Update Password</Text>
                                </>
                            )}
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.forgotLink}
                            onPress={handleSendForgotEmail}
                            disabled={sendingReset}
                        >
                            <Text style={[styles.forgotLinkText, { color: ft.accentBlueSolid }]}>
                                {sendingReset
                                    ? "Sending reset link..."
                                    : "Forgot current password? Send email reset link"}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    flex: { flex: 1 },
    scrollContent: {
        padding: 16,
        paddingBottom: 60,
        gap: 14,
    },
    card: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 16,
    },
    identityRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginTop: 4,
    },
    avatarBadge: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    identityName: { fontSize: 15, fontWeight: "700" },
    identityEmail: { fontSize: 12.5, marginTop: 2 },
    errorBanner: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: "#FEF2F2",
        borderColor: "#FCA5A5",
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        marginBottom: 12,
    },
    errorBannerText: {
        flex: 1,
        fontSize: 12.5,
        color: "#B91C1C",
        fontWeight: "600",
    },
    label: {
        fontSize: 12,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.4,
        marginBottom: 6,
        marginTop: 10,
    },
    inputBox: {
        flexDirection: "row",
        alignItems: "center",
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 46,
    },
    input: {
        flex: 1,
        fontSize: 14.5,
        fontWeight: "500",
    },
    eyeBtn: {
        padding: 6,
    },
    strengthRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        marginTop: 10,
    },
    strengthTrack: {
        flex: 1,
        height: 6,
        borderRadius: 3,
        overflow: "hidden",
    },
    strengthFill: {
        height: "100%",
        borderRadius: 3,
    },
    strengthLabel: {
        fontSize: 11.5,
        fontWeight: "800",
        minWidth: 64,
        textAlign: "right",
    },
    checklistBox: {
        marginTop: 10,
        borderRadius: 12,
        borderWidth: 1,
        padding: 12,
        gap: 6,
    },
    ruleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    ruleText: {
        fontSize: 12,
        fontWeight: "600",
    },
    submitBtn: {
        marginTop: 18,
        height: 48,
        borderRadius: 12,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
    },
    submitBtnText: {
        color: "#FFFFFF",
        fontSize: 15,
        fontWeight: "700",
    },
    forgotLink: {
        marginTop: 14,
        alignItems: "center",
        paddingVertical: 6,
    },
    forgotLinkText: {
        fontSize: 12.5,
        fontWeight: "700",
    },
});
