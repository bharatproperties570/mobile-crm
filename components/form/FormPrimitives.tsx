import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Animated,
    FlatList,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, SPACING } from "@/context/ThemeContext";
import { resolveThemeAccents } from "@/utils/themeAccents";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import {
    GlidingTabIndicator,
    OriginAwareSheet,
    ProgressSubmitButton,
    TabLayoutRect,
} from "@/components/common/MotionPrimitives";
import { triggerHaptic } from "@/utils/haptics";

export interface FormThemeTokens {
    isDark: boolean;
    pageBg: string;
    cardBg: string;
    cardBorder: string;
    subBoxBg: string;
    inputBg: string;
    primaryText: string;
    secondaryText: string;
    mutedText: string;
    accentBlue: string;
    accentBlueSolid: string;
    accentSoft: string;
    accentBorder: string;
    danger: string;
    success: string;
    warning: string;
}

export function useFormTheme(): FormThemeTokens {
    const themeCtx = useTheme() as any;
    const t = themeCtx?.theme || {};
    const bg = t.background || "";
    const accents = resolveThemeAccents(themeCtx);
    const isDark = accents.isDark;

    return useMemo(
        () => ({
            isDark,
            pageBg: isDark ? (bg || "#121212") : "#F8FAFC",
            cardBg: isDark ? (t.card || t.cardBg || "#181818") : "#FFFFFF",
            cardBorder: isDark ? "rgba(255, 255, 255, 0.10)" : "#E2E8F0",
            subBoxBg: isDark ? "rgba(255, 255, 255, 0.04)" : "#F8FAFC",
            inputBg: isDark ? (t.inputBg || "#222222") : "#F8FAFC",
            primaryText: isDark ? (t.text || t.textPrimary || "#FFFFFF") : "#0F172A",
            secondaryText: isDark ? (t.textSecondary || "#CBD5E1") : (t.textSecondary || "#475569"),
            mutedText: isDark ? (t.textMuted || t.textLight || "#94A3B8") : (t.textMuted || t.textLight || "#64748B"),
            accentBlue: accents.primaryTint,
            accentBlueSolid: accents.primary,
            accentSoft: accents.primarySoft,
            accentBorder: accents.borderFocus,
            danger: isDark ? "#F87171" : "#EF4444",
            success: isDark ? "#34D399" : "#10B981",
            warning: isDark ? "#FBBF24" : "#F59E0B",
        }),
        [
            isDark,
            bg,
            t.card,
            t.cardBg,
            t.inputBg,
            t.text,
            t.textPrimary,
            t.textSecondary,
            t.textMuted,
            t.textLight,
            accents.primary,
            accents.primaryTint,
            accents.primarySoft,
            accents.borderFocus,
        ]
    );
}

const EMOJI_TO_IONICON: Record<string, { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
    "👤": { icon: "person-outline", color: "#2563EB" },
    "👥": { icon: "people-outline", color: "#7C3AED" },
    "📍": { icon: "location-outline", color: "#EF4444" },
    "🏠": { icon: "home-outline", color: "#10B981" },
    "🏢": { icon: "business-outline", color: "#2563EB" },
    "📐": { icon: "resize-outline", color: "#0EA5E9" },
    "💰": { icon: "wallet-outline", color: "#10B981" },
    "💵": { icon: "cash-outline", color: "#10B981" },
    "📊": { icon: "analytics-outline", color: "#7C3AED" },
    "📈": { icon: "trending-up-outline", color: "#2563EB" },
    "📄": { icon: "document-text-outline", color: "#0EA5E9" },
    "📝": { icon: "create-outline", color: "#F59E0B" },
    "⚙️": { icon: "settings-outline", color: "#64748B" },
    "⚡": { icon: "flash-outline", color: "#F59E0B" },
    "📞": { icon: "call-outline", color: "#10B981" },
    "📧": { icon: "mail-outline", color: "#0EA5E9" },
    "💼": { icon: "briefcase-outline", color: "#7C3AED" },
    "🎓": { icon: "school-outline", color: "#D97706" },
    "🏦": { icon: "card-outline", color: "#059669" },
    "🛋️": { icon: "bed-outline", color: "#8B5CF6" },
    "🛋": { icon: "bed-outline", color: "#8B5CF6" },
    "🎯": { icon: "compass-outline", color: "#2563EB" },
    "🔗": { icon: "link-outline", color: "#6366F1" },
    "🏷️": { icon: "pricetag-outline", color: "#EC4899" },
    "🏷": { icon: "pricetag-outline", color: "#EC4899" },
    "🗓️": { icon: "calendar-outline", color: "#2563EB" },
    "📅": { icon: "calendar-outline", color: "#2563EB" },
    "📸": { icon: "camera-outline", color: "#EC4899" },
    "🛡️": { icon: "shield-checkmark-outline", color: "#0EA5E9" },
    "🛡": { icon: "shield-checkmark-outline", color: "#0EA5E9" },
    "🧾": { icon: "receipt-outline", color: "#10B981" },
    "🌐": { icon: "globe-outline", color: "#0EA5E9" },
    "🚀": { icon: "rocket-outline", color: "#7C3AED" },
    "🤝": { icon: "git-merge-outline", color: "#10B981" },
    "❤️": { icon: "heart-outline", color: "#EC4899" },
    "🏗": { icon: "construct-outline", color: "#D97706" },
    "🏗️": { icon: "construct-outline", color: "#D97706" },
};

