import React, { useRef, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, PanResponder } from "react-native";

interface Point {
    x: number;
    y: number;
}

interface Props {
    label: string;
    onSigned: (signatureRef: string | null) => void;
    height?: number;
}

/**
 * Pure-RN touch signature pad storing stroke points without extra native dependencies.
 */
export default function SignaturePad({ label, onSigned, height = 140 }: Props) {
    const [strokes, setStrokes] = useState<Point[][]>([]);
    const strokesRef = useRef<Point[][]>([]);

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (evt) => {
                const { locationX, locationY } = evt.nativeEvent;
                const next = [...strokesRef.current, [{ x: locationX, y: locationY }]];
                strokesRef.current = next;
                setStrokes(next);
            },
            onPanResponderMove: (evt) => {
                const { locationX, locationY } = evt.nativeEvent;
                if (strokesRef.current.length === 0) return;
                const copy = strokesRef.current.slice();
                copy[copy.length - 1] = [...copy[copy.length - 1], { x: locationX, y: locationY }];
                strokesRef.current = copy;
                setStrokes(copy);
            },
            onPanResponderRelease: () => {
                if (strokesRef.current.length > 0) {
                    const totalPts = strokesRef.current.reduce((s, a) => s + a.length, 0);
                    onSigned(`rn-sig-${totalPts}pts-${Date.now()}`);
                }
            },
        })
    ).current;

    const clear = () => {
        strokesRef.current = [];
        setStrokes([]);
        onSigned(null);
    };

    return (
        <View style={styles.wrap}>
            <View style={styles.header}>
                <Text style={styles.label}>{label}</Text>
                <TouchableOpacity onPress={clear}>
                    <Text style={styles.clearBtn}>Clear</Text>
                </TouchableOpacity>
            </View>
            <View style={[styles.pad, { height }]} {...panResponder.panHandlers}>
                {strokes.length === 0 && (
                    <Text style={styles.placeholder}>Sign here with finger</Text>
                )}
                {strokes.map((stroke, si) =>
                    stroke.map((pt, pi) => (
                        <View
                            key={`${si}-${pi}`}
                            style={[
                                styles.dot,
                                { left: Math.max(0, pt.x - 2), top: Math.max(0, pt.y - 2) },
                            ]}
                        />
                    ))
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { marginVertical: 8 },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
    label: { fontSize: 13, fontWeight: "700", color: "#E2E8F0" },
    clearBtn: { fontSize: 12, fontWeight: "700", color: "#38BDF8" },
    pad: {
        backgroundColor: "#0F172A",
        borderRadius: 12,
        borderWidth: 1,
        borderColor: "#334155",
        overflow: "hidden",
        justifyContent: "center",
        alignItems: "center",
    },
    placeholder: { color: "#64748B", fontSize: 12 },
    dot: { position: "absolute", width: 4, height: 4, borderRadius: 2, backgroundColor: "#38BDF8" },
});
