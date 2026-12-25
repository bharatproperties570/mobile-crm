import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { storage } from "@/services/storage";

export type ThemePaletteId =
    | 'royal-blue'
    | 'emerald'
    | 'ocean-teal'
    | 'deep-indigo'
    | 'royal-purple'
    | 'luxury-amber'
    | 'crimson-rose';

export interface ThemePaletteDefinition {
    id: ThemePaletteId;
    name: string;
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
}

export const THEME_PALETTES: readonly ThemePaletteDefinition[] = [
    {
        id: 'royal-blue',
        name: 'Royal Blue',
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
        id: 'emerald',
        name: 'Emerald',
        primary: '#10B981',
        primaryDark: '#059669',
        primaryOnDark: '#34D399',
        primaryLight: '#ECFDF5',
        primarySoftDark: 'rgba(16, 185, 129, 0.20)',
        primaryBorderLight: '#A7F3D0',
        primaryBorderDark: 'rgba(52, 211, 153, 0.35)',
        heroBg: '#063326',
        heroGlow: 'rgba(16, 185, 129, 0.16)',
        heroBadgeBg: 'rgba(52, 211, 153, 0.20)',
        heroBadgeBorder: 'rgba(110, 231, 183, 0.35)',
        heroBadgeText: '#D1FAE5',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'ocean-teal',
        name: 'Ocean Teal',
        primary: '#0D9488',
        primaryDark: '#0F766E',
        primaryOnDark: '#2DD4BF',
        primaryLight: '#F0FDFA',
        primarySoftDark: 'rgba(13, 148, 136, 0.20)',
        primaryBorderLight: '#99F6E4',
        primaryBorderDark: 'rgba(45, 212, 191, 0.35)',
        heroBg: '#083333',
        heroGlow: 'rgba(20, 184, 166, 0.16)',
        heroBadgeBg: 'rgba(45, 212, 191, 0.20)',
        heroBadgeBorder: 'rgba(94, 234, 212, 0.35)',
        heroBadgeText: '#CCFBF1',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'deep-indigo',
        name: 'Deep Indigo',
        primary: '#4F46E5',
        primaryDark: '#4338CA',
        primaryOnDark: '#818CF8',
        primaryLight: '#EEF2FF',
        primarySoftDark: 'rgba(79, 70, 229, 0.22)',
        primaryBorderLight: '#C7D2FE',
        primaryBorderDark: 'rgba(129, 140, 248, 0.35)',
        heroBg: '#191642',
        heroGlow: 'rgba(99, 102, 241, 0.18)',
        heroBadgeBg: 'rgba(129, 140, 248, 0.22)',
        heroBadgeBorder: 'rgba(165, 180, 252, 0.35)',
        heroBadgeText: '#E0E7FF',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'royal-purple',
        name: 'Royal Purple',
        primary: '#7C3AED',
        primaryDark: '#6D28D9',
        primaryOnDark: '#A78BFA',
        primaryLight: '#F5F3FF',
        primarySoftDark: 'rgba(124, 58, 237, 0.22)',
        primaryBorderLight: '#DDD6FE',
        primaryBorderDark: 'rgba(167, 139, 250, 0.35)',
        heroBg: '#25104A',
        heroGlow: 'rgba(139, 92, 246, 0.18)',
        heroBadgeBg: 'rgba(167, 139, 250, 0.22)',
        heroBadgeBorder: 'rgba(196, 181, 253, 0.35)',
        heroBadgeText: '#EDE9FE',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'luxury-amber',
        name: 'Luxury Gold',
        primary: '#D97706',
        primaryDark: '#B45309',
        primaryOnDark: '#FBBF24',
        primaryLight: '#FFFBEB',
        primarySoftDark: 'rgba(217, 119, 6, 0.22)',
        primaryBorderLight: '#FDE68A',
        primaryBorderDark: 'rgba(251, 191, 36, 0.35)',
        heroBg: '#361A06',
        heroGlow: 'rgba(245, 158, 11, 0.16)',
        heroBadgeBg: 'rgba(251, 191, 36, 0.22)',
        heroBadgeBorder: 'rgba(252, 211, 77, 0.35)',
        heroBadgeText: '#FEF3C7',
        onPrimary: '#FFFFFF',
    },
    {
        id: 'crimson-rose',
        name: 'Crimson Rose',
        primary: '#E11D48',
        primaryDark: '#BE123C',
        primaryOnDark: '#FB7185',
        primaryLight: '#FFF1F2',
        primarySoftDark: 'rgba(225, 29, 72, 0.22)',
        primaryBorderLight: '#FECDD3',
        primaryBorderDark: 'rgba(251, 113, 133, 0.35)',
        heroBg: '#3B0818',
        heroGlow: 'rgba(244, 63, 94, 0.16)',
        heroBadgeBg: 'rgba(251, 113, 133, 0.22)',
        heroBadgeBorder: 'rgba(253, 164, 175, 0.35)',
        heroBadgeText: '#FFE4E6',
        onPrimary: '#FFFFFF',
    },
] as const;