export interface FormSectionHeaderProps {
    title: string;
    icon?: string;
    subtitle?: string;
    color?: string;
    count?: number;
    rightElement?: React.ReactNode;
}

export function FormSectionHeader({
    title,
    icon = "layers-outline",
    subtitle,
    color,
    count,
    rightElement,
}: FormSectionHeaderProps) {
    const ft = useFormTheme();
    const mapped = EMOJI_TO_IONICON[icon];
    const hasGlyphMap = Boolean((Ionicons as any)?.glyphMap);
    const isValidIonicon = hasGlyphMap ? icon in (Ionicons as any).glyphMap : /^[a-z0-9-]+$/.test(icon);
    const resolvedIcon = mapped?.icon || (isValidIonicon ? (icon as keyof typeof Ionicons.glyphMap) : "layers-outline");
    const tint = color || mapped?.color || ft.accentBlue;

    return (
        <View style={styles.sectionHeader}>
            <View style={styles.sectionHeaderRow}>
                <View
                    style={[
                        styles.sectionIconBox,
                        {
                            backgroundColor: tint + (ft.isDark ? "24" : "15"),
                            borderColor: tint + "35",
                        },
                    ]}
                >
                    <Ionicons name={resolvedIcon} size={17} color={tint} />
                </View>
                <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text style={[styles.sectionTitle, { color: ft.primaryText }]} numberOfLines={1}>
                            {title}
                        </Text>
                        {count !== undefined && (
                            <View style={[styles.countPill, { backgroundColor: ft.accentSoft, borderColor: ft.accentBorder }]}>
                                <Text style={[styles.countText, { color: ft.accentBlue }]}>{count}</Text>
                            </View>
                        )}
                    </View>
                    {!!subtitle && (
                        <Text style={[styles.sectionSubtitle, { color: ft.mutedText }]} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    )}
                </View>
                {rightElement}
            </View>
            <View style={[styles.sectionSeparator, { backgroundColor: ft.cardBorder }]} />
        </View>
    );
}

