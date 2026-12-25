import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";

function usePulseOpacity(duration = 750) {
    const opacity = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        const anim = Animated.loop(
            Animated.sequence([
                Animated.timing(opacity, {
                    toValue: 0.2,
                    duration,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 1,
                    duration,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ])
        );
        anim.start();
        return () => {
            anim.stop();
        };
    }, [opacity, duration]);

    return opacity;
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
    const opacity = usePulseOpacity(650);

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
    const opacity = usePulseOpacity(700);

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