export const DEFAULT_THEME_PALETTE_ID: ThemePaletteId = 'royal-blue';
const THEME_PALETTE_STORAGE_KEY = 'themePaletteId';

const PALETTE_MAP = new Map<ThemePaletteId, ThemePaletteDefinition>(
    THEME_PALETTES.map((p) => [p.id, p])
);

function getPaletteById(id?: string | null): ThemePaletteDefinition {
    if (id && PALETTE_MAP.has(id as ThemePaletteId)) {
        return PALETTE_MAP.get(id as ThemePaletteId)!;
    }
    return PALETTE_MAP.get(DEFAULT_THEME_PALETTE_ID)!;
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
    paletteId: ThemePaletteId
): AppThemeTokens {
    const base = isDarkMode ? Colors.dark : Colors.light;
    const p = getPaletteById(paletteId);
    return {
        ...base,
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

interface ThemeContextType {
    isDarkMode: boolean;
    toggleTheme: () => void;
    paletteId: ThemePaletteId;
    activePalette: ThemePaletteDefinition;
    palettes: readonly ThemePaletteDefinition[];
    setPalette: (id: ThemePaletteId) => void;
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
    const [paletteId, setPaletteId] = useState<ThemePaletteId>(DEFAULT_THEME_PALETTE_ID);

    useEffect(() => {
        loadTheme();
    }, []);

    const loadTheme = async () => {
        const [savedMode, savedPalette] = await Promise.all([
            storage.getItem('isDarkMode').catch(() => null),
            storage.getItem(THEME_PALETTE_STORAGE_KEY).catch(() => null),
        ]);
        if (savedMode !== null) {
            setIsDarkMode(savedMode === 'true');
        }
        if (savedPalette && PALETTE_MAP.has(savedPalette as ThemePaletteId)) {
            setPaletteId(savedPalette as ThemePaletteId);
        }
    };

    const toggleTheme = async () => {
        const newValue = !isDarkMode;
        setIsDarkMode(newValue);
        await storage.setItem('isDarkMode', String(newValue));
    };

    const setPalette = async (id: ThemePaletteId) => {
        if (!PALETTE_MAP.has(id)) return;
        setPaletteId(id);
        await storage.setItem(THEME_PALETTE_STORAGE_KEY, id);
    };

    const activePalette = useMemo(() => getPaletteById(paletteId), [paletteId]);
    const theme = useMemo(
        () => buildThemeTokens(isDarkMode, paletteId),
        [isDarkMode, paletteId]
    );

    return (
        <ThemeContext.Provider
            value={{
                isDarkMode,
                toggleTheme,
                paletteId,
                activePalette,
                palettes: THEME_PALETTES,
                setPalette,
                theme,
            }}
        >
            {children}
        </ThemeContext.Provider>
    );
}

export const useTheme = () => {
    const context = useContext(ThemeContext);
    if (!context) throw new Error('useTheme must be used within ThemeProvider');
    return context;
};