export function FormCard({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
    const ft = useFormTheme();
    return (
        <View
            style={[
                styles.card,
                {
                    backgroundColor: ft.cardBg,
                    borderColor: ft.cardBorder,
                },
                style,
            ]}
        >
            {children}
        </View>
    );
}

export function FormField({
    label,
    required,
    children,
    helperText,
    style,
}: {
    label?: string;
    required?: boolean;
    children: React.ReactNode;
    helperText?: string;
    style?: any;
}) {
    const ft = useFormTheme();
    return (
        <View style={[styles.field, style]}>
            {!!label && (
                <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>
                    {label}
                    {required && <Text style={{ color: ft.danger }}> *</Text>}
                </Text>
            )}
            {children}
            {!!helperText && (
                <Text style={[styles.helperText, { color: ft.mutedText }]}>{helperText}</Text>
            )}
        </View>
    );
}

export function FormInput({
    value,
    onChangeText = () => {},
    placeholder,
    keyboardType,
    multiline,
    numberOfLines,
    editable = true,
    label,
    icon,
    autoCapitalize,
}: {
    value: string;
    onChangeText?: (t: string) => void;
    placeholder?: string;
    keyboardType?: any;
    multiline?: boolean;
    numberOfLines?: number;
    editable?: boolean;
    label?: string;
    icon?: string;
    required?: boolean;
    autoCapitalize?: "none" | "sentences" | "words" | "characters";
}) {
    const ft = useFormTheme();
    const [isFocused, setIsFocused] = useState(false);
    const labelAnim = useRef(new Animated.Value(value ? 1 : 0)).current;

    useEffect(() => {
        Animated.timing(labelAnim, {
            toValue: isFocused || value ? 1 : 0,
            duration: 180,
            useNativeDriver: false,
        }).start();
    }, [isFocused, value, labelAnim]);

    const labelStyle = {
        position: "absolute" as const,
        left: icon ? 40 : 14,
        top: labelAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [multiline ? 14 : 17, -9],
        }),
        fontSize: labelAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [14.5, 11.5],
        }),
        color: labelAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [ft.mutedText, isFocused ? ft.accentBlue : ft.secondaryText],
        }),
        backgroundColor: isFocused || value ? ft.cardBg : "transparent",
        paddingHorizontal: 5,
        fontWeight: "700" as const,
        zIndex: 2,
    };

    const resolvedPlaceholder = label ? (isFocused && !value ? placeholder : "") : placeholder;

    return (
        <View
            style={[
                styles.inputWrapper,
                {
                    backgroundColor: isFocused ? ft.cardBg : ft.inputBg,
                    borderColor: isFocused ? ft.accentBlue : ft.cardBorder,
                },
                !editable && { opacity: 0.65 },
                multiline && { height: "auto", minHeight: 96 },
            ]}
        >
            {!!label && <Animated.Text pointerEvents="none" style={labelStyle}>{label}</Animated.Text>}
            <View style={styles.inputInner}>
                {!!icon && (
                    <Ionicons
                        name={icon as any}
                        size={17}
                        color={isFocused ? ft.accentBlue : ft.mutedText}
                        style={styles.inputIcon}
                    />
                )}
                <TextInput
                    style={[
                        styles.input,
                        { color: ft.primaryText },
                        multiline && { height: 96, textAlignVertical: "top", paddingTop: 14 },
                    ]}
                    value={value}
                    onChangeText={onChangeText}
                    placeholder={resolvedPlaceholder}
                    placeholderTextColor={ft.mutedText}
                    keyboardType={keyboardType}
                    multiline={multiline}
                    numberOfLines={numberOfLines}
                    editable={editable}
                    autoCapitalize={autoCapitalize}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                />
            </View>
        </View>
    );
}

export function FormChip({
    label,
    isSelected,
    onSelect,
    icon,
}: {
    label: any;
    isSelected: boolean;
    onSelect: () => void;
    icon?: string;
}) {
    const ft = useFormTheme();
    const scale = useRef(new Animated.Value(1)).current;

    const displayText =
        typeof label === "string"
            ? label
            : label?.lookup_value || label?.name || label?.label || String(label || "");

    return (
        <Pressable
            onPressIn={() => Animated.spring(scale, { toValue: 0.96, useNativeDriver: true }).start()}
            onPressOut={() => Animated.spring(scale, { toValue: 1, useNativeDriver: true }).start()}
            onPress={onSelect}
        >
            <Animated.View
                style={[
                    styles.selectableChip,
                    {
                        borderColor: isSelected ? ft.accentBlue : ft.cardBorder,
                        backgroundColor: isSelected ? ft.accentSoft : ft.subBoxBg,
                        transform: [{ scale }],
                    },
                ]}
            >
                {!!icon && (
                    <Ionicons
                        name={icon as any}
                        size={15}
                        color={isSelected ? ft.accentBlue : ft.mutedText}
                        style={{ marginRight: 6 }}
                    />
                )}
                <Text
                    style={[
                        styles.selectableChipText,
                        { color: isSelected ? ft.accentBlue : ft.secondaryText },
                        isSelected && { fontWeight: "700" },
                    ]}
                >
                    {displayText}
                </Text>
                {isSelected && (
                    <Ionicons
                        name="checkmark-circle"
                        size={15}
                        color={ft.accentBlue}
                        style={{ marginLeft: 6 }}
                    />
                )}
            </Animated.View>
        </Pressable>
    );
}

export function FormSelectButton({
    value,
    options,
    onSelect,
    multiple = false,
}: {
    value: string | string[];
    options: { label: string; value: string }[];
    onSelect: (v: any) => void;
    multiple?: boolean;
}) {
    const ft = useFormTheme();
    if (!options || options.length === 0) {
        return (
            <Text style={{ color: ft.mutedText, fontSize: 13, paddingVertical: 8 }}>
                No options available
            </Text>
        );
    }

    const isSelected = (val: string) => {
        if (multiple && Array.isArray(value)) return value.includes(val);
        return String(value) === String(val);
    };

    const handleSelect = (val: string) => {
        if (multiple && Array.isArray(value)) {
            if (value.includes(val)) onSelect(value.filter((v) => v !== val));
            else onSelect([...value, val]);
        } else {
            onSelect(val === value ? "" : val);
        }
    };

    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipRow}
            contentContainerStyle={styles.chipRowContent}
        >
            {options.map((opt, idx) => (
                <FormChip
                    key={`${opt.value || idx}-${idx}`}
                    label={opt.label}
                    isSelected={isSelected(opt.value)}
                    onSelect={() => handleSelect(opt.value)}
                />
            ))}
        </ScrollView>
    );
}

