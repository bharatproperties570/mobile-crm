import React, { memo, useState, useEffect, useCallback } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    SafeAreaView, Switch, Alert, Modal, TextInput, ActivityIndicator
} from 'react-native';
import { useRouter, useNavigation, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import api, { LAN_URL, PROD_URL, resetApiBaseUrl, setApiBaseUrl } from "@/services/api";
import { AppMode, buildAccessMatrixSummary } from "@/services/rbac";
import { flushOfflineOutbox, getOutboxItems } from "@/services/offlineOutbox.service";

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
    const { isDarkMode, toggleTheme, theme } = useTheme();
    const {
        logout,
        user,
        isAdmin,
        capabilities,
        appMode,
        setAppMode,
        canSwitchToClassic,
        canSwitchToField,
        refreshSessionUser,
    } = useAuth();
    const { simulateIncomingCall } = useCallTracking();
    const [notifications, setNotifications] = useState(true);
    const [biometrics, setBiometrics] = useState(true);
    const [syncingPerms, setSyncingPerms] = useState(false);
    const [syncingOutbox, setSyncingOutbox] = useState(false);
    const [outboxCount, setOutboxCount] = useState(0);
    const [conflictCount, setConflictCount] = useState(0);
    const [serverModalVisible, setServerModalVisible] = useState(false);
    const [customApiUrl, setCustomApiUrl] = useState(api.defaults.baseURL || '');

    const refreshOutboxStats = useCallback(async () => {
        const items = await getOutboxItems();
        setOutboxCount(items.filter((x) => x.status !== 'conflict').length);
        setConflictCount(items.filter((x) => x.status === 'conflict').length);
    }, []);

    useFocusEffect(
        useCallback(() => {
            refreshOutboxStats();
        }, [refreshOutboxStats])
    );

    const handleBack = () => {
        if (navigation.canGoBack()) {
            router.back();
        } else {
            router.replace("/(tabs)");
        }
    };

    const displayName = user?.fullName || user?.name || user?.username || "Bharat Properties";
    const initials = displayName
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p: string) => p[0].toUpperCase())
        .join("") || "BP";
    const roleLabel = isAdmin
        ? "Administrator (Full Access)"
        : `${user?.role?.name || "CRM Member"}${user?.department ? ` • ${user.department}` : ""}`;
    const accessSummary = buildAccessMatrixSummary(capabilities);

    const handleSelectMode = async (mode: AppMode) => {
        if (mode === "classic" && !canSwitchToClassic) {
            Alert.alert("Restricted by Role", "Classic CRM modules are not enabled for your role in Web User Management.");
            return;
        }
        if ((mode === "field" || mode === "both") && !canSwitchToField) {
            Alert.alert("Restricted by Role", "Rental Field Operations are not enabled for your role in Web User Management.");
            return;
        }
        await setAppMode(mode);
        Alert.alert(
            "Workspace Mode Updated",
            mode === "both"
                ? "Unified Mode active: Classic CRM + Rental & Field Ops are both visible according to your role."
                : mode === "field"
                    ? "Rental & Field Ops Mode active: Navigation and Home focused strictly on field operations."
                    : "Classic CRM Mode active: Navigation focused strictly on classic CRM modules."
        );
    };

    const handleSyncPermissions = async () => {
        setSyncingPerms(true);
        try {
            const refreshed = await refreshSessionUser();
            if (refreshed) {
                Alert.alert("Permissions Synced", "Latest role & Rental Field capabilities synced from CRM User Management.");
            } else {
                Alert.alert("Sync Unavailable", "Could not reach server; showing cached role permissions.");
            }
        } finally {
            setSyncingPerms(false);
        }
    };

    const handleFlushOutbox = async () => {
        setSyncingOutbox(true);
        try {
            const result = await flushOfflineOutbox(api);
            await refreshOutboxStats();
            Alert.alert(
                "Offline Queue Sync",
                `Synced: ${result.synced}\nConflicts: ${result.conflicts}\nFailed: ${result.failed}\nRemaining: ${result.remaining}`
            );
        } finally {
            setSyncingOutbox(false);
        }
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
            <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
                <TouchableOpacity onPress={handleBack} style={[styles.backBtn, { backgroundColor: theme.border }]}>
                    <Ionicons name="arrow-back" size={24} color={theme.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: theme.text }]}>Settings</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
                <View style={[styles.profileSection, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={[styles.avatar, isAdmin && { backgroundColor: "#0F766E" }]}>
                        <Text style={styles.avatarText}>{initials}</Text>
                    </View>
                    <View style={styles.profileInfo}>
                        <Text style={[styles.profileName, { color: theme.text }]}>{displayName}</Text>
                        <Text style={[styles.profileRole, { color: theme.textMuted }]}>{roleLabel}</Text>
                        {user?.email ? (
                            <Text style={{ fontSize: 11, color: theme.textLight, marginTop: 2 }}>{user.email}</Text>
                        ) : null}
                    </View>
                    <TouchableOpacity
                        style={[styles.editBtn, { backgroundColor: theme.primary + '15' }]}
                        onPress={handleSyncPermissions}
                        disabled={syncingPerms}
                    >
                        {syncingPerms ? (
                            <ActivityIndicator size="small" color={theme.primary} />
                        ) : (
                            <Text style={[styles.editBtnText, { color: theme.primary, fontWeight: '700' }]}>Sync Role</Text>
                        )}
                    </TouchableOpacity>
                </View>

                <SectionHeader title="Workspace Mode (Dual Experience)" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={{ fontSize: 12, color: theme.textSecondary, marginBottom: 10, paddingHorizontal: 4 }}>
                        Choose whether to use Classic CRM, dedicated Rental & Field Ops, or Both side-by-side. Features remain filtered by your CRM User Management role.
                    </Text>
                    {([
                        {
                            key: 'both' as AppMode,
                            title: 'Both (Unified Hybrid)',
                            desc: 'Classic CRM tabs + Rental Field Operations',
                            icon: 'apps-outline',
                            enabled: canSwitchToClassic && canSwitchToField,
                            color: '#0F766E',
                        },
                        {
                            key: 'classic' as AppMode,
                            title: 'Classic CRM Only',
                            desc: 'Leads, Deals, Bookings, Inventory & Comms',
                            icon: 'briefcase-outline',
                            enabled: canSwitchToClassic,
                            color: '#2563EB',
                        },
                        {
                            key: 'field' as AppMode,
                            title: 'Rental & Field Ops Only',
                            desc: 'Inspections, Mandates, RM Tours, Handovers & Incentives',
                            icon: 'key-outline',
                            enabled: canSwitchToField,
                            color: '#7C3AED',
                        },
                    ]).map((modeItem) => {
                        const active = appMode === modeItem.key;
                        return (
                            <TouchableOpacity
                                key={modeItem.key}
                                style={[
                                    styles.modeOptionCard,
                                    {
                                        borderColor: active ? modeItem.color : theme.borderStrong,
                                        backgroundColor: active ? modeItem.color + '12' : 'transparent',
                                        opacity: modeItem.enabled ? 1 : 0.45,
                                    },
                                ]}
                                onPress={() => handleSelectMode(modeItem.key)}
                                activeOpacity={0.75}
                            >
                                <View style={[styles.iconBox, { backgroundColor: modeItem.color + '18' }]}>
                                    <Ionicons name={modeItem.icon as any} size={20} color={modeItem.color} />
                                </View>
                                <View style={styles.itemContent}>
                                    <Text style={[styles.itemLabel, { color: theme.text }]}>{modeItem.title}</Text>
                                    <Text style={[styles.itemSublabel, { color: theme.textLight }]}>
                                        {modeItem.enabled ? modeItem.desc : 'Disabled by User Management role permissions'}
                                    </Text>
                                </View>
                                <Ionicons
                                    name={active ? "checkmark-circle" : "ellipse-outline"}
                                    size={22}
                                    color={active ? modeItem.color : theme.textMuted}
                                />
                            </TouchableOpacity>
                        );
                    })}
                </View>

                <SectionHeader title="My Permitted Access (User Management RBAC)" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginBottom: 6 }}>
                        CLASSIC CRM MODULES ({accessSummary.allowedModules.length})
                    </Text>
                    <View style={styles.chipWrap}>
                        {accessSummary.allowedModules.length > 0 ? (
                            accessSummary.allowedModules.map((mod) => (
                                <View key={mod} style={[styles.capChip, { backgroundColor: '#2563EB15', borderColor: '#2563EB40' }]}>
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>{mod}</Text>
                                </View>
                            ))
                        ) : (
                            <Text style={{ fontSize: 12, color: theme.textLight }}>No classic CRM modules granted.</Text>
                        )}
                    </View>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: theme.textMuted, marginTop: 12, marginBottom: 6 }}>
                        RENTAL FIELD OPERATIONS ({accessSummary.allowedRentalFeatures.length})
                    </Text>
                    <View style={styles.chipWrap}>
                        {accessSummary.allowedRentalFeatures.length > 0 ? (
                            accessSummary.allowedRentalFeatures.map((feat) => (
                                <View key={feat} style={[styles.capChip, { backgroundColor: '#0F766E15', borderColor: '#0F766E40' }]}>
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F766E' }}>{feat}</Text>
                                </View>
                            ))
                        ) : (
                            <Text style={{ fontSize: 12, color: theme.textLight }}>No Rental Field permissions granted.</Text>
                        )}
                    </View>
                </View>

                <SectionHeader title="App Preferences" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="notifications-outline"
                        label="Push Notifications"
                        sublabel="Critical alerts and lead updates"
                        color="#4F46E5"
                        rightElement={<Switch value={notifications} onValueChange={setNotifications} trackColor={{ true: '#4F46E5', false: theme.borderStrong }} />}
                    />
                    <SettingsItem
                        icon="moon-outline"
                        label="Dark Mode"
                        sublabel="System morphing theme"
                        color="#1E293B"
                        rightElement={<Switch value={isDarkMode} onValueChange={toggleTheme} trackColor={{ true: '#4F46E5', false: theme.borderStrong }} />}
                        onPress={toggleTheme}
                    />
                    <SettingsItem
                        icon="language-outline"
                        label="Language"
                        sublabel="English (United States)"
                        color="#10B981"
                        onPress={() => alert("Language selection coming soon")}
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
                        rightElement={<Switch value={biometrics} onValueChange={setBiometrics} trackColor={{ true: '#EC4899', false: theme.borderStrong }} />}
                    />
                    <SettingsItem
                        icon="shield-checkmark-outline"
                        label="Two-Factor Auth"
                        sublabel="Extra layer of protection"
                        color="#8B5CF6"
                        onPress={() => alert("Security settings feature coming soon")}
                    />
                    <SettingsItem
                        icon="key-outline"
                        label="Change Password"
                        color="#F59E0B"
                        onPress={() => alert("Password reset initiated via email")}
                    />
                </View>
                <SectionHeader title="System & Debug" />
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <SettingsItem
                        icon="cloud-upload-outline"
                        label="Offline Field Queue"
                        sublabel={
                            outboxCount > 0 || conflictCount > 0
                                ? `${outboxCount} pending • ${conflictCount} conflicts`
                                : "All inspections & handovers synced"
                        }
                        color="#0F766E"
                        rightElement={
                            syncingOutbox ? (
                                <ActivityIndicator size="small" color="#0F766E" />
                            ) : (
                                <View style={{ backgroundColor: '#0F766E18', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
                                    <Text style={{ color: '#0F766E', fontSize: 12, fontWeight: '700' }}>Sync Now</Text>
                                </View>
                            )
                        }
                        onPress={handleFlushOutbox}
                    />
                    <SettingsItem
                        icon="server-outline"
                        label="CRM Server Endpoint"
                        sublabel={String(api.defaults.baseURL || 'Default')}
                        color="#6366F1"
                        onPress={() => {
                            setCustomApiUrl(String(api.defaults.baseURL || ''));
                            setServerModalVisible(true);
                        }}
                    />
                    <SettingsItem
                        icon="cloud-download-outline"
                        label="Refresh Permissions & Cache"
                        sublabel="Pull latest RBAC role rights"
                        color="#3B82F6"
                        onPress={handleSyncPermissions}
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
                        sublabel="Version 3.1.0 (Classic + Rental Field Ops)"
                        color="#64748B"
                        onPress={() => alert("Bharat Properties CRM v3.1.0\nDual-Mode Enterprise + Rental Field Ops")}
                    />
                </View>

                <Modal
                    visible={serverModalVisible}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setServerModalVisible(false)}
                >
                    <View style={styles.modalBackdrop}>
                        <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                            <Text style={[styles.modalTitle, { color: theme.text }]}>CRM API Endpoint</Text>
                            <Text style={{ fontSize: 12, color: theme.textSecondary, marginBottom: 12 }}>
                                Switch between local LAN CRM backend and production API server.
                            </Text>
                            <View style={{ gap: 8, marginBottom: 12 }}>
                                {[
                                    { label: 'Localhost (:4001)', url: 'http://localhost:4001/api' },
                                    { label: `Office LAN (${LAN_URL})`, url: LAN_URL },
                                    { label: 'Production Cloud', url: PROD_URL },
                                ].map((preset) => (
                                    <TouchableOpacity
                                        key={preset.url}
                                        style={[styles.presetBtn, { borderColor: theme.borderStrong }]}
                                        onPress={async () => {
                                            await setApiBaseUrl(preset.url);
                                            setCustomApiUrl(preset.url);
                                            setServerModalVisible(false);
                                            Alert.alert("API Updated", `Connected to ${preset.url}`);
                                        }}
                                    >
                                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.text }}>{preset.label}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <TextInput
                                value={customApiUrl}
                                onChangeText={setCustomApiUrl}
                                placeholder="http://192.168.1.x:4001/api"
                                placeholderTextColor={theme.textLight}
                                autoCapitalize="none"
                                style={[styles.urlInput, { color: theme.text, borderColor: theme.borderStrong, backgroundColor: theme.background }]}
                            />
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: theme.border }]}
                                    onPress={async () => {
                                        await resetApiBaseUrl();
                                        setServerModalVisible(false);
                                    }}
                                >
                                    <Text style={{ fontWeight: '700', color: theme.text }}>Reset</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.modalBtn, { backgroundColor: '#2563EB', flex: 1 }]}
                                    onPress={async () => {
                                        await setApiBaseUrl(customApiUrl);
                                        setServerModalVisible(false);
                                        Alert.alert("Saved", `Active API URL: ${customApiUrl}`);
                                    }}
                                >
                                    <Text style={{ fontWeight: '700', color: '#fff' }}>Apply Custom URL</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>

                <TouchableOpacity 
                    style={[styles.logoutBtn, { backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2' }]}
                    onPress={logout}
                >
                    <Ionicons name="log-out-outline" size={20} color="#EF4444" />
                    <Text style={styles.logoutText}>Log Out</Text>
                </TouchableOpacity>

                <View style={styles.footer}>
                    <Text style={[styles.footerText, { color: theme.textMuted }]}>Powered by Antigravity OS</Text>
                    <Text style={[styles.footerVersion, { color: theme.borderStrong }]}>© 2026 Bharat Properties CRM</Text>
                </View>
            </ScrollView>
        </SafeAreaView>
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
    modeOptionCard: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, borderWidth: 1.5, marginBottom: 8 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    capChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
    modalCard: { borderRadius: 20, borderWidth: 1, padding: 18 },
    modalTitle: { fontSize: 17, fontWeight: '800', marginBottom: 4 },
    presetBtn: { borderWidth: 1, borderRadius: 10, padding: 10 },
    urlInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
    modalBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
