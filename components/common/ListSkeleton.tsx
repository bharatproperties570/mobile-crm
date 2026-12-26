import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';

interface ListSkeletonProps {
    count?: number;
    variant?: 'card' | 'compact' | 'contact' | 'grid';
}

/**
 * Lightweight SaaS shimmer skeleton placeholder shown during initial or filter transitions
 * so list screens feel crisp and responsive like Facebook / Linear.
 */
export default function ListSkeleton({ count = 6, variant = 'card' }: ListSkeletonProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const shimmer = useRef(new Animated.Value(0.45)).current;

    useEffect(() => {
        const anim = Animated.loop(
            Animated.sequence([
                Animated.timing(shimmer, { toValue: 0.9, duration: 650, useNativeDriver: true }),
                Animated.timing(shimmer, { toValue: 0.45, duration: 650, useNativeDriver: true }),
            ])
        );
        anim.start();
        return () => anim.stop();
    }, [shimmer]);

    const cardBg = isDark ? (theme.card || '#181818') : '#FFFFFF';
    const border = theme.border || (isDark ? '#27272A' : '#E2E8F0');
    const boneBg = isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0';
    const softBoneBg = isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9';

    return (
        <Animated.View style={[styles.wrap, { opacity: shimmer }]} accessibilityLabel="Loading records">
            {Array.from({ length: count }).map((_, idx) => (
                <View
                    key={idx}
                    style={[
                        styles.card,
                        variant === 'compact' && styles.compactCard,
                        { backgroundColor: cardBg, borderColor: border },
                    ]}
                >
                    <View style={styles.rowTop}>
                        {variant === 'contact' ? (
                            <View style={[styles.avatar, { backgroundColor: boneBg }]} />
                        ) : (
                            <View style={[styles.badge, { backgroundColor: boneBg }]} />
                        )}
                        <View style={styles.col}>
                            <View style={[styles.lineLg, { backgroundColor: boneBg }]} />
                            <View style={[styles.lineMd, { backgroundColor: softBoneBg }]} />
                        </View>
                        <View style={[styles.pill, { backgroundColor: softBoneBg }]} />
                    </View>
                    {variant !== 'compact' && (
                        <View style={[styles.footerBox, { backgroundColor: softBoneBg }]}>
                            <View style={[styles.lineSm, { backgroundColor: boneBg }]} />
                        </View>
                    )}
                </View>
            ))}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: { paddingHorizontal: 10, paddingTop: 10, gap: 8 },
    card: {
        borderRadius: 14,
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 11,
        gap: 10,
    },
    compactCard: { paddingVertical: 10, gap: 0 },
    rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    avatar: { width: 42, height: 42, borderRadius: 14 },
    badge: { width: 64, height: 28, borderRadius: 8 },
    col: { flex: 1, gap: 6 },
    lineLg: { height: 13, borderRadius: 6, width: '68%' },
    lineMd: { height: 10, borderRadius: 5, width: '48%' },
    pill: { width: 54, height: 22, borderRadius: 7 },
    footerBox: { borderRadius: 10, padding: 9 },
    lineSm: { height: 10, borderRadius: 5, width: '78%' },
});
