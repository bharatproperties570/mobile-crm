import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TactilePressable } from '@/components/common/MotionPrimitives';

export interface HeroSearchActionControlsProps {
    onPressSort: () => void;
    onPressFilter: () => void;
    sortActive?: boolean;
    filterCount?: number;
    accentColor?: string;
    badgeTextColor?: string;
    sortAccessibilityLabel?: string;
    filterAccessibilityLabel?: string;
}

/**
 * Inline right-aligned Sort & Filter action cluster embedded inside the hero search bar.
 * Provides consistent SaaS styling, active indicators, and filter count badges across list screens.
 */
export default function HeroSearchActionControls({
    onPressSort,
    onPressFilter,
    sortActive = false,
    filterCount = 0,
    accentColor = '#2563EB',
    badgeTextColor = '#0B1E3D',
    sortAccessibilityLabel = 'Sort',
    filterAccessibilityLabel = 'Filter',
}: HeroSearchActionControlsProps) {
    return (
        <View style={styles.wrap}>
            <View style={styles.divider} />
            <View style={styles.btnGroup}>
                <TactilePressable
                    onPress={onPressSort}
                    style={[
                        styles.actionBtn,
                        sortActive && { backgroundColor: accentColor },
                    ]}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                    accessibilityRole="button"
                    accessibilityLabel={sortAccessibilityLabel}
                    scaleTo={0.92}
                >
                    <Ionicons
                        name="swap-vertical"
                        size={15}
                        color={sortActive ? '#FFFFFF' : '#CBD5E1'}
                    />
                    {sortActive && <View style={styles.sortDot} />}
                </TactilePressable>

                <TactilePressable
                    onPress={onPressFilter}
                    style={[
                        styles.actionBtn,
                        filterCount > 0 && { backgroundColor: accentColor },
                    ]}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={filterAccessibilityLabel}
                    scaleTo={0.92}
                >
                    <Ionicons
                        name="funnel-outline"
                        size={14}
                        color={filterCount > 0 ? '#FFFFFF' : '#CBD5E1'}
                    />
                    {filterCount > 0 && (
                        <View style={styles.badge}>
                            <Text style={[styles.badgeText, { color: badgeTextColor }]}>
                                {filterCount}
                            </Text>
                        </View>
                    )}
                </TactilePressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
    },
    divider: {
        width: 1,
        height: 18,
        backgroundColor: 'rgba(255, 255, 255, 0.16)',
        marginLeft: 4,
        marginRight: 6,
    },
    btnGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    actionBtn: {
        width: 28,
        height: 28,
        borderRadius: 8,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
    },
    sortDot: {
        position: 'absolute',
        top: 3,
        right: 3,
        width: 5,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: '#FFFFFF',
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: -4,
        minWidth: 14,
        height: 14,
        paddingHorizontal: 2,
        borderRadius: 7,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
    badgeText: {
        fontSize: 8.5,
        fontWeight: '900',
    },
});
