import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { AppState, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from "@/services/storage";
import { buildCustomPaletteDefinition, normalizeHexColor } from "@/utils/themeColor";

export type ThemePaletteId =
    | 'default'
    | 'gold'
    | 'grey'
    | 'violet'
    | 'green'
    | 'yellow'
    | 'white-pink'
    | 'blue'
    | 'custom';

export interface ThemePaletteDefinition {
    id: ThemePaletteId;
    name: string;
    swatch: string;
    swatchSecondary?: string;
    primary: string;
    primaryDark: string;
    primaryOnDark: string;
    primaryLight: string;
    primarySoftDark: string;
    primaryBorderLight: string;
    primaryBorderDark: string;
    heroBg: string;
    heroGlow: string;
    heroBadgeBg: string;
    heroBadgeBorder: string;
    heroBadgeText: string;
    onPrimary: string;
    pageBgLight?: string;
}

export interface DayThemeScheduleEntry {
    dayIndex: number; // 0 = Sun ... 6 = Sat
    dayName: string;
    shortDay: string;
    paletteId: ThemePaletteId;
}

export const THEME_PALETTES: readonly ThemePaletteDefinition[] = [
    {
        id: 'default',
        name: 'Default',
        swatch: '#0B1E3D',
        swatchSecondary: '#2563EB',
        primary: '#2563EB',
        primaryDark: '#1D4ED8',
        primaryOnDark: '#60A5FA',
        primaryLight: '#EFF6FF',
        primarySoftDark: 'rgba(37, 99, 235, 0.20)',
        primaryBorderLight: '#BFDBFE',
        primaryBorderDark: 'rgba(96, 165, 250, 0.35)',
        heroBg: '#0B1E3D',
        heroGlow: 'rgba(59, 130, 246, 0.14)',
        heroBadgeBg: 'rgba(96, 165, 250, 0.22)',
        heroBadgeBorder: 'rgba(147, 197, 253, 0.35)',
        heroBadgeText: '#DBEAFE',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'gold',
        name: 'Gold',
        swatch: '#D4AF37',
        primary: '#B45309',
        primaryDark: '#92400E',
        primaryOnDark: '#FBBF24',
        primaryLight: '#FFFBEB',
        primarySoftDark: 'rgba(217, 119, 6, 0.22)',
        primaryBorderLight: '#FDE68A',
        primaryBorderDark: 'rgba(251, 191, 36, 0.38)',
        heroBg: '#311B05',
        heroGlow: 'rgba(212, 175, 55, 0.22)',
        heroBadgeBg: 'rgba(251, 191, 36, 0.22)',
        heroBadgeBorder: 'rgba(252, 211, 77, 0.40)',
        heroBadgeText: '#FEF3C7',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'grey',
        name: 'Grey',
        swatch: '#6B7280',
        primary: '#4B5563',
        primaryDark: '#374151',
        primaryOnDark: '#9CA3AF',
        primaryLight: '#F3F4F6',
        primarySoftDark: 'rgba(156, 163, 175, 0.20)',
        primaryBorderLight: '#D1D5DB',
        primaryBorderDark: 'rgba(156, 163, 175, 0.35)',
        heroBg: '#1F2937',
        heroGlow: 'rgba(156, 163, 175, 0.18)',
        heroBadgeBg: 'rgba(156, 163, 175, 0.22)',
        heroBadgeBorder: 'rgba(209, 213, 219, 0.35)',
        heroBadgeText: '#F3F4F6',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'violet',
        name: 'Violet',
        swatch: '#7C3AED',
        primary: '#7C3AED',
        primaryDark: '#6D28D9',
        primaryOnDark: '#A78BFA',
        primaryLight: '#F5F3FF',
        primarySoftDark: 'rgba(139, 92, 246, 0.22)',
        primaryBorderLight: '#DDD6FE',
        primaryBorderDark: 'rgba(167, 139, 250, 0.35)',
        heroBg: '#2E1065',
        heroGlow: 'rgba(167, 139, 250, 0.20)',
        heroBadgeBg: 'rgba(167, 139, 250, 0.24)',
        heroBadgeBorder: 'rgba(196, 181, 253, 0.38)',
        heroBadgeText: '#EDE9FE',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'green',
        name: 'Green',
        swatch: '#10B981',
        primary: '#059669',
        primaryDark: '#047857',
        primaryOnDark: '#34D399',
        primaryLight: '#ECFDF5',
        primarySoftDark: 'rgba(16, 185, 129, 0.20)',
        primaryBorderLight: '#A7F3D0',
        primaryBorderDark: 'rgba(52, 211, 153, 0.35)',
        heroBg: '#064E3B',
        heroGlow: 'rgba(52, 211, 153, 0.18)',
        heroBadgeBg: 'rgba(52, 211, 153, 0.22)',
        heroBadgeBorder: 'rgba(110, 231, 183, 0.35)',
        heroBadgeText: '#D1FAE5',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'yellow',
        name: 'Yellow',
        swatch: '#EAB308',
        primary: '#CA8A04',
        primaryDark: '#A16207',
        primaryOnDark: '#FACC15',
        primaryLight: '#FEFCE8',
        primarySoftDark: 'rgba(250, 204, 21, 0.20)',
        primaryBorderLight: '#FDE047',
        primaryBorderDark: 'rgba(250, 204, 21, 0.38)',
        heroBg: '#422006',
        heroGlow: 'rgba(250, 204, 21, 0.22)',
        heroBadgeBg: 'rgba(250, 204, 21, 0.22)',
        heroBadgeBorder: 'rgba(253, 224, 71, 0.40)',
        heroBadgeText: '#FEF08A',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'white-pink',
        name: 'White / Pink',
        swatch: '#EC4899',
        swatchSecondary: '#FFFFFF',
        primary: '#DB2777',
        primaryDark: '#BE185D',
        primaryOnDark: '#F472B6',
        primaryLight: '#FDF2F8',
        primarySoftDark: 'rgba(236, 72, 153, 0.20)',
        primaryBorderLight: '#FBCFE8',
        primaryBorderDark: 'rgba(244, 114, 182, 0.38)',
        heroBg: '#500724',
        heroGlow: 'rgba(244, 114, 182, 0.22)',
        heroBadgeBg: 'rgba(244, 114, 182, 0.24)',
        heroBadgeBorder: 'rgba(251, 207, 232, 0.40)',
        heroBadgeText: '#FCE7F3',
        onPrimary: '#FFFFFF',
        pageBgLight: '#FDF4F8',
    },
    {
        id: 'blue',
        name: 'Blue',
        swatch: '#0284C7',
        primary: '#0284C7',
        primaryDark: '#0369A1',
        primaryOnDark: '#38BDF8',
        primaryLight: '#F0F9FF',
        primarySoftDark: 'rgba(14, 165, 233, 0.22)',
        primaryBorderLight: '#BAE6FD',
        primaryBorderDark: 'rgba(56, 189, 248, 0.35)',
        heroBg: '#0C4A6E',
        heroGlow: 'rgba(56, 189, 248, 0.20)',
        heroBadgeBg: 'rgba(56, 189, 248, 0.22)',
        heroBadgeBorder: 'rgba(125, 211, 252, 0.38)',
        heroBadgeText: '#E0F2FE',
        onPrimary: '#FFFFFF',
    },
] as const;

/**
 * Built-in Monday–Sunday weekday color schedule:
 * Mon: Grey, Tue: Violet, Wed: Green, Thu: Yellow, Fri: White/Pink, Sat: Blue, Sun: Gold.
 */
export const DAY_THEME_SCHEDULE: readonly DayThemeScheduleEntry[] = [
    { dayIndex: 1, dayName: 'Monday', shortDay: 'Mon', paletteId: 'grey' },
    { dayIndex: 2, dayName: 'Tuesday', shortDay: 'Tue', paletteId: 'violet' },
    { dayIndex: 3, dayName: 'Wednesday', shortDay: 'Wed', paletteId: 'green' },
    { dayIndex: 4, dayName: 'Thursday', shortDay: 'Thu', paletteId: 'yellow' },
    { dayIndex: 5, dayName: 'Friday', shortDay: 'Fri', paletteId: 'white-pink' },
    { dayIndex: 6, dayName: 'Saturday', shortDay: 'Sat', paletteId: 'blue' },
    { dayIndex: 0, dayName: 'Sunday', shortDay: 'Sun', paletteId: 'gold' },
] as const;

export const DEFAULT_THEME_PALETTE_ID: ThemePaletteId = 'default';
export const DEFAULT_CUSTOM_COLOR_HEX = '#2563EB';
const THEME_PALETTE_STORAGE_KEY = 'themePaletteId';
const THEME_DAY_AUTO_STORAGE_KEY = 'themeDayAutoEnabled';
const THEME_CUSTOM_COLOR_STORAGE_KEY = 'themeCustomColor';

const LEGACY_PALETTE_ALIASES: Record<string, ThemePaletteId> = {
    'royal-blue': 'default',
    emerald: 'green',
    'ocean-teal': 'blue',
    'deep-indigo': 'violet',
    'royal-purple': 'violet',
    'luxury-amber': 'gold',
    'crimson-rose': 'white-pink',
};

const PALETTE_MAP = new Map<ThemePaletteId, ThemePaletteDefinition>(
    THEME_PALETTES.map((p) => [p.id, p])
);

function normalizePaletteId(id?: string | null): ThemePaletteId | null {
    if (!id) return null;
    if (id === 'custom') return 'custom';
    if (PALETTE_MAP.has(id as ThemePaletteId)) return id as ThemePaletteId;
    if (id in LEGACY_PALETTE_ALIASES) return LEGACY_PALETTE_ALIASES[id];
    return null;
}

function getPaletteById(id?: string | null, customColorHex?: string | null): ThemePaletteDefinition {
    const normalized = normalizePaletteId(id);
    if (normalized === 'custom') {
        return buildCustomPaletteDefinition(customColorHex || DEFAULT_CUSTOM_COLOR_HEX);
    }
    if (normalized && PALETTE_MAP.has(normalized)) {
        return PALETTE_MAP.get(normalized)!;
    }
    return PALETTE_MAP.get(DEFAULT_THEME_PALETTE_ID)!;
}

export function getPaletteIdForDayIndex(dayIndex: number): ThemePaletteId {
    return (
        DAY_THEME_SCHEDULE.find((entry) => entry.dayIndex === dayIndex)?.paletteId ||
        DEFAULT_THEME_PALETTE_ID
    );
}

export function getPaletteIdForDate(date: Date = new Date()): ThemePaletteId {
    return getPaletteIdForDayIndex(date.getDay());
}

export const Colors = {
    light: {
        background: '#F8FAFC',
        card: '#FFFFFF',
        cardBg: '#FFFFFF',
        glassBg: 'rgba(255, 255, 255, 0.85)',
        glassBorder: 'rgba(255, 255, 255, 0.6)',
        text: '#0F172A',
        textPrimary: '#1E293B',
        textSecondary: '#64748B',
        textMuted: '#94A3B8',
        textLight: '#94A3B8',
        border: '#F1F5F9',
        borderStrong: '#E2E8F0',
        primary: '#2563EB',
        primaryDark: '#1D4ED8',
        primaryLight: '#EFF6FF',
        accent: '#EEF2FF',
        accentText: '#2563EB',
        borderFocus: '#BFDBFE',
        heroBg: '#0B1E3D',
        heroGlow: 'rgba(59, 130, 246, 0.14)',
        heroBadgeBg: 'rgba(96, 165, 250, 0.22)',
        heroBadgeBorder: 'rgba(147, 197, 253, 0.35)',
        heroBadgeText: '#DBEAFE',
        onPrimary: '#FFFFFF',
        tabActive: '#2563EB',
        success: '#1DB954',
        warning: '#F59E0B',
        danger: '#EF4444',
        error: '#EF4444',
        inputBg: '#F1F5F9',
    },
    dark: {
        background: '#121212',
        card: '#181818',
        cardBg: '#181818',
        glassBg: 'rgba(24, 24, 24, 0.8)',
        glassBorder: 'rgba(255, 255, 255, 0.1)',
        text: '#FFFFFF',
        textPrimary: '#FFFFFF',
        textSecondary: '#D1D1D1',
        textMuted: '#A0A0A0',
        textLight: '#808080',
        border: 'rgba(255, 255, 255, 0.08)',
        borderStrong: 'rgba(255, 255, 255, 0.15)',
        primary: '#2563EB',
        primaryDark: '#1D4ED8',
        primaryLight: 'rgba(37, 99, 235, 0.20)',
        accent: '#282828',
        accentText: '#60A5FA',
        borderFocus: 'rgba(96, 165, 250, 0.35)',
        heroBg: '#0B1E3D',
        heroGlow: 'rgba(59, 130, 246, 0.14)',
        heroBadgeBg: 'rgba(96, 165, 250, 0.22)',
        heroBadgeBorder: 'rgba(147, 197, 253, 0.35)',
        heroBadgeText: '#DBEAFE',
        onPrimary: '#FFFFFF',
        tabActive: '#60A5FA',
        success: '#1DB954',
        warning: '#F59E0B',
        danger: '#E91429',
        error: '#E91429',
        inputBg: '#282828',
    }
};

export type AppThemeTokens = typeof Colors.light;

export function buildThemeTokens(
    isDarkMode: boolean,
    paletteId: ThemePaletteId,
    customColorHex?: string | null
): AppThemeTokens {
    const base = isDarkMode ? Colors.dark : Colors.light;
    const p = getPaletteById(paletteId, customColorHex);
    return {
        ...base,
        background: !isDarkMode && p.pageBgLight ? p.pageBgLight : base.background,
        primary: p.primary,
        primaryDark: p.primaryDark,
        primaryLight: isDarkMode ? p.primarySoftDark : p.primaryLight,
        accent: isDarkMode ? base.accent : p.primaryLight,
        accentText: isDarkMode ? p.primaryOnDark : p.primary,
        borderFocus: isDarkMode ? p.primaryBorderDark : p.primaryBorderLight,
        heroBg: p.heroBg,
        heroGlow: p.heroGlow,
        heroBadgeBg: p.heroBadgeBg,
        heroBadgeBorder: p.heroBadgeBorder,
        heroBadgeText: p.heroBadgeText,
        onPrimary: p.onPrimary,
        tabActive: isDarkMode ? p.primaryOnDark : p.primary,
    };
}

export interface DayThemeScheduleItem extends DayThemeScheduleEntry {
    palette: ThemePaletteDefinition;
    isToday: boolean;
}

interface ThemeContextType {
    isDarkMode: boolean;
    toggleTheme: () => void;
    paletteId: ThemePaletteId;
    manualPaletteId: ThemePaletteId;
    customColor: string;
    activePalette: ThemePaletteDefinition;
    palettes: readonly ThemePaletteDefinition[];
    setPalette: (id: ThemePaletteId) => void;
    setCustomColor: (hex: string) => void;
    resetToDefaultTheme: () => void;
    dayAutoThemeEnabled: boolean;
    setDayAutoThemeEnabled: (enabled: boolean) => void;
    toggleDayAutoTheme: () => void;
    currentDayIndex: number;
    daySchedule: readonly DayThemeScheduleItem[];
    theme: AppThemeTokens;
}

export const SPACING = {
    outer: 20,
    card: 24,
    section: 28,
    field: 20,
    inputHeight: 56,
};

/**
 * Safely reads palette-aware accent tokens from `useTheme()`, falling back to
 * canonical Royal Blue defaults if a legacy mock provides `{ primary: '#1DB954' }`
 * without multi-palette tokens (`paletteId`, `tabActive`, `heroBg`).
 */
export function resolveThemeAccents(themeCtx: any) {
    const t = themeCtx?.theme || {};
    const isDark =
        Boolean(themeCtx?.isDarkMode) ||
        t.background === '#121212' ||
        t.background === '#0F172A' ||
        t.background === '#000000';
    const hasPalette = Boolean(themeCtx?.paletteId || t.tabActive || t.heroBg);

    const primary = hasPalette ? (t.primary || '#2563EB') : '#2563EB';
    const primaryTint = hasPalette
        ? (t.tabActive || t.accentText || primary)
        : (isDark ? '#60A5FA' : '#2563EB');

    return {
        isDark,
        primary,
        primaryTint,
        primarySoft: hasPalette
            ? (t.primaryLight || (isDark ? 'rgba(37, 99, 235, 0.20)' : '#EFF6FF'))
            : (isDark ? 'rgba(37, 99, 235, 0.20)' : '#EFF6FF'),
        borderFocus: hasPalette
            ? (t.borderFocus || (isDark ? 'rgba(96, 165, 250, 0.35)' : '#BFDBFE'))
            : (isDark ? 'rgba(96, 165, 250, 0.35)' : '#BFDBFE'),
        heroBg: t.heroBg || '#0B1E3D',
        heroGlow: t.heroGlow || 'rgba(59, 130, 246, 0.14)',
        heroBadgeBg: t.heroBadgeBg || 'rgba(96, 165, 250, 0.22)',
        heroBadgeBorder: t.heroBadgeBorder || 'rgba(147, 197, 253, 0.35)',
        heroBadgeText: t.heroBadgeText || '#DBEAFE',
    };
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const systemColorScheme = useColorScheme();
    const [isDarkMode, setIsDarkMode] = useState(systemColorScheme === 'dark');
    const [manualPaletteId, setManualPaletteId] = useState<ThemePaletteId>(DEFAULT_THEME_PALETTE_ID);
    const [customColor, setCustomColorState] = useState<string>(DEFAULT_CUSTOM_COLOR_HEX);
    const [dayAutoThemeEnabled, setDayAutoThemeState] = useState<boolean>(false);
    const [currentDayIndex, setCurrentDayIndex] = useState<number>(() => new Date().getDay());

    useEffect(() => {
        loadTheme();
    }, []);

    useEffect(() => {
        const syncDay = () => {
            const today = new Date().getDay();
            setCurrentDayIndex((prev) => (prev === today ? prev : today));
        };

        const sub = AppState.addEventListener?.('change', (nextState) => {
            if (nextState === 'active') syncDay();
        });

        let interval: ReturnType<typeof setInterval> | null = null;
        if (dayAutoThemeEnabled) {
            syncDay();
            interval = setInterval(syncDay, 60_000);
        }

        return () => {
            sub?.remove?.();
            if (interval) clearInterval(interval);
        };
    }, [dayAutoThemeEnabled]);

    const readThemePref = async (key: string): Promise<string | null> => {
        const fastVal = await AsyncStorage.getItem(key).catch(() => null);
        if (fastVal !== null) return fastVal;
        const legacyVal = await storage.getItem(key).catch(() => null);
        if (legacyVal !== null) {
            AsyncStorage.setItem(key, legacyVal).catch(() => {});
        }
        return legacyVal;
    };

    const loadTheme = async () => {
        const [savedMode, savedPalette, savedDayAuto, savedCustomColor] = await Promise.all([
            readThemePref('isDarkMode'),
            readThemePref(THEME_PALETTE_STORAGE_KEY),
            readThemePref(THEME_DAY_AUTO_STORAGE_KEY),
            readThemePref(THEME_CUSTOM_COLOR_STORAGE_KEY),
        ]);
        if (savedMode !== null) {
            setIsDarkMode(savedMode === 'true');
        }
        const normalizedHex = normalizeHexColor(savedCustomColor);
        if (normalizedHex) {
            setCustomColorState(normalizedHex);
        }
        const normalized = normalizePaletteId(savedPalette);
        if (normalized) {
            setManualPaletteId(normalized);
        }
        if (savedDayAuto !== null) {
            setDayAutoThemeState(savedDayAuto === 'true');
        }
    };

    const toggleTheme = useCallback(async () => {
        const newValue = !isDarkMode;
        setIsDarkMode(newValue);
        await AsyncStorage.setItem('isDarkMode', String(newValue)).catch(() => {});
    }, [isDarkMode]);

    const setPalette = useCallback(async (id: ThemePaletteId) => {
        const normalized = normalizePaletteId(id);
        if (!normalized) return;
        setManualPaletteId(normalized);
        setDayAutoThemeState(false);
        await Promise.all([
            AsyncStorage.setItem(THEME_PALETTE_STORAGE_KEY, normalized).catch(() => {}),
            AsyncStorage.setItem(THEME_DAY_AUTO_STORAGE_KEY, 'false').catch(() => {}),
        ]);
    }, []);

    const setCustomColor = useCallback(async (hex: string) => {
        const cleanHex = normalizeHexColor(hex);
        if (!cleanHex) return;
        setCustomColorState(cleanHex);
        setManualPaletteId('custom');
        setDayAutoThemeState(false);
        await Promise.all([
            AsyncStorage.setItem(THEME_CUSTOM_COLOR_STORAGE_KEY, cleanHex).catch(() => {}),
            AsyncStorage.setItem(THEME_PALETTE_STORAGE_KEY, 'custom').catch(() => {}),
            AsyncStorage.setItem(THEME_DAY_AUTO_STORAGE_KEY, 'false').catch(() => {}),
        ]);
    }, []);

    const resetToDefaultTheme = useCallback(async () => {
        setManualPaletteId(DEFAULT_THEME_PALETTE_ID);
        setDayAutoThemeState(false);
        await Promise.all([
            AsyncStorage.setItem(THEME_PALETTE_STORAGE_KEY, DEFAULT_THEME_PALETTE_ID).catch(() => {}),
            AsyncStorage.setItem(THEME_DAY_AUTO_STORAGE_KEY, 'false').catch(() => {}),
        ]);
    }, []);

    const setDayAutoThemeEnabled = useCallback(async (enabled: boolean) => {
        setDayAutoThemeState(enabled);
        if (enabled) {
            setCurrentDayIndex(new Date().getDay());
            await AsyncStorage.setItem(THEME_DAY_AUTO_STORAGE_KEY, 'true').catch(() => {});
            return;
        }
        // Turning 7-day auto theme OFF cleanly restores the default theme color
        setManualPaletteId(DEFAULT_THEME_PALETTE_ID);
        await Promise.all([
            AsyncStorage.setItem(THEME_DAY_AUTO_STORAGE_KEY, 'false').catch(() => {}),
            AsyncStorage.setItem(THEME_PALETTE_STORAGE_KEY, DEFAULT_THEME_PALETTE_ID).catch(() => {}),
        ]);
    }, []);

    const toggleDayAutoTheme = useCallback(() => {
        setDayAutoThemeEnabled(!dayAutoThemeEnabled);
    }, [dayAutoThemeEnabled, setDayAutoThemeEnabled]);

    const effectivePaletteId: ThemePaletteId = useMemo(
        () => (dayAutoThemeEnabled ? getPaletteIdForDayIndex(currentDayIndex) : manualPaletteId),
        [dayAutoThemeEnabled, currentDayIndex, manualPaletteId]
    );

    const activePalette = useMemo(
        () => getPaletteById(effectivePaletteId, customColor),
        [effectivePaletteId, customColor]
    );

    const daySchedule = useMemo<readonly DayThemeScheduleItem[]>(
        () =>
            DAY_THEME_SCHEDULE.map((entry) => ({
                ...entry,
                palette: getPaletteById(entry.paletteId),
                isToday: entry.dayIndex === currentDayIndex,
            })),
        [currentDayIndex]
    );

    const theme = useMemo(
        () => buildThemeTokens(isDarkMode, effectivePaletteId, customColor),
        [isDarkMode, effectivePaletteId, customColor]
    );

    const value = useMemo<ThemeContextType>(
        () => ({
            isDarkMode,
            toggleTheme,
            paletteId: effectivePaletteId,
            manualPaletteId,
            customColor,
            activePalette,
            palettes: THEME_PALETTES,
            setPalette,
            setCustomColor,
            resetToDefaultTheme,
            dayAutoThemeEnabled,
            setDayAutoThemeEnabled,
            toggleDayAutoTheme,
            currentDayIndex,
            daySchedule,
            theme,
        }),
        [
            isDarkMode,
            toggleTheme,
            effectivePaletteId,
            manualPaletteId,
            customColor,
            activePalette,
            setPalette,
            setCustomColor,
            resetToDefaultTheme,
            dayAutoThemeEnabled,
            setDayAutoThemeEnabled,
            toggleDayAutoTheme,
            currentDayIndex,
            daySchedule,
            theme,
        ]
    );

    return (
        <ThemeContext.Provider value={value}>
            {children}
        </ThemeContext.Provider>
    );
}

export const useTheme = () => {
    const context = useContext(ThemeContext);
    if (!context) throw new Error('useTheme must be used within ThemeProvider');
    return context;
};
