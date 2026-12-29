import React, { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    StyleProp,
    StyleSheet,
    Switch,
    SwitchProps,
    Text,
    TextStyle,
    View,
    ViewStyle,
} from "react-native";
import Animated, {
    Easing,
    cancelAnimation,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { triggerHaptic } from "@/utils/haptics";

function safeReducedMotion(): boolean {
    try {
        return Boolean(typeof useReducedMotion === "function" ? useReducedMotion() : false);
    } catch {
        return false;
    }
}

/**
 * Pattern #2 — Skeleton Handoff
 * Smoothly cross-fades and settles content on the native UI thread when transitioning
 * from a loading skeleton to loaded FlashList/screen content.
 * Renders immediately at full opacity when initial data is already hydrated from cache.
 */
export interface SkeletonHandoffProps {
    loading: boolean;
    skeleton: React.ReactNode;
    children: React.ReactNode;
    style?: StyleProp<ViewStyle>;
}

export function SkeletonHandoff({ loading, skeleton, children, style }: SkeletonHandoffProps) {
    const reducedMotion = safeReducedMotion();
    const hadLoadingRef = useRef<boolean>(loading);
    const opacity = useSharedValue(loading ? 0 : 1);
    const translateY = useSharedValue(loading ? 8 : 0);

    useEffect(() => {
        if (loading) {
            hadLoadingRef.current = true;
            opacity.value = 0;
            translateY.value = reducedMotion ? 0 : 8;
            return;
        }
        if (reducedMotion || !hadLoadingRef.current) {
            opacity.value = 1;
            translateY.value = 0;
            return;
        }
        opacity.value = withTiming(1, { duration: 190, easing: Easing.out(Easing.cubic) });
        translateY.value = withTiming(0, { duration: 210, easing: Easing.out(Easing.cubic) });
    }, [loading, reducedMotion, opacity, translateY]);

    const animatedStyle = useAnimatedStyle(() => ({
        opacity: opacity.value,
        transform: [{ translateY: translateY.value }],
    }));

    if (loading) {
        return <View style={[styles.flex1, style]}>{skeleton}</View>;
    }

    return <Animated.View style={[styles.flex1, animatedStyle, style]}>{children}</Animated.View>;
}

/**
 * Pattern #3 — Tab Pill Glide Indicator
 * Single GPU-composited underline bar (`translateX` + `scaleX`) that glides smoothly
 * between measured tab layouts on the UI thread with zero flex re-layout.
 */
export interface TabLayoutRect {
    x: number;
    width: number;
}

export interface GlidingTabIndicatorProps {
    activeLayout?: TabLayoutRect;
    color: string;
    height?: number;
    borderRadius?: number;
}

export function GlidingTabIndicator({
    activeLayout,
    color,
    height = 2.5,
    borderRadius = 2,
}: GlidingTabIndicatorProps) {
    const reducedMotion = safeReducedMotion();
    const initializedRef = useRef(false);
    const tx = useSharedValue(0);
    const sx = useSharedValue(0);

    useEffect(() => {
        if (!activeLayout || activeLayout.width <= 0) return;
        const nextTx = activeLayout.x + (activeLayout.width - 1) / 2;
        const nextSx = activeLayout.width;

        if (!initializedRef.current || reducedMotion) {
            initializedRef.current = true;
            tx.value = nextTx;
            sx.value = nextSx;
            return;
        }
        const springConfig = { damping: 22, stiffness: 280, mass: 0.72 };
        tx.value = withSpring(nextTx, springConfig);
        sx.value = withSpring(nextSx, springConfig);
    }, [activeLayout?.x, activeLayout?.width, reducedMotion, tx, sx]);

    const indicatorStyle = useAnimatedStyle(() => ({
        opacity: sx.value > 0 ? 1 : 0,
        transform: [{ translateX: tx.value }, { scaleX: Math.max(0.01, sx.value) }],
    }));

    return (
        <Animated.View
            pointerEvents="none"
            style={[
                styles.glidingBar,
                {
                    height,
                    backgroundColor: color,
                    borderRadius,
                },
                indicatorStyle,
            ]}
        />
    );
}

/**
 * Pattern #4 — Toggle Squash (+ Haptics)
 * Wraps React Native Switch with a UI-thread squash-and-bounce spring and subtle haptic tap.
 */
export interface TactileSwitchProps extends SwitchProps {
    haptic?: boolean;
}

export function TactileSwitch({ value, onValueChange, haptic = true, ...rest }: TactileSwitchProps) {
    const reducedMotion = safeReducedMotion();
    const scaleX = useSharedValue(1);
    const scaleY = useSharedValue(1);
    const prevValueRef = useRef(value);

    const playSquash = () => {
        if (haptic) triggerHaptic("light");
        if (reducedMotion) return;
        scaleX.value = withSequence(
            withTiming(1.13, { duration: 75 }),
            withSpring(1, { damping: 12, stiffness: 320, mass: 0.6 })
        );
        scaleY.value = withSequence(
            withTiming(0.87, { duration: 75 }),
            withSpring(1, { damping: 12, stiffness: 320, mass: 0.6 })
        );
    };

    useEffect(() => {
        if (prevValueRef.current !== value) {
            prevValueRef.current = value;
            playSquash();
        }
    }, [value]);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
    }));

    const handleValueChange = (nextVal: boolean) => {
        prevValueRef.current = nextVal;
        playSquash();
        onValueChange?.(nextVal);
    };

    return (
        <Animated.View style={animStyle}>
            <Switch value={value} onValueChange={handleValueChange} {...rest} />
        </Animated.View>
    );
}

