import React, { useEffect } from "react";
import { Animated, Easing, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";

// Single shared global pulse driver so N live cards run 1 animation loop instead of N loops
const sharedPulseOpacity = new Animated.Value(1);
let sharedPulseSubscribers = 0;
let sharedPulseAnimation: Animated.CompositeAnimation | null = null;

function subscribeSharedPulse(): Animated.Value {
    sharedPulseSubscribers += 1;
    if (sharedPulseSubscribers === 1) {
        sharedPulseAnimation = Animated.loop(
            Animated.sequence([
                Animated.timing(sharedPulseOpacity, {
                    toValue: 0.2,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(sharedPulseOpacity, {
                    toValue: 1,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ])
        );
        sharedPulseAnimation.start();
    }
    return sharedPulseOpacity;
}

function unsubscribeSharedPulse() {
    sharedPulseSubscribers = Math.max(0, sharedPulseSubscribers - 1);
    if (sharedPulseSubscribers === 0 && sharedPulseAnimation) {
        sharedPulseAnimation.stop();
        sharedPulseAnimation = null;
        sharedPulseOpacity.setValue(1);
    }
}

function usePulseOpacity() {
    useEffect(() => {
        subscribeSharedPulse();
        return () => {
            unsubscribeSharedPulse();
        };
    }, []);

    return sharedPulseOpacity;
}

export interface LivePulseDotProps {
    size?: number;
    color?: string;
    borderColor?: string;
    style?: StyleProp<ViewStyle>;
    accessibilityLabel?: string;
    testID?: string;
}

export function LivePulseDot({
    size = 10,
    color = "#10B981",
    borderColor = "#FFFFFF",
    style,
    accessibilityLabel = "Live on website",
    testID,
}: LivePulseDotProps) {
    const opacity = usePulseOpacity();

    return (
        <Animated.View
            accessibilityLabel={accessibilityLabel}
            testID={testID}
            style={[
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: color,
                    borderWidth: 2,
                    borderColor,
                    opacity,
                },
                style,
            ]}
        />
    );
}

export interface LiveBlinkingPillProps {
    label?: string;
    testID?: string;
}

export function LiveBlinkingPill({ label = "LIVE", testID }: LiveBlinkingPillProps) {
    const opacity = usePulseOpacity();

    return (
        <Animated.View
            accessibilityLabel="Live on website"
            testID={testID}
            style={[styles.livePill, { opacity }]}
        >
            <View style={styles.livePillDot} />
            <Text style={styles.livePillText}>{label}</Text>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    livePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "rgba(16, 185, 129, 0.20)",
        borderWidth: 1,
        borderColor: "rgba(52, 211, 153, 0.55)",
        paddingHorizontal: 8,
        paddingVertical: 2.5,
        borderRadius: 6,
        alignSelf: "flex-end",
    },
    livePillDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: "#34D399",
    },
    livePillText: {
        fontSize: 9.5,
        fontWeight: "900",
        color: "#6EE7B7",
        letterSpacing: 0.6,
    },
});
