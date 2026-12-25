/**
 * Standalone helper for resolving 7-color palette accents from `useTheme()` without
 * relying on extra exports from `@/context/ThemeContext` (which some Jest suites mock
 * with only `{ useTheme, SPACING }`).
 *
 * When the active theme provides multi-palette tokens (`paletteId`, `tabActive`, or
 * `heroBg`), it returns the selected palette tokens; otherwise it falls back safely to
 * canonical Royal Blue defaults so legacy test mocks are never broken.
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
