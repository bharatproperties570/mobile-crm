import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";

export interface FormHeroHeaderProps {
    title: string;
    subtitle?: string;
    onBack: () => void;
    badgeLabel?: string;
    badgeColor?: string;
    rightActionLabel?: string;
    onRightAction?: () => void;
    rightActionDisabled?: boolean;
    rightActionLoading?: boolean;
    bottomContent?: React.ReactNode;
}

export default function FormHeroHeader({
    title,
    subtitle,
    onBack,
    badgeLabel,
    badgeColor,
    rightActionLabel,
    onRightAction,
    rightActionDisabled,
    rightActionLoading,
    bottomContent,
}: FormHeroHeaderProps) {
    const themeCtx = useTheme();
    const accents = resolveThemeAccents(themeCtx);
    const heroBg = accents.heroBg;
    const heroGlow = accents.heroGlow;
    const accentPrimary = accents.primary;
    const effectiveBadgeColor = badgeColor || accentPrimary;

    return (
        <View style={[styles.wrapper, { backgroundColor: heroBg }]}>
            <SafeAreaView style={[styles.navyHero, { backgroundColor: heroBg }]} edges={["top", "left", "right"]}>
                <View style={[styles.heroGlow, { backgroundColor: heroGlow }]} pointerEvents="none" />

                <View style={styles.navRow}>
                    <TouchableOpacity
                        onPress={onBack}
                        style={styles.backBtn}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Go back"
                    >
                        <Ionicons name="arrow-back" size={21} color="#FFFFFF" />
                    </TouchableOpacity>

                    <View style={styles.titleCol}>
                        <View style={styles.titleRow}>
                            <Text style={styles.title} numberOfLines={1}>
                                {title}
                            </Text>
                            {!!badgeLabel && (
                                <View style={[styles.badgePill, { backgroundColor: effectiveBadgeColor }]}>
                                    <Text style={styles.badgeText} numberOfLines={1}>
                                        {badgeLabel}
                                    </Text>
                                </View>
                            )}
                        </View>
                        {!!subtitle && (
                            <Text style={styles.subtitle} numberOfLines={1}>
                                {subtitle}
                            </Text>
                        )}
                    </View>

                    {rightActionLabel && onRightAction && (
                        <TouchableOpacity
                            onPress={onRightAction}
                            disabled={rightActionDisabled || rightActionLoading}
                            style={[
                                styles.rightBtn,
                                { backgroundColor: accentPrimary },
                                (rightActionDisabled || rightActionLoading) && { opacity: 0.6 },
                            ]}
                            activeOpacity={0.8}
                        >
                            {rightActionLoading ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                                <Text style={styles.rightBtnText}>{rightActionLabel}</Text>
                            )}
                        </TouchableOpacity>
                    )}
                </View>

                {bottomContent}
            </SafeAreaView>
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        backgroundColor: "#0B1E3D",
    },
    navyHero: {
        backgroundColor: "#0B1E3D",
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: "relative",
        overflow: "hidden",
    },
    heroGlow: {
        position: "absolute",
        top: -40,
        right: -30,
        width: 170,
        height: 170,
        borderRadius: 85,
        backgroundColor: "rgba(59, 130, 246, 0.12)",
    },
    navRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    backBtn: {
        width: 38,
        height: 38,
        borderRadius: 11,
        backgroundColor: "rgba(255, 255, 255, 0.10)",
        alignItems: "center",
        justifyContent: "center",
    },
    titleCol: {
        flex: 1,
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    title: {
        fontSize: 18.5,
        fontWeight: "800",
        color: "#FFFFFF",
        letterSpacing: -0.2,
        flexShrink: 1,
    },
    badgePill: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
    },
    badgeText: {
        color: "#FFFFFF",
        fontSize: 10.5,
        fontWeight: "800",
    },
    subtitle: {
        fontSize: 12,
        fontWeight: "500",
        color: "#94A3B8",
        marginTop: 2,
    },
    rightBtn: {
        backgroundColor: "#2563EB",
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 10,
        minWidth: 64,
        alignItems: "center",
        justifyContent: "center",
    },
    rightBtnText: {
        color: "#FFFFFF",
        fontSize: 13,
        fontWeight: "800",
    },
});