/**
 * Tactile Squash Pressable for toggle chips/pills (e.g., WhatsApp/SMS/Email triggers).
 */
export interface SquashPressableProps {
    onPress: () => void;
    active?: boolean;
    disabled?: boolean;
    containerStyle?: StyleProp<ViewStyle>;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
    accessibilityLabel?: string;
    testID?: string;
    haptic?: boolean;
}

export function SquashPressable({
    onPress,
    disabled,
    containerStyle,
    style,
    children,
    accessibilityLabel,
    testID,
    haptic = true,
}: SquashPressableProps) {
    const reducedMotion = safeReducedMotion();
    const scaleX = useSharedValue(1);
    const scaleY = useSharedValue(1);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
    }));

    const handlePress = () => {
        if (disabled) return;
        if (haptic) triggerHaptic("light");
        if (!reducedMotion) {
            scaleX.value = withSequence(
                withTiming(1.06, { duration: 70 }),
                withSpring(1, { damping: 14, stiffness: 300 })
            );
            scaleY.value = withSequence(
                withTiming(0.92, { duration: 70 }),
                withSpring(1, { damping: 14, stiffness: 300 })
            );
        }
        onPress();
    };

    return (
        <Animated.View style={[containerStyle, animStyle]}>
            <Pressable
                onPress={handlePress}
                disabled={disabled}
                style={({ pressed }) => [style, pressed && !disabled && { opacity: 0.88 }]}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                testID={testID}
            >
                {children}
            </Pressable>
        </Animated.View>
    );
}

/**
 * Pattern #7 — Button to Progress
 * Submit CTA that compresses slightly during loading, displays a crisp spinner pill,
 * and morphs to an emerald checkmark badge on verified completion.
 */
export interface ProgressSubmitButtonProps {
    label: string;
    loadingLabel?: string;
    successLabel?: string;
    onPress: () => void;
    loading?: boolean;
    succeeded?: boolean;
    disabled?: boolean;
    icon?: keyof typeof Ionicons.glyphMap;
    backgroundColor?: string;
    successColor?: string;
    style?: StyleProp<ViewStyle>;
    textStyle?: StyleProp<TextStyle>;
    testID?: string;
    accessibilityLabel?: string;
}

