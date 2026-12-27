import React from "react";
import { View, Text, StyleSheet, ViewStyle, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";

export interface DetailSectionHeaderProps {
    title: string;
    icon: keyof typeof Ionicons.glyphMap;
    color?: string;
    count?: number;
    rightElement?: React.ReactNode;
}

export function DetailSectionHeader({
    title,
    icon,
    color,
    count,
    rightElement,
}: DetailSectionHeaderProps) {
    const themeCtx = useTheme();
    const { theme } = themeCtx;
    const effectiveColor = color || resolveThemeAccents(themeCtx).primaryTint;
    return (
        <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
                <View style={[styles.sectionIconBadge, { backgroundColor: effectiveColor + "15" }]}>
                    <Ionicons name={icon} size={16} color={effectiveColor} />
                </View>
                <Text style={[styles.sectionTitleText, { color: theme.text }]} numberOfLines={1}>
                    {title}
                </Text>
                {count !== undefined && (
                    <Text style={[styles.sectionCountText, { color: theme.textSecondary }]}>
                        {count}
                    </Text>
                )}
            </View>
            {rightElement}
        </View>
    );
}

export interface DetailInfoRowProps {
    label: string;
    value: string | number | Record<string, any> | undefined | null;
    accent?: boolean;
    icon?: keyof typeof Ionicons.glyphMap;
    iconColor?: string;
    showEmpty?: boolean;
}

function normalizeDetailValue(val: unknown): string {
    if (val === null || val === undefined) return "";
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
        return String(val);
    }
    if (Array.isArray(val)) {
        return val
            .map(normalizeDetailValue)
            .filter((item) => item && item !== "—")
            .join(", ");
    }
    if (typeof val === "object") {
        const obj = val as Record<string, any>;
        return String(
            obj.lookup_value ?? obj.fullName ?? obj.name ?? obj.label ?? obj.title ?? obj.value ?? ""
        );
    }
    return "";
}

export function DetailInfoRow({
    label,
    value,
    accent,
    icon,
    iconColor,
    showEmpty = false,
}: DetailInfoRowProps) {
    const themeCtx = useTheme();
    const { theme, isDarkMode } = themeCtx;
    const isDark = Boolean(isDarkMode);
    const displayValue = normalizeDetailValue(value).trim();
    const isEmpty = !displayValue || displayValue === "—";
    if (isEmpty && !showEmpty) return null;
    const accentColor = resolveThemeAccents(themeCtx).primaryTint;
    const tint = iconColor || (accent ? accentColor : "#64748B");
    return (
        <View
            style={[
                styles.infoRow,
                { borderBottomColor: isDark ? "rgba(255,255,255,0.06)" : "#F1F5F9" },
            ]}
        >
            <View style={styles.infoLabelGroup}>
                {icon && (
                    <View style={[styles.infoIconBadge, { backgroundColor: tint + "14" }]}>
                        <Ionicons name={icon} size={13} color={tint} />
                    </View>
                )}
                <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>{label}</Text>
            </View>
            <Text
                style={[
                    styles.infoValue,
                    { color: isEmpty ? theme.textSecondary : theme.text },
                    !isEmpty && accent && { color: accentColor },
                ]}
            >
                {isEmpty ? "—" : displayValue}
            </Text>
        </View>
    );
}

export function DetailCard({
    children,
    style,
}: {
    children: React.ReactNode;
    style?: ViewStyle;
}) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode);
    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: isDark ? theme.card : "#FFFFFF",
                    borderColor: theme.border,
                },
                style,
            ]}
        >
            {children}
        </View>
    );
}

export function DetailEmptyBox({
    icon,
    message,
}: {
    icon: keyof typeof Ionicons.glyphMap;
    message: string;
}) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode);
    return (
        <View
            style={[
                styles.emptyBox,
                {
                    borderColor: theme.border,
                    backgroundColor: isDark ? "rgba(255,255,255,0.02)" : "#F8FAFC",
                },
            ]}
        >
            <Ionicons name={icon} size={32} color={theme.textLight} />
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>{message}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        borderRadius: 16,
        padding: 13,
        marginBottom: 12,
        borderWidth: 1,
    },
    sectionHeaderRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 14,
        gap: 8,
    },
    sectionTitleGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flex: 1,
    },
    sectionIconBadge: {
        width: 28,
        height: 28,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
    },
    sectionTitleText: {
        fontSize: 15.5,
        fontWeight: "700",
        flexShrink: 1,
    },
    sectionCountText: {
        fontSize: 14,
        fontWeight: "700",
    },
    infoRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 10,
        borderBottomWidth: 1,
    },
    infoLabelGroup: {
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
    },
    infoIconBadge: {
        width: 26,
        height: 26,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
    },
    infoLabel: {
        fontSize: 13,
        fontWeight: "500",
    },
    infoValue: {
        fontSize: 13.5,
        fontWeight: "700",
        flexShrink: 1,
        textAlign: "right",
        marginLeft: 12,
    },
    emptyBox: {
        padding: 28,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: "center",
        gap: 8,
    },
    emptyText: {
        fontSize: 13,
        fontWeight: "600",
        textAlign: "center",
    },
    errorBanner: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
        backgroundColor: "#FEF2F2",
        borderColor: "#FECACA",
    },
    errorBannerDark: {
        backgroundColor: "rgba(239, 68, 68, 0.14)",
        borderColor: "rgba(248, 113, 113, 0.35)",
    },
    errorBannerText: {
        flex: 1,
        fontSize: 12.5,
        fontWeight: "600",
        color: "#DC2626",
    },
    retryBtn: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: "#DC2626",
    },
    retryBtnText: {
        color: "#FFFFFF",
        fontSize: 12,
        fontWeight: "700",
    },
});

export function DetailTabErrorBanner({
    message,
    onRetry,
}: {
    message?: string | null;
    onRetry: () => void;
}) {
    const { isDarkMode, theme } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === "#0F172A" || theme.background === "#121212";
    if (!message) return null;
    return (
        <View style={[styles.errorBanner, isDark && styles.errorBannerDark]}>
            <Ionicons name="alert-circle-outline" size={18} color={isDark ? "#FCA5A5" : "#DC2626"} />
            <Text style={[styles.errorBannerText, isDark && { color: "#FCA5A5" }]} numberOfLines={2}>
                {message}
            </Text>
            <TouchableOpacity onPress={onRetry} style={styles.retryBtn} accessibilityRole="button" accessibilityLabel="Retry section load">
                <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
        </View>
    );
}

export function LazyDetailTab({
    active,
    width,
    style,
    error,
    onRetry,
    children,
}: {
    active: boolean;
    width: number;
    style?: ViewStyle;
    error?: string | null;
    onRetry?: () => void;
    children: React.ReactNode;
}) {
    return (
        <View style={[style, { width }]}>
            {active ? (
                <>
                    {error && onRetry ? (
                        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
                            <DetailTabErrorBanner message={error} onRetry={onRetry} />
                        </View>
                    ) : null}
                    {children}
                </>
            ) : null}
        </View>
    );
}
