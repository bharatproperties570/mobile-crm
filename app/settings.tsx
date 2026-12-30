import React, { memo, useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Switch, Alert, ActivityIndicator, Platform, Linking } from 'react-native';
import Constants from 'expo-constants';
import { useRouter, useNavigation, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { useNotificationsOptional } from "@/context/NotificationContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import {
    getPushNotificationPreference,
    isNativePushSupported,
    requestNotificationPermissions,
    setPushNotificationPreference,
    syncPushPreferenceToServer,
    unregisterDeviceForPushNotifications,
    registerDeviceForPushNotifications,
} from "@/services/notifications.service";
import CallerOverlayService, { OverlayStatusSnapshot } from "@/services/CallerOverlayService";
import {
    authenticateWithBiometrics,
    BiometricCapability,
    getBiometricCapability,
    getBiometricPreference,
    setBiometricPreference,
} from "@/services/biometricAuth.service";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { usePermissions } from "@/hooks/usePermissions";
import { getRentalSettings, saveRentalSettings } from "@/services/rentalField.service";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { useFormTheme } from "@/components/form/FormPrimitives";
import { TactileSwitch } from "@/components/common/MotionPrimitives";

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
    const activePalette = themeCtx.activePalette || { id: 'default', name: 'Default', swatch: '#2563EB', primary: '#2563EB' };
    const dayAutoThemeEnabled = Boolean(themeCtx.dayAutoThemeEnabled);
    const daySchedule: any[] = themeCtx.daySchedule || [];
    const todaySchedule = daySchedule.find((d) => d.isToday);
    const themeSummary = `${isDarkMode ? 'Dark' : 'Light'} · ${
        dayAutoThemeEnabled
            ? `7-Day Auto (${todaySchedule?.shortDay || 'Today'}: ${activePalette.name})`
            : activePalette.name
    }`;
    const { user, logout, refreshSessionUser } = useAuth();
    const { isAdmin, can, hasRentalCapability } = usePermissions();
    const canViewRentalPolicy = isAdmin || can('rentals', 'view') || hasRentalCapability('view');
    const canEditRentalPolicy = isAdmin || can('rentals', 'approve');
    const [rentalSettings, setRentalSettings] = useState<any>(null);
    const [savingRentalPolicy, setSavingRentalPolicy] = useState(false);
    const notificationCtx = useNotificationsOptional();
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
    const [localNotifications, setLocalNotifications] = useState(true);
    const [localUpdatingPush, setLocalUpdatingPush] = useState(false);
    const notifications = notificationCtx ? notificationCtx.pushEnabled : localNotifications;
    const updatingPush = notificationCtx ? notificationCtx.updatingPush : localUpdatingPush;
    const [biometrics, setBiometrics] = useState(false);
    const [biometricCap, setBiometricCap] = useState<BiometricCapability>({
        supported: false,
        hardwareAvailable: false,
        enrolled: false,
        label: 'Biometrics',
    });
    const [refreshingPerms, setRefreshingPerms] = useState(false);
    const [overlayStatus, setOverlayStatus] = useState<OverlayStatusSnapshot>({
        nativeAvailable: false,
        supported: false,
        permissionGranted: false,
        enabled: false,
    });

    const loadOverlayStatus = useCallback(() => {
        CallerOverlayService.getStatus()
            .then((snap) => setOverlayStatus(snap))
            .catch(() => {});
    }, []);

    const loadBiometricState = useCallback(() => {
        Promise.all([getBiometricPreference(), getBiometricCapability()])
            .then(([prefEnabled, cap]) => {
                setBiometricCap(cap);
                setBiometrics(Boolean(prefEnabled && cap.supported));
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!notificationCtx) {
            getPushNotificationPreference()
                .then((enabled) => setLocalNotifications(enabled))
                .catch(() => {});
        }
        loadBiometricState();
        loadOverlayStatus();
        if (canViewRentalPolicy && typeof getRentalSettings === 'function') {
            getRentalSettings().then((d) => setRentalSettings(d)).catch(() => {});
        }
    }, [notificationCtx, loadBiometricState, loadOverlayStatus, canViewRentalPolicy]);

    const handleToggleCallerOverlay = async (val: boolean) => {
        const res = await CallerOverlayService.setOverlayEnabled(val);
        loadOverlayStatus();
        if (val && res.needsPermission) {
            Alert.alert(
                "Overlay Permission Required",
                "Allow 'Display over other apps' in Android Settings so incoming lead calls appear above the phone dialer."
            );
        } else if (val && !res.nativeAvailable) {
            Alert.alert(
                "Android Custom Build Required",
                Platform.OS === 'android'
                    ? "Your preference is saved. Floating system overlay activates on EAS Custom Dev/APK builds with native modules."
                    : "Floating dialer overlay is an Android-only feature. In-app Call Banner continues to work here."
            );
        }
    };

    const handleToggleNotifications = async (val: boolean) => {
        let res: { ok: boolean; enabled: boolean; reason?: string; error?: string };
        if (notificationCtx?.setPushEnabled) {
            res = await notificationCtx.setPushEnabled(val);
        } else {
            setLocalUpdatingPush(true);
            try {
                if (val && isNativePushSupported()) {
                    const granted = await requestNotificationPermissions();
                    if (!granted) {
                        setLocalNotifications(false);
                        await setPushNotificationPreference(false);
                        res = { ok: false, enabled: false, reason: 'permission_denied' };
                    } else {
                        setLocalNotifications(true);
                        await setPushNotificationPreference(true);
                        await Promise.allSettled([
                            syncPushPreferenceToServer(true),
                            registerDeviceForPushNotifications(),
                        ]);
                        res = { ok: true, enabled: true };
                    }
                } else {
                    setLocalNotifications(val);
                    await setPushNotificationPreference(val);
                    if (val) {
                        await syncPushPreferenceToServer(true);
                    } else {
                        await Promise.allSettled([
                            unregisterDeviceForPushNotifications(),
                            syncPushPreferenceToServer(false),
                        ]);
                    }
                    res = { ok: true, enabled: val };
                }
            } catch (err: any) {
                res = { ok: false, enabled: !val, reason: 'error', error: err?.message };
            } finally {
                setLocalUpdatingPush(false);
            }
        }

        if (!res.ok && res.reason === 'permission_denied') {
            Alert.alert(
                "Notifications Permission Required",
                "Allow notifications in your device Settings to receive lead and activity alerts.",
                [
                    { text: "Cancel", style: "cancel" },
                    { text: "Open Settings", onPress: () => Linking.openSettings?.().catch(() => {}) },
                ]
            );
        } else if (!res.ok && res.error) {
            Alert.alert("Push Notifications", res.error);
        }
    };

    const handleToggleBiometrics = async (val: boolean) => {
        if (val) {
            const cap = await getBiometricCapability();
            setBiometricCap(cap);
            if (!cap.supported) {
                setBiometrics(false);
                Alert.alert(
                    "Biometric Lock Unavailable",
                    cap.reason || "Please enroll Fingerprint or Face ID in your device Settings first."
                );
                return;
            }
            const verify = await authenticateWithBiometrics(`Verify ${cap.label} to enable Biometric Lock`);
            if (!verify.success) {
                setBiometrics(false);
                if (verify.error && !verify.error.toLowerCase().includes("cancel")) {
                    Alert.alert("Verification Failed", verify.error);
                }
                return;
            }
            setBiometrics(true);
            await setBiometricPreference(true);
            return;
        }

        if (biometricCap.supported) {
            const verify = await authenticateWithBiometrics(`Verify ${biometricCap.label} to disable Biometric Lock`);
            if (!verify.success) {
                return;
            }
        }
        setBiometrics(false);
        await setBiometricPreference(false);
    };

    const handleChangePassword = () => {
        router.push('/change-password');
    };

    useFocusEffect(
        useCallback(() => {
            refreshQueueStats();
            loadOverlayStatus();
            loadBiometricState();
        }, [refreshQueueStats, loadOverlayStatus, loadBiometricState])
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
    const appVersion = Constants.expoConfig?.version || (Constants as any)?.manifest?.version || "3.0.5";
    const displayName = user?.fullName || "Bharat Properties";
    const userInitials =
        displayName
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((part: string) => part[0]?.toUpperCase() || "")
            .join("") || "BP";

    const handleLogoutPress = () => {
        const unsyncedCount = pendingCount + failedCount;
        if (unsyncedCount > 0) {
            const warningMsg = `You have ${unsyncedCount} unsynced offline change${unsyncedCount === 1 ? "" : "s"}. Logging out will discard local pending changes unless synced first. Continue?`;
            if (Platform.OS === "web" && typeof window !== "undefined") {
                if (window.confirm(warningMsg)) logout();
                return;
            }
            Alert.alert("Unsynced Offline Changes", warningMsg, [
                { text: "Cancel", style: "cancel" },
                { text: "Log Out Anyway", style: "destructive", onPress: () => logout() },
            ]);
            return;
        }
        logout();
    };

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
                        <Text style={styles.avatarText}>{userInitials}</Text>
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
                        sublabel={
                            updatingPush
                                ? "Updating push settings..."
                                : Platform.OS === 'web'
                                  ? (notifications ? "In-app alerts & sound active (synced to mobile)" : "Push & in-app alert sounds paused")
                                  : (notifications ? "Device push, reminders & sound active" : "Push alerts & reminders paused")
                        }
                        color={theme.primary || '#2563EB'}
                        rightElement={
                            <TactileSwitch
                                value={notifications}
                                disabled={updatingPush}
                                onValueChange={handleToggleNotifications}
                                trackColor={{ true: theme.primary || '#2563EB', false: theme.borderStrong }}
                                accessibilityLabel="Push Notifications"
                            />
                        }
                    />
                    <SettingsItem
                        icon="color-palette-outline"
                        label="Theme"
                        sublabel={themeSummary}
                        color={activePalette.swatch || theme.primary || '#2563EB'}
                        onPress={() => router.push('/theme-settings')}
                        rightElement={
                            <View style={styles.themeMenuRight}>
                                <View
                                    style={[
                                        styles.themePreviewDot,
                                        {
                                            backgroundColor: activePalette.swatch || activePalette.primary || theme.primary || '#2563EB',
                                            borderColor: activePalette.swatchSecondary || theme.borderStrong,
                                        },
                                    ]}
                                />
                                <Ionicons name="chevron-forward" size={18} color={theme.borderStrong} />
                            </View>
                        }
                    />
                    <SettingsItem
                        icon="language-outline"
                        label="Language"
                        sublabel="English (United States)"
                        color="#10B981"
                        onPress={() => Alert.alert("Language", "Workspace language is currently set to English (IN/US).")}
                    />
                    <SettingsItem
                        icon="git-network-outline"
                        label="Connected Channels & Integrations"
                        sublabel="WhatsApp Cloud & Web QR, Gmail, SMS, RCS, Social & Portals"
                        color="#0F766E"
                        onPress={() => router.push("/connected-channels" as any)}
                    />
                    <SettingsItem
                        icon="calendar-outline"
                        label="Site Visit Schedulers"
                        sublabel="Share public booking forms & WhatsApp smart links"
                        color="#EC4899"
                        onPress={() => router.push("/site-visit-schedulers" as any)}
                    />
                    <SettingsItem
                        icon="layers-outline"
                        label="Floating Caller-ID Overlay"
                        sublabel={
                            overlayStatus.nativeAvailable
                                ? (overlayStatus.enabled
                                    ? (overlayStatus.permissionGranted
                                        ? "Active · Shows CRM lead card over Android dialer"
                                        : "Tap to allow 'Display over other apps'")
                                    : "Disabled · In-app Call Banner only")
                                : "Android Custom APK feature (Preference saved)"
                        }
                        color="#0EA5E9"
                        rightElement={
                            <TactileSwitch
                                value={overlayStatus.enabled}
                                onValueChange={handleToggleCallerOverlay}
                                trackColor={{ true: '#0EA5E9', false: theme.borderStrong }}
                                accessibilityLabel="Toggle floating caller ID overlay"
                            />
                        }
                        onPress={() => handleToggleCallerOverlay(!overlayStatus.enabled)}
                    />
                    <SettingsItem
                        icon="pulse-outline"
                        label="Call Sync & Recording Diagnostics"
                        sublabel="Check call log permissions, OEM audio folder, Drive & AI status"
                        color="#6366F1"
                        onPress={() => router.push("/call-diagnostics" as any)}
                    />
                </View>
                {/* Security Section */}
                <SectionHeader title="Security & Privacy" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="finger-print-outline"
                        label="Biometric Lock"
                        sublabel={
                            biometricCap.supported
                                ? (biometrics
                                    ? `Active · Locks app with ${biometricCap.label}`
                                    : `Unlock app with ${biometricCap.label}`)
                                : (biometricCap.reason || "Device hardware / enrollment unavailable")
                        }
                        color="#EC4899"
                        onPress={() => handleToggleBiometrics(!biometrics)}
                        rightElement={<TactileSwitch value={biometrics} onValueChange={handleToggleBiometrics} trackColor={{ true: '#EC4899', false: theme.borderStrong }} />}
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
                        sublabel="Update account password securely"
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

                {canViewRentalPolicy && (
                    <>
                        <SectionHeader title="Rental Engine Policy" />
                        <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <SettingsItem
                                icon="key-outline"
                                label="Mandate Default Window"
                                sublabel={`${rentalSettings?.mandateDefaultDays ?? 15} days · Heartbeat every ${rentalSettings?.heartbeatIntervalDays ?? 3} days`}
                                color="#0F766E"
                                onPress={() => {
                                    if (!canEditRentalPolicy) {
                                        Alert.alert("Read Only", "Only rental approvers/admins can modify Rental Engine policy.");
                                        return;
                                    }
                                    const nextDays = rentalSettings?.mandateDefaultDays === 15 ? 30 : 15;
                                    setSavingRentalPolicy(true);
                                    saveRentalSettings({ mandateDefaultDays: nextDays })
                                        .then((updated) => {
                                            setRentalSettings(updated);
                                            Alert.alert("Policy Updated", `Default mandate window set to ${nextDays} days.`);
                                        })
                                        .catch((err) => Alert.alert("Update Failed", err?.response?.data?.message || "Could not update rental settings"))
                                        .finally(() => setSavingRentalPolicy(false));
                                }}
                                rightElement={savingRentalPolicy ? <ActivityIndicator size="small" color="#0F766E" /> : undefined}
                            />
                            <SettingsItem
                                icon="time-outline"
                                label="Reservation Hold & Grace SLA"
                                sublabel={`Hold: ${rentalSettings?.reservationHoldHours ?? 48}h · Grace: ${rentalSettings?.gracePeriodDays ?? 5}d · Cooling: ${rentalSettings?.bankCoolingHours ?? 24}h`}
                                color="#2563EB"
                                onPress={() =>
                                    Alert.alert(
                                        "Rental SLA Policy",
                                        `Reservation Hold: ${rentalSettings?.reservationHoldHours ?? 48}h\nRent Grace Period: ${rentalSettings?.gracePeriodDays ?? 5} days\nOwner Bank Cooling Guard: ${rentalSettings?.bankCoolingHours ?? 24}h`
                                    )
                                }
                            />
                        </View>
                    </>
                )}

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
                        sublabel={`Version ${appVersion} (Enterprise)`}
                        color="#64748B"
                        onPress={() => {
                            const msg = `Bharat Properties CRM v${appVersion}\nStable Release`;
                            if (Platform.OS === "web") alert(msg);
                            else Alert.alert("About App", msg);
                        }}
                    />
                </View>

                <TouchableOpacity 
                    style={[styles.logoutBtn, { backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2' }]}
                    onPress={handleLogoutPress}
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
    themeMenuRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    themePreviewDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5 },
});
