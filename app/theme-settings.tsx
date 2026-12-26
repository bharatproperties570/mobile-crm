import React from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity } from 'react-native';
import { useRouter, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import FormHeroHeader from '@/components/form/FormHeroHeader';
import { FormSectionHeader, useFormTheme } from '@/components/form/FormPrimitives';
import ThemeColorPicker from '@/components/theme/ThemeColorPicker';

export default function ThemeSettingsScreen() {
    const router = useRouter();
    const navigation = useNavigation();
    const themeCtx = useTheme() as any;
    const ft = useFormTheme();

    const { isDarkMode, toggleTheme, theme } = themeCtx;
    const paletteId = themeCtx.paletteId || 'default';
    const activePalette = themeCtx.activePalette || {
        id: 'default',
        name: 'Default',
        swatch: '#2563EB',
        primary: '#2563EB',
    };
    const dayAutoThemeEnabled = Boolean(themeCtx.dayAutoThemeEnabled);
    const setDayAutoThemeEnabled = themeCtx.setDayAutoThemeEnabled || (() => {});
    const setCustomColor = themeCtx.setCustomColor || (() => {});
    const resetToDefaultTheme = themeCtx.resetToDefaultTheme || (() => {});
    const daySchedule: any[] = themeCtx.daySchedule || [];
    const todaySchedule = daySchedule.find((d) => d.isToday);

    const activeHex =
        paletteId === 'default'
            ? activePalette.primary || '#2563EB'
            : activePalette.swatch || activePalette.primary || theme?.primary || '#2563EB';
    const isCustomActive = !dayAutoThemeEnabled && paletteId === 'custom';

    const handleBack = () => {
        if (navigation.canGoBack()) {
            router.back();
        } else {
            router.replace('/settings');
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: ft.pageBg }]}>
            <FormHeroHeader
                title="Theme"
                subtitle="Appearance, Auto Schedule & Custom Color"
                badgeLabel="APPEARANCE"
                onBack={handleBack}
            />

            <ScrollView
                style={styles.content}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
            >
                {/* 1. Dark Mode + 2. 7-Day Auto Theme */}
                <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                    <FormSectionHeader
                        title="Display & Auto Schedule"
                        icon="contrast-outline"
                        color={ft.accentBlueSolid}
                    />

                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={toggleTheme}
                        style={[styles.toggleRow, { borderBottomColor: ft.cardBorder }]}
                    >
                        <View style={[styles.iconBox, { backgroundColor: (isDarkMode ? '#E2E8F0' : '#1E293B') + '15' }]}>
                            <Ionicons name="moon-outline" size={20} color={isDarkMode ? '#E2E8F0' : '#1E293B'} />
                        </View>
                        <View style={styles.rowTextCol}>
                            <Text style={[styles.rowTitle, { color: ft.primaryText }]}>Dark Mode</Text>
                            <Text style={[styles.rowSub, { color: ft.mutedText }]}>
                                {isDarkMode ? 'Dark surface active' : 'Light surface active'}
                            </Text>
                        </View>
                        <Switch
                            value={Boolean(isDarkMode)}
                            onValueChange={toggleTheme}
                            trackColor={{ true: ft.accentBlueSolid, false: ft.cardBorder }}
                            accessibilityLabel="Toggle dark mode"
                        />
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => setDayAutoThemeEnabled(!dayAutoThemeEnabled)}
                        style={[styles.toggleRow, styles.lastToggleRow]}
                    >
                        <View style={[styles.iconBox, { backgroundColor: ft.accentSoft }]}>
                            <Ionicons name="calendar-outline" size={20} color={ft.accentBlueSolid} />
                        </View>
                        <View style={styles.rowTextCol}>
                            <Text style={[styles.rowTitle, { color: ft.primaryText }]}>7-Day Auto Theme</Text>
                            <Text style={[styles.rowSub, { color: ft.mutedText }]}>
                                {dayAutoThemeEnabled
                                    ? `On · Today (${todaySchedule?.dayName || 'Auto'}): ${activePalette.name}`
                                    : 'Off · Default color activates when turned off'}
                            </Text>
                        </View>
                        <Switch
                            value={dayAutoThemeEnabled}
                            onValueChange={setDayAutoThemeEnabled}
                            trackColor={{ true: ft.accentBlueSolid, false: ft.cardBorder }}
                            accessibilityLabel="Toggle day-wise auto theme"
                        />
                    </TouchableOpacity>
                </View>

                {/* 3. Custom App Theme Color Picker */}
                <View style={[styles.card, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
                    <FormSectionHeader
                        title="App Theme Color"
                        icon="color-palette-outline"
                        color={ft.accentBlueSolid}
                    />
                    <Text style={[styles.pickerHint, { color: ft.mutedText }]}>
                        {dayAutoThemeEnabled
                            ? '7-Day Auto Theme is active. Applying a custom color will switch to manual mode.'
                            : isCustomActive
                                ? `Custom color active (${activeHex})`
                                : 'Default CRM theme is active. Pick any custom color below.'}
                    </Text>

                    <ThemeColorPicker
                        activeHex={activeHex}
                        isCustomActive={isCustomActive}
                        isDarkMode={Boolean(isDarkMode)}
                        textColor={ft.primaryText}
                        textLightColor={ft.mutedText}
                        borderColor={ft.cardBorder}
                        inputBg={ft.inputBg}
                        onSelectColor={(hex) => setCustomColor(hex)}
                        onResetDefault={() => resetToDefaultTheme()}
                    />
                </View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { flex: 1 },
    scrollContent: { padding: 16, paddingBottom: 40, gap: 16 },
    card: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
    },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
    },
    lastToggleRow: {
        borderBottomWidth: 0,
        paddingBottom: 2,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
    },
    rowTextCol: {
        flex: 1,
        marginLeft: 12,
        marginRight: 8,
    },
    rowTitle: {
        fontSize: 15,
        fontWeight: '700',
    },
    rowSub: {
        fontSize: 12,
        fontWeight: '500',
        marginTop: 2,
    },
    pickerHint: {
        fontSize: 12,
        fontWeight: '500',
        marginBottom: 12,
        lineHeight: 17,
    },
});
