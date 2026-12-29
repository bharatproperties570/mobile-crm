import React from 'react';
import {
    ActivityIndicator,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { resolveThemeAccents } from '@/utils/themeAccents';
import { APP_MAX_WIDTH } from '@/utils/responsive';
import { TactilePressable } from '@/components/common/MotionPrimitives';

export function useSheetTheme() {
    const { theme, isDarkMode } = useTheme();
    const isDark =
        Boolean(isDarkMode) ||
        theme.background === '#121212' ||
        theme.background === '#0F172A';
    return {
        theme,
        isDark,
        sheetBg: isDark ? theme.card || '#181818' : '#FFFFFF',
        sheetBorder: isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0',
        primaryText: isDark ? '#FFFFFF' : '#0F172A',
        secondaryText: isDark ? '#CBD5E1' : theme.textSecondary || '#475569',
        mutedText: isDark ? '#94A3B8' : theme.textLight || '#64748B',
        subBoxBg: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC',
        subBoxBorder: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
    };
}

interface ActionSheetHeaderProps {
    title: string;
    subtitle?: string;
    accentColor?: string;
    icon?: string;
    initials?: string;
    onClose: () => void;
    accessibilityLabel?: string;
}

export function ActionSheetHeader({
    title,
    subtitle,
    accentColor,
    icon = 'apps',
    initials,
    onClose,
    accessibilityLabel = 'Close panel',
}: ActionSheetHeaderProps) {
    const themeCtx = useTheme();
    const { isDark, secondaryText } = useSheetTheme();
    const resolvedAccent = accentColor || resolveThemeAccents(themeCtx).primary;

    return (
        <View
            style={[
                actionSheetStyles.header,
                {
                    backgroundColor: resolvedAccent + (isDark ? '24' : '15'),
                    borderBottomColor: resolvedAccent + '30',
                },
            ]}
        >
            <View
                style={[
                    actionSheetStyles.headerAvatar,
                    { backgroundColor: resolvedAccent + (isDark ? '30' : '22') },
                ]}
            >
                {initials ? (
                    <Text style={[actionSheetStyles.headerInitials, { color: resolvedAccent }]}>
                        {initials}
                    </Text>
                ) : (
                    <Ionicons name={icon as any} size={19} color={resolvedAccent} />
                )}
            </View>
            <View style={{ flex: 1 }}>
                <Text
                    style={[
                        actionSheetStyles.headerTitle,
                        { color: isDark ? '#FFFFFF' : '#0F172A' },
                    ]}
                    numberOfLines={1}
                >
                    {title}
                </Text>
                {Boolean(subtitle) && (
                    <Text
                        style={[
                            actionSheetStyles.headerSub,
                            { color: isDark ? '#CBD5E1' : secondaryText },
                        ]}
                        numberOfLines={1}
                    >
                        {subtitle}
                    </Text>
                )}
            </View>
            <TactilePressable
                onPress={onClose}
                style={[
                    actionSheetStyles.closeBtn,
                    { backgroundColor: resolvedAccent + '20' },
                ]}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                scaleTo={0.92}
            >
                <Ionicons name="close" size={20} color={resolvedAccent} />
            </TactilePressable>
        </View>
    );
}

interface ActionGridTileProps {
    icon: string;
    label: string;
    color: string;
    onPress: () => void;
    active?: boolean;
    disabled?: boolean;
    loading?: boolean;
}

export function ActionGridTile({
    icon,
    label,
    color,
    onPress,
    active = false,
    disabled = false,
    loading = false,
}: ActionGridTileProps) {
    const { isDark, primaryText, subBoxBg, subBoxBorder } = useSheetTheme();

    return (
        <TactilePressable
            containerStyle={actionSheetStyles.tileWrap}
            style={[
                actionSheetStyles.tile,
                {
                    backgroundColor: active
                        ? color + (isDark ? '26' : '16')
                        : subBoxBg,
                    borderColor: active ? color : subBoxBorder,
                },
            ]}
            onPress={onPress}
            disabled={disabled}
            scaleTo={0.94}
        >
            <View
                style={[
                    actionSheetStyles.tileIconBox,
                    { backgroundColor: color + '18' },
                ]}
            >
                {loading ? (
                    <ActivityIndicator size="small" color={color} />
                ) : (
                    <Ionicons name={icon as any} size={21} color={color} />
                )}
            </View>
            <Text
                style={[
                    actionSheetStyles.tileLabel,
                    { color: active ? color : primaryText },
                ]}
                numberOfLines={1}
            >
                {label}
            </Text>
        </TactilePressable>
    );
}

export const actionSheetStyles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(11, 30, 61, 0.55)',
        justifyContent: 'flex-end',
    },
    sheetContainer: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingBottom: 30,
        overflow: 'hidden',
        maxHeight: '88%',
        width: '100%',
        maxWidth: APP_MAX_WIDTH,
        alignSelf: 'center',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 18,
        paddingVertical: 15,
        borderBottomWidth: 1,
        gap: 12,
    },
    headerAvatar: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerInitials: {
        fontSize: 14,
        fontWeight: '800',
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '800',
    },
    headerSub: {
        fontSize: 12,
        fontWeight: '600',
        marginTop: 2,
    },
    closeBtn: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sheetBody: {
        padding: 16,
    },
    actionGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'flex-start',
        gap: 10,
    },
    tileWrap: {
        width: '22.5%',
    },
    tile: {
        width: '100%',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 4,
        borderRadius: 16,
        borderWidth: 1,
    },
    tileIconBox: {
        width: 44,
        height: 44,
        borderRadius: 13,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 6,
    },
    tileLabel: {
        fontSize: 11,
        fontWeight: '700',
        textAlign: 'center',
    },
});
