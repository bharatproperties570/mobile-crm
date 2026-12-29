import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView } from 'react-native';
import { SafeAreaView as SafeAreaContextView } from 'react-native-safe-area-context';
import { useRouter, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { usePermissions } from '@/hooks/usePermissions';
import type { RentalFieldCapability } from '@/utils/permissions';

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
            router.replace('/(tabs)/activities?field=today' as any);
        }
    };

    return (
        <View style={styles.navyHeroWrapper}>
            <SafeAreaContextView style={styles.navyHero} edges={['top', 'left', 'right']}>
                <View style={styles.heroGlow} pointerEvents="none" />
                <View style={styles.headerRow}>
                    <TouchableOpacity onPress={goBack} style={styles.iconBtn}>
                        <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                    </TouchableOpacity>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
                        {subtitle ? (
                            <Text style={styles.headerSub} numberOfLines={1}>{subtitle}</Text>
                        ) : null}
                    </View>
                    {rightBadge ? (
                        <View style={styles.badge}>
                            <Text style={styles.badgeText}>{rightBadge}</Text>
                        </View>
                    ) : null}
                    {onRefresh ? (
                        <TouchableOpacity onPress={onRefresh} style={[styles.iconBtn, { marginLeft: 8 }]}>
                            <Ionicons name="refresh" size={18} color="#FFFFFF" />
                        </TouchableOpacity>
                    ) : null}
                </View>
            </SafeAreaContextView>
        </View>
    );
}

interface RentalAccessGuardProps {
    capability: RentalFieldCapability;
    featureTitle: string;
    children: React.ReactNode;
}

export function RentalAccessGuard({ capability, featureTitle, children }: RentalAccessGuardProps) {
    const { isAdmin, hasRentalCapability } = usePermissions();
    const { theme } = useTheme();
    const router = useRouter();

    const allowed = isAdmin || hasRentalCapability(capability);

    if (allowed) {
        return <>{children}</>;
    }

    return (
        <SafeAreaView style={[styles.guardContainer, { backgroundColor: theme.background }]}>
            <RentalScreenHeader title={featureTitle} subtitle="Access Check" />
            <View style={styles.guardBody}>
                <View style={[styles.guardCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <View style={styles.lockIconCircle}>
                        <Ionicons name="lock-closed" size={34} color="#2563EB" />
                    </View>
                    <Text style={[styles.guardTitle, { color: theme.text }]}>
                        Access Restricted by Role
                    </Text>
                    <Text style={[styles.guardDesc, { color: theme.textSecondary }]}>
                        {`Your CRM User Management role does not include "${featureTitle}" permission. Ask your administrator to enable it under Roles -> Rental Field Ops.`}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                        <TouchableOpacity
                            style={[styles.secondaryBtn, { borderColor: theme.borderStrong }]}
                            onPress={() => router.replace('/(tabs)' as any)}
                        >
                            <Text style={{ fontWeight: '700', color: theme.text }}>Go Home</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    navyHeroWrapper: { backgroundColor: '#0B1E3D' },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 160,
        height: 160,
        borderRadius: 80,
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    iconBtn: {
        width: 38,
        height: 38,
        borderRadius: 11,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    headerSub: { fontSize: 12, fontWeight: '500', color: '#94A3B8', marginTop: 2 },
    badge: {
        backgroundColor: '#2563EB',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
    },
    badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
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
        backgroundColor: '#2563EB15',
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
        backgroundColor: '#2563EB',
    },
});
