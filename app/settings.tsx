import React, { memo, useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Switch, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useNavigation, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { useFormTheme } from "@/components/form/FormPrimitives";

const SettingsItem = memo(({ icon, label, sublabel, onPress, rightElement, color = "#64748B" }: any) => {
    const { theme } = useTheme();
    return (
        <TouchableOpacity style={styles.item} onPress={onPress} activeOpacity={0.7}>
            <View style={[styles.iconBox, { backgroundColor: color + '15' }]}>
                <Ionicons name={icon} size={20} color={color} />
            </View>
            <View style={styles.itemContent}>
                <Text style={[styles.itemLabel, { color: theme.text }]}>{label}</Text>
                {sublabel && <Text style={[styles.itemSublabel, { color: theme.textLight }]}>{sublabel}</Text>}
            </View>
            {rightElement ? rightElement : <Ionicons name="chevron-forward" size={18} color={theme.borderStrong} />}
        </TouchableOpacity>
    );
});

const SectionHeader = memo(({ title }: { title: string }) => {
    const { theme, isDarkMode } = useTheme();
    return <Text style={[styles.sectionTitle, { color: theme.textLight }]}>{title}</Text>;
});

export default function SettingsScreen() {
    const navigation = useNavigation();
    const router = useRouter();
    const themeCtx = useTheme() as any;
    const { isDarkMode, toggleTheme, theme } = themeCtx;
    const palettes: any[] = themeCtx.palettes || [];
    const paletteId = themeCtx.paletteId || 'default';
    const activePalette = themeCtx.activePalette || palettes.find((p) => p.id === paletteId) || { id: 'default', name: 'Default', primary: '#2563EB' };
    const setPalette = themeCtx.setPalette || (() => {});
    const dayAutoThemeEnabled = Boolean(themeCtx.dayAutoThemeEnabled);
    const setDayAutoThemeEnabled = themeCtx.setDayAutoThemeEnabled || (() => {});
    const daySchedule: any[] = themeCtx.daySchedule || [];
    const todaySchedule = daySchedule.find((d) => d.isToday);
    const { user, logout, refreshSessionUser } = useAuth();
    const { simulateIncomingCall } = useCallTracking();
    const {
        isConnected,
        pendingCount,
        failedCount,
        conflictCount,
        isSyncing,
        migrationStatus,
        migrationError,
        capacityExceeded,
        syncNow,
        refreshQueueStats,
        clearConflicts,
    } = useOfflineSync();
    const [notifications, setNotifications] = useState(true);
    const [biometrics, setBiometrics] = useState(true);
    const [refreshingPerms, setRefreshingPerms] = useState(false);

    useEffect(() => {
        Promise.all([
            AsyncStorage.getItem('@pref_push_notifications').catch(() => null),
            AsyncStorage.getItem('@pref_biometrics').catch(() => null),
        ]).then(([notifPref, bioPref]) => {
            if (notifPref !== null) setNotifications(notifPref === 'true');
            if (bioPref !== null) setBiometrics(bioPref === 'true');
        });
    }, []);

    const handleToggleNotifications = (val: boolean) => {
        setNotifications(val);
        AsyncStorage.setItem('@pref_push_notifications', String(val)).catch(() => {});
    };

    const handleToggleBiometrics = (val: boolean) => {
        setBiometrics(val);
        AsyncStorage.setItem('@pref_biometrics', String(val)).catch(() => {});
    };

    const handleChangePassword = async () => {
        const email = user?.email;
        if (!email) {
            Alert.alert("Account Email Missing", "Unable to locate your registered email address.");
            return;
        }
        try {
            const { default: api } = await import('@/services/api');
            await api.post('/auth/forgot-password', { email });
            Alert.alert("Reset Link Sent", `Password reset instructions have been sent to ${email}.`);
        } catch (err: any) {
            Alert.alert("Reset Failed", err?.response?.data?.message || "Unable to send password reset email right now.");
        }
    };

    useFocusEffect(
        useCallback(() => {
            refreshQueueStats();
        }, [refreshQueueStats])
    );

    const handleSyncOfflineQueue = async () => {
        const result = await syncNow();
        if (!result) {
            Alert.alert(
                "Offline Queue",
                migrationError || "Unable to complete queue sync right now. Stored records remain preserved."
            );
            return;
        }
        Alert.alert(
            "Offline Queue Sync",
            `Synced: ${result.synced}\nConflicts: ${result.conflicts}\nFailed: ${result.failed}\nRemaining: ${result.remaining}`
        );
    };

    const handleClearConflicts = () => {
        Alert.alert(
            "Clear Conflict Records?",
            "This permanently removes locally stored conflict records from this device. Server-side resolution is not verified by this action.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Clear Conflicts",
                    style: "destructive",
                    onPress: () => {
                        clearConflicts().catch((err: any) => {
                            Alert.alert("Error", err?.message || "Unable to clear conflict records.");
                        });
                    },
                },
            ]
        );
    };

    const handleRefreshPermissions = async () => {
        setRefreshingPerms(true);
        try {
            const result = await refreshSessionUser();
            if (result?.success) {
                Alert.alert("Permissions Refreshed", "Role capabilities synced from server.");
            } else {
                Alert.alert(
                    "Refresh Failed",
                    result?.error || "Unable to refresh role permissions. Please try again."
                );
            }
        } catch {
            Alert.alert(
                "Refresh Failed",
                "Unable to refresh role permissions. Please try again."
            );
        } finally {
            setRefreshingPerms(false);
        }
    };

    const handleBack = () => {
        if (navigation.canGoBack()) {
            router.back();
        } else {
            router.replace("/(tabs)");
        }
    };

    const ft = useFormTheme();

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Settings"
                subtitle="Workspace Preferences & Security"
                badgeLabel="SYSTEM"
                onBack={handleBack}
            />

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
                <View style={[styles.profileSection, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={[styles.avatar, { backgroundColor: theme.primary || '#2563EB' }]}>
                        <Text style={styles.avatarText}>BP</Text>
                    </View>
                    <View style={styles.profileInfo}>
                        <Text style={[styles.profileName, { color: theme.text }]}>{user?.fullName || "Bharat Properties"}</Text>
                        <Text style={[styles.profileRole, { color: theme.textMuted }]}>{user?.role?.name || "CRM Member"}</Text>
                    </View>
                    <TouchableOpacity
                        style={[styles.editBtn, { backgroundColor: theme.border }]}
                        onPress={() => Alert.alert("Account Profile", `Name: ${user?.fullName || "Bharat Properties"}\nEmail: ${user?.email || "Not set"}\nRole: ${user?.role?.name || "CRM Member"}`)}
                    >
                        <Text style={[styles.editBtnText, { color: theme.tabActive || '#2563EB' }]}>View</Text>
                    </TouchableOpacity>
                </View>

                <SectionHeader title="App Preferences" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="notifications-outline"
                        label="Push Notifications"
                        sublabel="Critical alerts and lead updates"
                        color={theme.primary || '#2563EB'}
                        rightElement={<Switch value={notifications} onValueChange={handleToggleNotifications} trackColor={{ true: theme.primary || '#2563EB', false: theme.borderStrong }} />}
                    />
                    <SettingsItem
                        icon="moon-outline"
                        label="Dark Mode"
                        sublabel="System morphing theme"
                        color={isDarkMode ? "#E2E8F0" : "#1E293B"}
                        rightElement={<Switch value={isDarkMode} onValueChange={toggleTheme} trackColor={{ true: theme.primary || '#2563EB', false: theme.borderStrong }} />}
                        onPress={toggleTheme}
                    />
                    <SettingsItem
                        icon="calendar-outline"
                        label="Day-Wise Auto Theme"
                        sublabel={
                            dayAutoThemeEnabled
                                ? `Active · Today (${todaySchedule?.dayName || 'Auto'}): ${activePalette.name}`
                                : "Inactive · Auto switch color by day (Mon–Sun)"
                        }
                        color={theme.primary || '#2563EB'}
                        rightElement={
                            <Switch
                                value={dayAutoThemeEnabled}
                                onValueChange={setDayAutoThemeEnabled}
                                trackColor={{ true: theme.primary || '#2563EB', false: theme.borderStrong }}
                                accessibilityLabel="Toggle day-wise auto theme"
                            />
                        }
                        onPress={() => setDayAutoThemeEnabled(!dayAutoThemeEnabled)}
                    />
                    {daySchedule.length > 0 && (
                        <View
                            style={[
                                styles.dayScheduleBox,
                                {
                                    borderBottomColor: theme.border,
                                    backgroundColor: isDarkMode ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                },
                            ]}
                        >
                            <Text style={[styles.dayScheduleHint, { color: theme.textLight }]}>
                                {dayAutoThemeEnabled
                                    ? 'Built-in 7-day schedule is active automatically:'
                                    : 'Activate above to auto-apply daily schedule:'}
                            </Text>
                            <View style={styles.dayScheduleGrid}>
                                {daySchedule.map((entry) => {
                                    const p = entry.palette;
                                    const isTodayActive = dayAutoThemeEnabled && entry.isToday;
                                    return (
                                        <View
                                            key={entry.dayIndex}
                                            style={[
                                                styles.dayChip,
                                                {
                                                    borderColor: isTodayActive
                                                        ? p.primary
                                                        : entry.isToday
                                                            ? theme.borderStrong
                                                            : theme.border,
                                                    backgroundColor: isTodayActive
                                                        ? (isDarkMode ? p.primarySoftDark : p.primaryLight)
                                                        : theme.card,
                                                },
                                            ]}
                                        >
                                            <View
                                                style={[
                                                    styles.dayDot,
                                                    {
                                                        backgroundColor: p.swatch || p.primary,
                                                        borderColor: p.swatchSecondary || 'transparent',
                                                        borderWidth: p.swatchSecondary ? 1.5 : 0,
                                                    },
                                                ]}
                                            />
                                            <Text
                                                style={[
                                                    styles.dayChipText,
                                                    {
                                                        color: isTodayActive
                                                            ? (isDarkMode ? p.primaryOnDark : p.primary)
                                                            : theme.text,
                                                    },
                                                ]}
                                            >
                                                {entry.shortDay}: {p.name}
                                            </Text>
                                        </View>
                                    );
                                })}
                            </View>
                        </View>
                    )}
                    <View style={[styles.themePickerWrap, { borderBottomColor: theme.border }]}>
                        <View style={styles.themePickerHeader}>
                            <View style={[styles.iconBox, { backgroundColor: (theme.primary || '#2563EB') + '15' }]}>
                                <Ionicons name="color-palette-outline" size={20} color={theme.primary || '#2563EB'} />
                            </View>
                            <View style={styles.itemContent}>
                                <Text style={[styles.itemLabel, { color: theme.text }]}>App Theme Color</Text>
                                <Text style={[styles.itemSublabel, { color: theme.textLight }]}>
                                    {dayAutoThemeEnabled
                                        ? `Auto (${todaySchedule?.dayName || 'Today'}: ${activePalette.name}) · Tap any color to switch manually`
                                        : `Active: ${activePalette.name} (Default + 7 colors)`}
                                </Text>
                            </View>
                        </View>
                        <View style={styles.swatchGrid}>
                            {palettes.map((p) => {
                                const selected = p.id === paletteId;
                                const swatchBg = p.swatch || p.primary;
                                return (
                                    <TouchableOpacity
                                        key={p.id}
                                        activeOpacity={0.8}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Select ${p.name} theme`}
                                        accessibilityState={{ selected }}
                                        onPress={() => setPalette(p.id)}
                                        style={[
                                            styles.swatchItem,
                                            {
                                                borderColor: selected ? p.primary : theme.borderStrong,
                                                backgroundColor: selected ? (isDarkMode ? p.primarySoftDark : p.primaryLight) : 'transparent',
                                            },
                                        ]}
                                    >
                                        <View
                                            style={[
                                                styles.swatchCircle,
                                                {
                                                    backgroundColor: swatchBg,
                                                    borderColor: p.swatchSecondary || 'transparent',
                                                    borderWidth: p.swatchSecondary ? 2 : 0,
                                                },
                                            ]}
                                        >
                                            {selected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                                        </View>
                                        <Text
                                            style={[
                                                styles.swatchLabel,
                                                { color: selected ? (isDarkMode ? p.primaryOnDark : p.primary) : theme.textSecondary },
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {p.name}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                    <SettingsItem
                        icon="language-outline"
                        label="Language"
                        sublabel="English (United States)"
                        color="#10B981"
                        onPress={() => Alert.alert("Language", "Workspace language is currently set to English (IN/US).")}
                    />
                </View>
                {/* Security Section */}
                <SectionHeader title="Security & Privacy" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="finger-print-outline"
                        label="Biometric Lock"
                        sublabel="Secure Face ID / Touch ID"
                        color="#EC4899"
                        rightElement={<Switch value={biometrics} onValueChange={handleToggleBiometrics} trackColor={{ true: '#EC4899', false: theme.borderStrong }} />}
                    />
                    <SettingsItem
                        icon="shield-checkmark-outline"
                        label="Two-Factor Auth"
                        sublabel="Managed by workspace admin"
                        color="#8B5CF6"
                        onPress={() => Alert.alert("Two-Factor Auth", "2FA policy is managed centrally by your CRM administrator.")}
                    />
                    <SettingsItem
                        icon="key-outline"
                        label="Change Password"
                        color="#F59E0B"
                        onPress={handleChangePassword}
                    />
                    <SettingsItem
                        icon="shield-half-outline"
                        label="Refresh Role Permissions"
                        sublabel={refreshingPerms ? "Syncing role capabilities..." : "Reload access rights from server"}
                        color="#0F766E"
                        onPress={refreshingPerms ? undefined : handleRefreshPermissions}
                        rightElement={refreshingPerms ? <ActivityIndicator size="small" color="#0F766E" /> : undefined}
                    />
                </View>

                <SectionHeader title="Offline Queue & Sync" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    {(migrationError || migrationStatus === 'blocked' || migrationStatus === 'corrupted') && (
                        <View style={styles.queueAlertBanner}>
                            <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                            <Text style={styles.queueAlertText}>
                                {migrationStatus === 'corrupted'
                                    ? 'Offline queue recovery requires attention. Stored legacy/queued records remain preserved.'
                                    : migrationError || 'Offline queue migration blocked; queued records remain preserved.'}
                            </Text>
                        </View>
                    )}
                    {capacityExceeded && (
                        <View style={[styles.queueAlertBanner, { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' }]}>
                            <Ionicons name="warning-outline" size={18} color="#B45309" />
                            <Text style={[styles.queueAlertText, { color: '#92400E' }]}>
                                Queue capacity reached (25+). Sync pending items or clear locally stored conflict records before adding new offline updates.
                            </Text>
                        </View>
                    )}
                    <SettingsItem
                        icon="cloud-upload-outline"
                        label="Sync Offline Queue"
                        sublabel={`${isConnected === false ? 'Offline' : 'Online'} · ${pendingCount} pending · ${failedCount} failed · ${conflictCount} conflicts`}
                        color="#3B82F6"
                        onPress={handleSyncOfflineQueue}
                        rightElement={isSyncing ? <ActivityIndicator size="small" color="#3B82F6" /> : undefined}
                    />
                    {conflictCount > 0 && (
                        <SettingsItem
                            icon="trash-outline"
                            label="Clear Conflict Records"
                            sublabel={`Remove ${conflictCount} locally stored conflict record(s)`}
                            color="#EF4444"
                            onPress={handleClearConflicts}
                        />
                    )}
                </View>

                <SectionHeader title="System & Debug" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="refresh-circle-outline"
                        label="Refresh Queue Counts"
                        sublabel="Verify protected SecureStore queue state"
                        color="#64748B"
                        onPress={() => refreshQueueStats()}
                    />
                    <SettingsItem
                        icon="call-outline"
                        label="Test Call Banner"
                        sublabel="Simulate intelligence engine"
                        color="#10B981"
                        onPress={() => {
                            try {
                                simulateIncomingCall("9991333570");
                            } catch (e) {
                                alert("Simulation failed: Make sure Provider is active");
                            }
                        }}
                    />
                    <SettingsItem
                        icon="information-circle-outline"
                        label="About App"
                        sublabel="Version 3.0.5 (Enterprise)"
                        color="#64748B"
                        onPress={() => alert("Bharat Properties CRM v3.0.5\nStable Release")}
                    />
                </View>

                <TouchableOpacity 
                    style={[styles.logoutBtn, { backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2' }]}
                    onPress={() => logout()}
                >
                    <Ionicons name="log-out-outline" size={20} color="#EF4444" />
                    <Text style={styles.logoutText}>Log Out</Text>
                </TouchableOpacity>

                <View style={styles.footer}>
                    <Text style={[styles.footerText, { color: theme.textMuted }]}>Powered by Antigravity OS</Text>
                    <Text style={[styles.footerVersion, { color: theme.borderStrong }]}>© 2026 Bharat Properties CRM</Text>
                </View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16 },
    backBtn: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: 18, fontWeight: "800" },

    content: { flex: 1, paddingHorizontal: 20 },

    profileSection: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 24, marginTop: 20, marginBottom: 24, borderWidth: 1 },
    avatar: { width: 56, height: 56, borderRadius: 20, backgroundColor: "#2563EB", justifyContent: 'center', alignItems: 'center' },
    avatarText: { color: "#fff", fontSize: 20, fontWeight: "800" },
    profileInfo: { flex: 1, marginLeft: 16 },
    profileName: { fontSize: 17, fontWeight: "700" },
    // New missing style keys
    item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1 },
    iconBox: { width: 40, height: 40, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
    itemContent: { flex: 1, marginLeft: 12 },
    profileRole: { fontSize: 13, fontWeight: '500', color: '#6B7280' },
    editBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    editBtnText: { fontSize: 13, color: '#4F46E5' },
    section: { marginTop: 20, borderRadius: 12, borderWidth: 1, padding: 12 },
    sectionTitle: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
    itemLabel: { fontSize: 15, fontWeight: "600" },
    itemSublabel: { fontSize: 12, fontWeight: "500", marginTop: 2 },
    logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 20, marginTop: 8, marginBottom: 30 },
    logoutText: { color: "#EF4444", fontSize: 15, fontWeight: "700" },
    footer: { alignItems: 'center', marginBottom: 50 },
    footerText: { fontSize: 13, fontWeight: "700" },
    footerVersion: { fontSize: 11, fontWeight: "600", marginTop: 4 },
    queueAlertBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, marginBottom: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5' },
    queueAlertText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#991B1B' },
    themePickerWrap: { paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1 },
    themePickerHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    swatchItem: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1.5 },
    swatchCircle: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    swatchLabel: { fontSize: 12, fontWeight: '700' },
    dayScheduleBox: { paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1 },
    dayScheduleHint: { fontSize: 11, fontWeight: '600', marginBottom: 8 },
    dayScheduleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    dayChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
    dayDot: { width: 10, height: 10, borderRadius: 5 },
    dayChipText: { fontSize: 11, fontWeight: '700' },
});