export function FormSelectTrigger({
    value,
    placeholder = "Select option...",
    onPress,
    disabled,
    icon,
}: {
    value?: string;
    placeholder?: string;
    onPress: () => void;
    disabled?: boolean;
    icon?: keyof typeof Ionicons.glyphMap;
}) {
    const ft = useFormTheme();
    return (
        <TouchableOpacity
            onPress={onPress}
            disabled={disabled}
            activeOpacity={0.75}
            style={[
                styles.selectorTrigger,
                {
                    backgroundColor: ft.inputBg,
                    borderColor: ft.cardBorder,
                    opacity: disabled ? 0.5 : 1,
                },
            ]}
        >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                {!!icon && <Ionicons name={icon} size={17} color={ft.mutedText} />}
                <Text
                    style={{
                        fontSize: 14.5,
                        fontWeight: value ? "700" : "500",
                        color: value ? ft.primaryText : ft.mutedText,
                        flex: 1,
                    }}
                    numberOfLines={1}
                >
                    {value || placeholder}
                </Text>
            </View>
            <Ionicons name="chevron-down" size={18} color={ft.mutedText} />
        </TouchableOpacity>
    );
}

export function FormStepBar({
    steps,
    currentStep,
    onStepPress,
}: {
    steps: string[];
    currentStep: number;
    onStepPress?: (index: number) => void;
}) {
    const ft = useFormTheme();
    const [stepLayouts, setStepLayouts] = useState<Record<number, TabLayoutRect>>({});
    return (
        <View
            style={[
                styles.stepperContainer,
                { backgroundColor: ft.cardBg, borderBottomColor: ft.cardBorder, position: "relative" },
            ]}
        >
            {steps.map((s, i) => {
                const active = currentStep === i;
                const completed = currentStep > i;
                const hasMeasured = Boolean(stepLayouts[currentStep]);
                return (
                    <TouchableOpacity
                        key={s}
                        disabled={!onStepPress}
                        onPress={() => {
                            triggerHaptic("selection");
                            onStepPress?.(i);
                        }}
                        onLayout={(e) => {
                            const rect = { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width };
                            setStepLayouts((prev) => {
                                const cur = prev[i];
                                if (cur && cur.x === rect.x && cur.width === rect.width) return prev;
                                return { ...prev, [i]: rect };
                            });
                        }}
                        activeOpacity={0.75}
                        style={[
                            styles.stepTabItem,
                            active && !hasMeasured && { borderBottomColor: ft.accentBlue },
                        ]}
                    >
                        <View
                            style={[
                                styles.stepDot,
                                {
                                    backgroundColor: completed || active ? ft.accentBlueSolid : ft.subBoxBg,
                                    borderColor: completed || active ? ft.accentBlueSolid : ft.cardBorder,
                                },
                            ]}
                        >
                            {completed ? (
                                <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                            ) : (
                                <Text
                                    style={[
                                        styles.stepNumber,
                                        { color: active ? "#FFFFFF" : ft.mutedText },
                                    ]}
                                >
                                    {i + 1}
                                </Text>
                            )}
                        </View>
                        <Text
                            style={[
                                styles.stepLabel,
                                { color: active ? ft.accentBlue : completed ? ft.primaryText : ft.mutedText },
                                active && { fontWeight: "800" },
                            ]}
                            numberOfLines={1}
                        >
                            {s}
                        </Text>
                    </TouchableOpacity>
                );
            })}
            <GlidingTabIndicator activeLayout={stepLayouts[currentStep]} color={ft.accentBlue} height={2.5} />
        </View>
    );
}