export function ProgressSubmitButton({
    label,
    loadingLabel,
    successLabel = "Saved",
    onPress,
    loading = false,
    succeeded = false,
    disabled = false,
    icon = "checkmark-circle",
    backgroundColor = "#0B1E3D",
    successColor = "#10B981",
    style,
    textStyle,
    testID,
    accessibilityLabel,
}: ProgressSubmitButtonProps) {
    const reducedMotion = safeReducedMotion();
    const scale = useSharedValue(1);
    const prevSucceededRef = useRef(succeeded);

    useEffect(() => {
        if (reducedMotion) return;
        if (succeeded && !prevSucceededRef.current) {
            triggerHaptic("success");
            scale.value = withSequence(
                withTiming(0.95, { duration: 70 }),
                withSpring(1.03, { damping: 12, stiffness: 280 }),
                withSpring(1, { damping: 16, stiffness: 260 })
            );
        } else if (loading) {
            scale.value = withSpring(0.975, { damping: 18, stiffness: 260 });
        } else {
            scale.value = withSpring(1, { damping: 18, stiffness: 260 });
        }
        prevSucceededRef.current = succeeded;
    }, [loading, succeeded, reducedMotion, scale]);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    const isBusy = Boolean(loading || succeeded);
    const effectiveBg = succeeded ? successColor : backgroundColor;

    return (
        <Animated.View style={[styles.progressBtnWrap, animStyle]}>
            <Pressable
                onPress={() => {
                    if (disabled || isBusy) return;
                    triggerHaptic("medium");
                    onPress();
                }}
                disabled={disabled || isBusy}
                testID={testID}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel || label}
                accessibilityState={{ disabled: Boolean(disabled || isBusy), busy: Boolean(loading) }}
                style={({ pressed }) => [
                    styles.progressBtn,
                    { backgroundColor: effectiveBg },
                    (disabled && !succeeded) && { opacity: 0.58 },
                    loading && { opacity: 0.9 },
                    pressed && !disabled && !isBusy && { opacity: 0.9, transform: [{ scale: 0.985 }] },
                    style,
                ]}
            >
                {succeeded ? (
                    <View style={styles.btnContentRow}>
                        <Ionicons name="checkmark-circle" size={19} color="#FFFFFF" />
                        <Text style={[styles.progressBtnText, textStyle]}>{successLabel}</Text>
                    </View>
                ) : loading ? (
                    <View style={styles.btnContentRow}>
                        <ActivityIndicator color="#FFFFFF" size="small" />
                        {!!loadingLabel && (
                            <Text style={[styles.progressBtnText, textStyle]}>{loadingLabel}</Text>
                        )}
                    </View>
                ) : (
                    <View style={styles.btnContentRow}>
                        <Text style={[styles.progressBtnText, textStyle]}>{label}</Text>
                        {!!icon && <Ionicons name={icon} size={18} color="#FFFFFF" />}
                    </View>
                )}
            </Pressable>
        </Animated.View>
    );
}

/**
 * Pattern #9 — Hold to Confirm
 * Protects high-risk CRM mutations (e.g., Closing a Lead/Deal as Lost) against accidental single taps
 * by filling a smooth UI-thread progress bar while held and cancelling on early release.
 */
export interface HoldToConfirmButtonProps {
    label: string;
    holdingLabel?: string;
    onConfirm: () => void;
    holdDurationMs?: number;
    disabled?: boolean;
    loading?: boolean;
    color?: string;
    fillColor?: string;
    style?: StyleProp<ViewStyle>;
    textStyle?: StyleProp<TextStyle>;
    testID?: string;
    accessibilityLabel?: string;
}

