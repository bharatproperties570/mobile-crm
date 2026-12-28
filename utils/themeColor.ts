import type { ThemePaletteDefinition } from '@/context/ThemeContext';

export function normalizeHexColor(raw?: string | null): string | null {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
        const expanded = trimmed
            .split('')
            .map((ch) => ch + ch)
            .join('');
        return `#${expanded.toUpperCase()}`;
    }
    if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
        return `#${trimmed.toUpperCase()}`;
    }
    return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
    const clean = normalizeHexColor(hex) || '#2563EB';
    const num = parseInt(clean.slice(1), 16);
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255,
    };
}

export function rgbToHex(r: number, g: number, b: number): string {
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    return (
        '#' +
        [clamp(r), clamp(g), clamp(b)]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
    );
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;

    let h = 0;
    if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : (d / max) * 100;
    const v = max * 100;
    return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
    const hn = ((h % 360) + 360) % 360;
    const sn = Math.max(0, Math.min(100, s)) / 100;
    const vn = Math.max(0, Math.min(100, v)) / 100;

    const c = vn * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = vn - c;

    let r1 = 0;
    let g1 = 0;
    let b1 = 0;
    if (hn < 60) {
        r1 = c;
        g1 = x;
    } else if (hn < 120) {
        r1 = x;
        g1 = c;
    } else if (hn < 180) {
        g1 = c;
        b1 = x;
    } else if (hn < 240) {
        g1 = x;
        b1 = c;
    } else if (hn < 300) {
        r1 = x;
        b1 = c;
    } else {
        r1 = c;
        b1 = x;
    }

    return {
        r: Math.round((r1 + m) * 255),
        g: Math.round((g1 + m) * 255),
        b: Math.round((b1 + m) * 255),
    };
}

export function hsvToHex(h: number, s: number, v: number): string {
    const { r, g, b } = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
    const { r, g, b } = hexToRgb(hex);
    return rgbToHsv(r, g, b);
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;

    if (max === min) {
        return { h: 0, s: 0, l: Math.round(l * 100) };
    }

    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;

    return {
        h: Math.round(h * 360),
        s: Math.round(s * 100),
        l: Math.round(l * 100),
    };
}

export function hslToHex(h: number, s: number, l: number): string {
    const hn = (((h % 360) + 360) % 360) / 360;
    const sn = Math.max(0, Math.min(100, s)) / 100;
    const ln = Math.max(0, Math.min(100, l)) / 100;

    if (sn === 0) {
        const gray = Math.round(ln * 255);
        return rgbToHex(gray, gray, gray);
    }

    const hue2rgb = (p: number, q: number, t: number) => {
        let tn = t;
        if (tn < 0) tn += 1;
        if (tn > 1) tn -= 1;
        if (tn < 1 / 6) return p + (q - p) * 6 * tn;
        if (tn < 1 / 2) return q;
        if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
        return p;
    };

    const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
    const p = 2 * ln - q;
    const r = hue2rgb(p, q, hn + 1 / 3);
    const g = hue2rgb(p, q, hn);
    const b = hue2rgb(p, q, hn - 1 / 3);

    return rgbToHex(r * 255, g * 255, b * 255);
}

export function relativeLuminance(hex: string): number {
    const { r, g, b } = hexToRgb(hex);
    const channel = (val: number) => {
        const srgb = val / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function buildCustomPaletteDefinition(rawHex: string): ThemePaletteDefinition {
    const cleanHex = normalizeHexColor(rawHex) || '#2563EB';
    const rgb = hexToRgb(cleanHex);
    const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);

    const primary = l > 82 ? hslToHex(h, Math.min(80, Math.max(s, 30)), 52) : cleanHex;
    const primaryRgb = hexToRgb(primary);
    const primaryDark = hslToHex(h, s, Math.max(14, Math.min(48, l - 10)));
    const primaryOnDark = hslToHex(h, s < 12 ? s : Math.min(92, Math.max(s, 45)), Math.max(66, Math.min(78, l)));
    const heroBg =
        s < 12
            ? hslToHex(h, Math.min(14, s), 15)
            : hslToHex(h, Math.min(82, Math.max(36, s)), 16);
    const softAccentHex = hslToHex(h, Math.min(90, s), 72);
    const softRgb = hexToRgb(softAccentHex);
    const onPrimary = relativeLuminance(primary) > 0.42 ? '#0F172A' : '#FFFFFF';

    return {
        id: 'custom',
        name: `Custom (${cleanHex})`,
        swatch: cleanHex,
        primary,
        primaryDark,
        primaryOnDark,
        primaryLight: hslToHex(h, Math.min(88, s), 95),
        primarySoftDark: `rgba(${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}, 0.22)`,
        primaryBorderLight: hslToHex(h, Math.min(80, s), 82),
        primaryBorderDark: `rgba(${softRgb.r}, ${softRgb.g}, ${softRgb.b}, 0.38)`,
        heroBg,
        heroGlow: `rgba(${softRgb.r}, ${softRgb.g}, ${softRgb.b}, 0.20)`,
        heroBadgeBg: `rgba(${softRgb.r}, ${softRgb.g}, ${softRgb.b}, 0.22)`,
        heroBadgeBorder: `rgba(${softRgb.r}, ${softRgb.g}, ${softRgb.b}, 0.38)`,
        heroBadgeText: hslToHex(h, Math.min(85, s), 92),
        onPrimary,
    };
}
