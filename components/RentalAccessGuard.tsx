import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView } from 'react-native';
import { useRouter, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import type { RentalFieldKey } from '@/services/rbac';

interface RentalScreenHeaderProps {
    title: string;
    subtitle?: string;
    rightBadge?: string;
    onRefresh?: () => void;
}

export function RentalScreenHeader({ title, subtitle, rightBadge, onRefresh }: RentalScreenHeaderProps) {
    const router = useRouter();
    const navigation = useNavigation();
    const { theme } = useTheme();

    const goBack = () => {
        if (navigation.canGoBack()) {
            router.back();
        } else {
            router.replace('/(tabs)/rental-field' as any);
        }
    };

    return (
        <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
            <TouchableOpacity onPress={goBack} style={[styles.iconBtn, { backgroundColor: theme.background }]}>
                <Ionicons name="arrow-back" size={22} color={theme.text} />
            </TouchableOpacity>
            <View style={{ flex: 1, marginHorizontal: 12 }}>
                <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>{title}</Text>
                {subtitle ? (
                    <Text style={[styles.headerSub, { color: theme.textMuted }]} numberOfLines={1}>{subtitle}</Text>
                ) : null}
            </View>
            {rightBadge ? (
                <View style={styles.badge}>
                    <Text style={styles.badgeText}>{rightBadge}</Text>
                </View>
            ) : null}
            {onRefresh ? (
                <TouchableOpacity onPress={onRefresh} style={[styles.iconBtn, { backgroundColor: theme.background, marginLeft: 6 }]}>
                    <Ionicons name="refresh" size={20} color="#0F766E" />
                </TouchableOpacity>
            ) : null}
        </View>
    );
}

interface RentalAccessGuardProps {
    capability: RentalFieldKey;
    featureTitle: string;
    children: React.ReactNode;
}

export function RentalAccessGuard({ capability, featureTitle, children }: RentalAccessGuardProps) {
    const { hasRentalFieldAccess, isAdmin, appMode } = useAuth();
    const { theme } = useTheme();
    const router = useRouter();

    const allowed = isAdmin || (appMode !== 'classic' && hasRentalFieldAccess(capability));

    if (allowed) {
        return <>{children}</>;
    }

    const modeBlocked = appMode === 'classic' && (isAdmin || hasRentalFieldAccess(capability));

    return (
        <SafeAreaView style={[styles.guardContainer, { backgroundColor: theme.background }]}>
            <RentalScreenHeader title={featureTitle} subtitle="Access Check" />
            <View style={styles.guardBody}>
                <View style={[styles.guardCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.lockIconCircle}>
                        <Ionicons name={modeBlocked ? 'swap-horizontal' : 'lock-closed'} size={34} color="#0F766E" />
                    </View>
                    <Text style={[styles.guardTitle, { color: theme.text }]}>
                        {modeBlocked ? 'Switch to Field Ops or Unified Mode' : 'Access Restricted by Role'}
                    </Text>
                    <Text style={[styles.guardDesc, { color: theme.textSecondary }]}>
                        {modeBlocked
                            ? `${featureTitle} is hidden because Classic CRM Only mode is active in Settings.`
                            : `Your CRM User Management role does not include "${featureTitle}" permission. Ask your administrator to enable it under Roles -> Rental Field Ops.`}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                        <TouchableOpacity
                            style={[styles.secondaryBtn, { borderColor: theme.borderStrong }]}
                            onPress={() => router.replace('/(tabs)' as any)}
                        >
                            <Text style={{ fontWeight: '700', color: theme.text }}>Go Home</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.primaryBtn}
                            onPress={() => router.push('/settings' as any)}
                        >
                            <Text style={{ fontWeight: '800', color: '#fff' }}>Open Settings</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderBottomWidth: 1,
    },
    iconBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: { fontSize: 17, fontWeight: '800' },
    headerSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
    badge: {
        backgroundColor: '#0F766E1A',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
    },
    badgeText: { color: '#0F766E', fontSize: 11, fontWeight: '800' },
    guardContainer: { flex: 1 },
    guardBody: { flex: 1, justifyContent: 'center', padding: 24 },
    guardCard: {
        borderRadius: 22,
        borderWidth: 1,
        padding: 24,
        alignItems: 'center',
    },
    lockIconCircle: {
        width: 68,
        height: 68,
        borderRadius: 34,
        backgroundColor: '#0F766E15',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    guardTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
    guardDesc: { fontSize: 13, textAlign: 'center', marginTop: 8, lineHeight: 19 },
    secondaryBtn: {
        paddingVertical: 11,
        paddingHorizontal: 18,
        borderRadius: 12,
        borderWidth: 1,
    },
    primaryBtn: {
        paddingVertical: 11,
        paddingHorizontal: 18,
        borderRadius: 12,
        backgroundColor: '#0F766E',
    },
});