export function HoldToConfirmButton({
    label,
    holdingLabel = "Keep holding...",
    onConfirm,
    holdDurationMs = 900,
    disabled = false,
    loading = false,
    color = "#EF4444",
    fillColor = "#B91C1C",
    style,
    textStyle,
    testID,
    accessibilityLabel,
}: HoldToConfirmButtonProps) {
    const reducedMotion = safeReducedMotion();
    const [holding, setHolding] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const confirmedRef = useRef(false);
    const progress = useSharedValue(0);
    const scale = useSharedValue(1);
    const trackWidth = useSharedValue(0);

    const clearHoldTimer = () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    };

    useEffect(() => {
        return () => {
            clearHoldTimer();
        };
    }, []);

    const startHold = () => {
        if (disabled || loading) return;
        confirmedRef.current = false;
        setHolding(true);
        triggerHaptic("light");

        if (!reducedMotion) {
            scale.value = withTiming(0.975, { duration: 100 });
            progress.value = withTiming(1, { duration: holdDurationMs, easing: Easing.linear });
        } else {
            progress.value = 1;
        }

        clearHoldTimer();
        timerRef.current = setTimeout(() => {
            confirmedRef.current = true;
            setHolding(false);
            triggerHaptic("heavy");
            triggerHaptic("success");
            if (!reducedMotion) {
                scale.value = withSpring(1, { damping: 14, stiffness: 280 });
            }
            progress.value = 0;
            onConfirm();
        }, holdDurationMs);
    };

    const cancelHold = () => {
        if (confirmedRef.current) return;
        clearHoldTimer();
        setHolding(false);
        cancelAnimation(progress);
        progress.value = reducedMotion ? 0 : withTiming(0, { duration: 150 });
        scale.value = reducedMotion ? 1 : withSpring(1, { damping: 16, stiffness: 280 });
    };

    const wrapAnimStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    const fillAnimStyle = useAnimatedStyle(() => {
        const w = Math.max(0, trackWidth.value * progress.value);
        return {
            opacity: progress.value > 0 ? 1 : 0,
            transform: [{ translateX: (w - 1) / 2 }, { scaleX: Math.max(0.01, w) }],
        };
    });

    return (
        <Animated.View style={[styles.holdWrap, wrapAnimStyle]}>
            <Pressable
                onPressIn={startHold}
                onPressOut={cancelHold}
                disabled={disabled || loading}
                onLayout={(e) => {
                    trackWidth.value = e.nativeEvent.layout.width;
                }}
                testID={testID}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel || label}
                accessibilityHint={`Press and hold for ${Math.round(holdDurationMs / 100) / 10} seconds to confirm`}
                accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
                style={[
                    styles.holdBtn,
                    { backgroundColor: color },
                    (disabled || loading) && { opacity: 0.55 },
                    style,
                ]}
            >
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.holdFill,
                        { backgroundColor: fillColor },
                        fillAnimStyle,
                    ]}
                />
                {loading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                    <View style={styles.btnContentRow}>
                        <Ionicons
                            name={holding ? "radio-button-on" : "hand-left-outline"}
                            size={15}
                            color="#FFFFFF"
                        />
                        <Text style={[styles.holdBtnText, textStyle]}>
                            {holding ? holdingLabel : label}
                        </Text>
                    </View>
                )}
            </Pressable>
        </Animated.View>
    );
}

export type MenuOrigin = "bottom" | "bottom-right" | "top-right" | "center";

/**
 * Pattern #5 — Origin-Aware Menu Sheet
 * Animates a modal sheet/menu smoothly from its trigger corner (`top-right` Sort/Filter,
 * `bottom-right` FAB, or `bottom`) using pure GPU transforms (`translateX`, `translateY`, `scale`, `opacity`).
 */
export interface OriginAwareSheetProps {
    visible?: boolean;
    origin?: MenuOrigin;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
}

export function OriginAwareSheet({
    visible = true,
    origin = "bottom",
    style,
    children,
}: OriginAwareSheetProps) {
    const reducedMotion = safeReducedMotion();
    const initOffsetX = origin === "top-right" || origin === "bottom-right" ? 18 : 0;
    const initOffsetY = origin === "top-right" ? -14 : origin === "center" ? 10 : 24;

    const tx = useSharedValue(visible ? 0 : initOffsetX);
    const ty = useSharedValue(visible ? 0 : initOffsetY);
    const scale = useSharedValue(visible ? 1 : 0.93);
    const opacity = useSharedValue(visible ? 1 : 0);

    useEffect(() => {
        if (!visible) return;
        if (reducedMotion) {
            tx.value = 0;
            ty.value = 0;
            scale.value = 1;
            opacity.value = 1;
            return;
        }
        tx.value = initOffsetX;
        ty.value = initOffsetY;
        scale.value = 0.93;
        opacity.value = 0;

        const springCfg = { damping: 22, stiffness: 280, mass: 0.72 };
        tx.value = withSpring(0, springCfg);
        ty.value = withSpring(0, springCfg);
        scale.value = withSpring(1, springCfg);
        opacity.value = withTiming(1, { duration: 165, easing: Easing.out(Easing.cubic) });
    }, [visible, initOffsetX, initOffsetY, reducedMotion, tx, ty, scale, opacity]);

    const sheetAnimStyle = useAnimatedStyle(() => ({
        opacity: opacity.value,
        transform: [
            { translateX: tx.value },
            { translateY: ty.value },
            { scale: scale.value },
        ],
    }));

    return (
        <Animated.View style={[style, sheetAnimStyle]}>
            {children}
        </Animated.View>
    );
}

