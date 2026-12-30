import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Audio } from "expo-av";
import { Ionicons } from "@expo/vector-icons";
import { buildRecordingAudioSource } from "@/utils/callAudio";

interface CallRecordingPlayerProps {
    recordingUrl: string;
    label?: string;
    compact?: boolean;
    accentColor?: string;
    isDark?: boolean;
}

export function CallRecordingPlayer({
    recordingUrl,
    label = "Call Recording",
    compact = false,
    accentColor = "#2563EB",
    isDark = false,
}: CallRecordingPlayerProps) {
    const soundRef = useRef<Audio.Sound | null>(null);
    const [loading, setLoading] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [durationMs, setDurationMs] = useState(0);
    const [positionMs, setPositionMs] = useState(0);

    useEffect(() => {
        return () => {
            if (soundRef.current) {
                soundRef.current.unloadAsync().catch(() => {});
                soundRef.current = null;
            }
        };
    }, [recordingUrl]);

    const formatClock = (ms: number) => {
        if (!ms || ms <= 0) return "0:00";
        const totalSec = Math.floor(ms / 1000);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return `${mins}:${String(secs).padStart(2, "0")}`;
    };

    const handleToggle = async () => {
        if (!recordingUrl || loading) return;

        try {
            if (playing && soundRef.current) {
                await soundRef.current.pauseAsync();
                setPlaying(false);
                return;
            }

            if (soundRef.current) {
                if (durationMs > 0 && positionMs >= durationMs - 250) {
                    await soundRef.current.setPositionAsync(0);
                }
                await soundRef.current.playAsync();
                setPlaying(true);
                return;
            }

            setLoading(true);
            const source = await buildRecordingAudioSource(recordingUrl);
            if (!source.uri) {
                setLoading(false);
                Alert.alert("Unavailable", "No valid recording URL found.");
                return;
            }

            const { sound } = await Audio.Sound.createAsync(
                source as any,
                { shouldPlay: true },
                (status: any) => {
                    if (!status?.isLoaded) return;
                    setPositionMs(status.positionMillis || 0);
                    setDurationMs(status.durationMillis || 0);
                    if (status.didJustFinish) {
                        setPlaying(false);
                    }
                }
            );
            soundRef.current = sound;
            setPlaying(true);
        } catch (err: any) {
            setPlaying(false);
            Alert.alert("Playback Error", err?.message || "Could not play recording.");
        } finally {
            setLoading(false);
        }
    };

    const pct = durationMs > 0 ? Math.min(100, Math.round((positionMs / durationMs) * 100)) : 0;

    return (
        <View
            style={[
                styles.container,
                compact && styles.containerCompact,
                {
                    backgroundColor: isDark ? "rgba(37,99,235,0.12)" : "#EFF6FF",
                    borderColor: isDark ? "rgba(96,165,250,0.28)" : "#BFDBFE",
                },
            ]}
        >
            <TouchableOpacity
                onPress={handleToggle}
                disabled={loading}
                style={[styles.playBtn, { backgroundColor: accentColor }]}
                accessibilityRole="button"
                accessibilityLabel={playing ? `Pause ${label}` : `Play ${label}`}
            >
                {loading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                    <Ionicons name={playing ? "pause" : "play"} size={compact ? 14 : 16} color="#FFFFFF" />
                )}
            </TouchableOpacity>

            <View style={styles.metaWrap}>
                <View style={styles.topRow}>
                    <Text
                        style={[styles.title, { color: isDark ? "#E2E8F0" : "#1E293B" }]}
                        numberOfLines={1}
                    >
                        {label}
                    </Text>
                    <Text style={[styles.clock, { color: isDark ? "#93C5FD" : "#1D4ED8" }]}>
                        {durationMs > 0
                            ? `${formatClock(positionMs)} / ${formatClock(durationMs)}`
                            : playing
                              ? "Playing"
                              : "Play"}
                    </Text>
                </View>
                <View style={[styles.track, { backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "#DBEAFE" }]}>
                    <View style={[styles.fill, { width: `${pct}%`, backgroundColor: accentColor }]} />
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        marginTop: 8,
    },
    containerCompact: {
        paddingHorizontal: 10,
        paddingVertical: 8,
        marginTop: 6,
    },
    playBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
    },
    metaWrap: {
        flex: 1,
        gap: 5,
    },
    topRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
    },
    title: {
        fontSize: 12,
        fontWeight: "700",
        flex: 1,
    },
    clock: {
        fontSize: 11,
        fontWeight: "800",
    },
    track: {
        height: 4,
        borderRadius: 2,
        overflow: "hidden",
    },
    fill: {
        height: 4,
        borderRadius: 2,
    },
});