export function FormStickyFooter({
    primaryLabel,
    onPrimaryPress,
    primaryLoading,
    primarySucceeded,
    primarySuccessLabel,
    primaryDisabled,
    primaryIcon = "checkmark-circle",
    secondaryLabel,
    onSecondaryPress,
}: {
    primaryLabel: string;
    onPrimaryPress: () => void;
    primaryLoading?: boolean;
    primarySucceeded?: boolean;
    primarySuccessLabel?: string;
    primaryDisabled?: boolean;
    primaryIcon?: keyof typeof Ionicons.glyphMap;
    secondaryLabel?: string;
    onSecondaryPress?: () => void;
}) {
    const ft = useFormTheme();
    return (
        <View
            style={[
                styles.footer,
                { backgroundColor: ft.cardBg, borderTopColor: ft.cardBorder },
            ]}
        >
            {!!secondaryLabel && !!onSecondaryPress && (
                <TouchableOpacity
                    style={[
                        styles.prevBtn,
                        { backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder },
                    ]}
                    onPress={() => {
                        triggerHaptic("selection");
                        onSecondaryPress();
                    }}
                    activeOpacity={0.75}
                >
                    <Text style={[styles.prevBtnText, { color: ft.secondaryText }]}>{secondaryLabel}</Text>
                </TouchableOpacity>
            )}
            <ProgressSubmitButton
                label={primaryLabel}
                successLabel={primarySuccessLabel || "Saved"}
                onPress={onPrimaryPress}
                loading={Boolean(primaryLoading)}
                succeeded={Boolean(primarySucceeded)}
                disabled={Boolean(primaryDisabled)}
                icon={primaryIcon}
                backgroundColor={ft.accentBlueSolid}
                style={styles.saveBtn}
                textStyle={styles.saveBtnText}
            />
        </View>
    );
}

export function FormSelectorModal({
    visible,
    onClose,
    title,
    subtitle,
    options,
    selectedValue,
    onSelect,
    accentColor = "#2563EB",
    icon = "list-outline",
    onSearchQueryChange,
}: {
    visible: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    options: { label: string; value: string; subtitle?: string }[];
    selectedValue?: string;
    onSelect: (value: string) => void;
    accentColor?: string;
    icon?: string;
    onSearchQueryChange?: (q: string) => void;
}) {
    const ft = useFormTheme();
    const [search, setSearch] = useState("");
    const onSearchRef = useRef(onSearchQueryChange);
    onSearchRef.current = onSearchQueryChange;

    useEffect(() => {
        if (!visible) setSearch("");
    }, [visible]);

    useEffect(() => {
        if (!visible || !onSearchRef.current) return;
        const trimmed = search.trim();
        if (trimmed.length < 2) return;
        const timer = setTimeout(() => {
            onSearchRef.current?.(trimmed);
        }, 250);
        return () => clearTimeout(timer);
    }, [search, visible]);

    const filtered = useMemo(
        () =>
            (options || []).filter((o) => {
                const hay = `${o?.label || ""} ${o?.subtitle || ""}`.toLowerCase();
                return hay.includes(search.toLowerCase());
            }),
        [options, search]
    );

    return (
        <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
            <Pressable style={actionSheetStyles.modalOverlay} onPress={onClose}>
                <OriginAwareSheet visible={visible} origin="bottom">
                <Pressable
                    onPress={(e) => e.stopPropagation()}
                    style={[
                        actionSheetStyles.sheetContainer,
                        styles.selectorSheet,
                        {
                            backgroundColor: ft.cardBg,
                            borderColor: ft.cardBorder,
                            borderTopWidth: ft.isDark ? 1 : 0,
                        },
                    ]}
                >
                    <ActionSheetHeader
                        title={title}
                        subtitle={subtitle || `${options.length} available options`}
                        accentColor={accentColor}
                        icon={icon}
                        onClose={onClose}
                        accessibilityLabel={`Close ${title}`}
                    />
                    <View style={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 }}>
                        <View
                            style={[
                                styles.modalSearchBox,
                                { backgroundColor: ft.inputBg, borderColor: ft.cardBorder },
                            ]}
                        >
                            <Ionicons name="search" size={16} color={ft.mutedText} />
                            <TextInput
                                style={[styles.modalSearchInput, { color: ft.primaryText }]}
                                placeholder="Search..."
                                placeholderTextColor={ft.mutedText}
                                value={search}
                                onChangeText={setSearch}
                            />
                            {search.length > 0 && (
                                <TouchableOpacity onPress={() => setSearch("")}>
                                    <Ionicons name="close-circle" size={16} color={ft.mutedText} />
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                    <FlatList
                        data={filtered}
                        keyExtractor={(item, idx) => `${item.value}-${idx}`}
                        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 30, gap: 8 }}
                        keyboardShouldPersistTaps="handled"
                        renderItem={({ item }) => {
                            const selected = String(selectedValue ?? "") === String(item.value);
                            return (
                                <TouchableOpacity
                                    style={[
                                        styles.modalListItem,
                                        {
                                            backgroundColor: selected ? ft.accentSoft : ft.subBoxBg,
                                            borderColor: selected ? ft.accentBlue : ft.cardBorder,
                                        },
                                    ]}
                                    onPress={() => {
                                        onSelect(item.value);
                                        onClose();
                                    }}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text
                                            style={[
                                                styles.modalListItemText,
                                                { color: selected ? ft.accentBlue : ft.primaryText },
                                                selected && { fontWeight: "800" },
                                            ]}
                                        >
                                            {item.label}
                                        </Text>
                                        {!!item.subtitle && (
                                            <Text style={{ fontSize: 11.5, color: ft.mutedText, marginTop: 2 }}>
                                                {item.subtitle}
                                            </Text>
                                        )}
                                    </View>
                                    {selected && (
                                        <Ionicons name="checkmark-circle" size={20} color={ft.accentBlue} />
                                    )}
                                </TouchableOpacity>
                            );
                        }}
                    />
                </Pressable>
                </OriginAwareSheet>
            </Pressable>
        </Modal>
    );
}