/**
 * Pattern #6 (Mobile Adaptation) — Tactile Press-Spring
 * Replaces desktop cursor hover attraction with native UI-thread press-compression (`0.955`)
 * and spring rebound + crisp haptic feedback across action buttons & grid tiles.
 */
export interface TactilePressableProps {
    onPress?: () => void;
    disabled?: boolean;
    containerStyle?: StyleProp<ViewStyle>;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
    haptic?: "none" | "light" | "selection" | "medium";
    scaleTo?: number;
    hitSlop?: { top?: number; bottom?: number; left?: number; right?: number };
    accessibilityRole?: "button" | "tab" | "link" | "none";
    accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean; disabled?: boolean; busy?: boolean };
    testID?: string;
}

export function TactilePressable({
    onPress,
    disabled = false,
    containerStyle,
    style,
    children,
    haptic = "selection",
    scaleTo = 0.955,
    hitSlop,
    accessibilityRole = "button",
    accessibilityLabel,
    accessibilityState,
    testID,
}: TactilePressableProps) {
    const reducedMotion = safeReducedMotion();
    const scale = useSharedValue(1);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    return (
        <Animated.View style={[containerStyle, animStyle]}>
            <Pressable
                onPress={() => {
                    if (disabled) return;
                    if (haptic !== "none") triggerHaptic(haptic);
                    onPress?.();
                }}
                onPressIn={() => {
                    if (disabled || reducedMotion) return;
                    scale.value = withTiming(scaleTo, { duration: 75 });
                }}
                onPressOut={() => {
                    if (reducedMotion) return;
                    scale.value = withSpring(1, { damping: 14, stiffness: 320, mass: 0.65 });
                }}
                disabled={disabled}
                hitSlop={hitSlop}
                style={({ pressed }) => [style, pressed && !disabled && { opacity: 0.9 }]}
                accessibilityRole={accessibilityRole}
                accessibilityLabel={accessibilityLabel}
                accessibilityState={accessibilityState}
                testID={testID}
            >
                {children}
            </Pressable>
        </Animated.View>
    );
}

/**
 * Pattern #1 — Search Expand Focus Container
 * Illuminates border glow & scales search icon subtly on focus without hiding right-side
 * Sort/Filter controls or triggering Yoga layout thrashing.
 */
export interface SearchExpandContainerProps {
    focused: boolean;
    accentColor?: string;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
}

export function SearchExpandContainer({
    focused,
    accentColor = "#3B82F6",
    style,
    children,
}: SearchExpandContainerProps) {
    const reducedMotion = safeReducedMotion();
    const scale = useSharedValue(1);

    useEffect(() => {
        if (reducedMotion) {
            scale.value = 1;
            return;
        }
        scale.value = withSpring(focused ? 1.012 : 1, {
            damping: 20,
            stiffness: 290,
            mass: 0.7,
        });
    }, [focused, reducedMotion, scale]);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    return (
        <Animated.View
            style={[
                style,
                focused && {
                    borderColor: accentColor,
                    backgroundColor: "rgba(255, 255, 255, 0.14)",
                },
                animStyle,
            ]}
        >
            {children}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    flex1: { flex: 1 },
    glidingBar: {
        position: "absolute",
        left: 0,
        bottom: 0,
        width: 1,
    },
    progressBtnWrap: {
        flex: 1,
        minHeight: 50,
    },
    progressBtn: {
        height: 50,
        minHeight: 50,
        width: "100%",
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 18,
    },
    btnContentRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
    },
    progressBtnText: {
        color: "#FFFFFF",
        fontSize: 15.5,
        fontWeight: "800",
    },
    holdWrap: {
        flex: 1,
    },
    holdBtn: {
        height: 46,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 14,
        overflow: "hidden",
        position: "relative",
    },
    holdFill: {
        position: "absolute",
        top: 0,
        bottom: 0,
        left: 0,
        width: 1,
    },
    holdBtnText: {
        color: "#FFFFFF",
        fontSize: 14,
        fontWeight: "800",
    },
});
