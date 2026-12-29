import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface HeaderAddIconProps {
    icon: keyof typeof Ionicons.glyphMap;
    color?: string;
    size?: number;
    badgeBgColor?: string;
}

/**
 * Renders a page-specific entity icon paired with a crisp top-right "+" indicator,
 * matching the visual style of Contacts' `person-add-outline` action button.
 */
export default function HeaderAddIcon({
    icon,
    color = '#FFFFFF',
    size = 18,
    badgeBgColor = '#2563EB',
}: HeaderAddIconProps) {
    return (
        <View style={styles.wrap} pointerEvents="none">
            <Ionicons name={icon} size={size} color={color} style={styles.baseIcon} />
            <View style={[styles.plusBadge, { backgroundColor: badgeBgColor }]}>
                <Ionicons name="add" size={11} color={color} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        width: 24,
        height: 22,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
    },
    baseIcon: {
        marginRight: 3,
        marginTop: 2,
    },
    plusBadge: {
        position: 'absolute',
        top: -2,
        right: -2,
        width: 12,
        height: 12,
        borderRadius: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