const styles = StyleSheet.create({
    card: {
        borderRadius: 16,
        padding: 13,
        borderWidth: 1,
        marginBottom: 12,
        shadowColor: "#0B1E3D",
        shadowOpacity: 0.04,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    sectionHeader: { marginBottom: 14 },
    sectionHeaderRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    sectionIconBox: {
        width: 34,
        height: 34,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    sectionTitle: { fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2 },
    sectionSubtitle: { fontSize: 12, marginTop: 1, fontWeight: "500" },
    sectionSeparator: { height: 1, marginTop: 11, opacity: 0.7 },
    countPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, borderWidth: 1 },
    countText: { fontSize: 11, fontWeight: "800" },
    field: { marginBottom: SPACING?.field || 16 },
    fieldLabel: { fontSize: 12.5, fontWeight: "700", marginBottom: 7, marginLeft: 2 },
    helperText: { fontSize: 11, marginTop: 4, marginLeft: 4 },
    inputWrapper: {
        position: "relative",
        height: SPACING?.inputHeight || 52,
        borderRadius: 12,
        borderWidth: 1,
        justifyContent: "center",
    },
    inputInner: { flexDirection: "row", alignItems: "center", flex: 1, paddingHorizontal: 14 },
    inputIcon: { marginRight: 10 },
    input: { fontSize: 14.5, height: "100%", fontWeight: "600", flex: 1 },
    chipRow: { marginBottom: 6 },
    chipRowContent: { paddingRight: 16 },
    selectableChip: {
        paddingHorizontal: 13,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
        marginRight: 8,
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 8,
    },
    selectableChipText: { fontSize: 13, fontWeight: "600" },
    selectorTrigger: {
        height: 50,
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    stepperContainer: {
        flexDirection: "row",
        borderBottomWidth: 1,
        paddingHorizontal: 8,
    },
    stepTabItem: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 11,
        borderBottomWidth: 2.5,
        borderBottomColor: "transparent",
    },
    stepDot: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    stepNumber: { fontSize: 10.5, fontWeight: "800" },
    stepLabel: { fontSize: 11.5, fontWeight: "700", flexShrink: 1 },
    footer: {
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: Platform.OS === "ios" ? 30 : 16,
        borderTopWidth: 1,
        flexDirection: "row",
        gap: 10,
    },
    prevBtn: {
        paddingHorizontal: 20,
        height: 50,
        borderRadius: 14,
        borderWidth: 1,
        justifyContent: "center",
        alignItems: "center",
    },
    prevBtnText: { fontSize: 14.5, fontWeight: "700" },
    saveBtn: {
        width: "100%",
        height: 50,
        minHeight: 50,
        borderRadius: 14,
        justifyContent: "center",
        alignItems: "center",
        flexDirection: "row",
    },
    saveBtnText: { color: "#FFFFFF", fontSize: 15.5, fontWeight: "800" },
    selectorSheet: { maxHeight: "78%" },
    modalSearchBox: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 12,
        height: 44,
    },
    modalSearchInput: { flex: 1, fontSize: 14.5, fontWeight: "600", padding: 0 },
    modalListItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 13,
        borderRadius: 12,
        borderWidth: 1,
    },
    modalListItemText: { fontSize: 14.5, fontWeight: "600" },
});
