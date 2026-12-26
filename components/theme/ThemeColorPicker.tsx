import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
    View,
    Text,
    TextInput,
    StyleSheet,
    TouchableOpacity,
    PanResponder,
    LayoutChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
    buildCustomPaletteDefinition,
    hexToHsv,
    hsvToHex,
    normalizeHexColor,
} from '@/utils/themeColor';

const HUE_STOPS = 72;
const SHADE_STOPS = 48;

interface GradientSliderProps {
    label: string;
    valueText: string;
    ratio: number; // 0..1
    colors: string[];
    thumbColor: string;
    borderColor: string;
    labelColor: string;
    valueColor: string;
    onRatioChange: (ratio: number, isRelease: boolean) => void;
    testID?: string;
}

const GradientSlider = memo(function GradientSlider({
    label,
    valueText,
    ratio,
    colors,
    thumbColor,
    borderColor,
    labelColor,
    valueColor,
    onRatioChange,
    testID,
}: GradientSliderProps) {
    const trackRef = useRef<View>(null);
    const widthRef = useRef(0);
    const pageXRef = useRef<number | null>(null);
    const latestCallbackRef = useRef(onRatioChange);
    latestCallbackRef.current = onRatioChange;

    const computeRatio = (pageX: number, locationX?: number): number => {
        const w = widthRef.current;
        if (w <= 0) return ratio;
        let rel = 0;
        if (pageXRef.current !== null && pageX > 0) {
            rel = pageX - pageXRef.current;
        } else if (typeof locationX === 'number') {
            rel = locationX;
        }
        return Math.max(0, Math.min(1, rel / w));
    };

    const panResponder = useMemo(
        () =>
            PanResponder.create({
                onStartShouldSetPanResponder: () => true,
                onMoveShouldSetPanResponder: () => true,
                onPanResponderGrant: (evt) => {
                    const lx = evt.nativeEvent.locationX;
                    const px = evt.nativeEvent.pageX;
                    if (trackRef.current && typeof trackRef.current.measureInWindow === 'function') {
                        trackRef.current.measureInWindow((measuredX, _y, measuredW) => {
                            if (measuredW > 0) widthRef.current = measuredW;
                            if (typeof measuredX === 'number') pageXRef.current = measuredX;
                            latestCallbackRef.current(computeRatio(px, lx), false);
                        });
                    } else {
                        latestCallbackRef.current(computeRatio(px, lx), false);
                    }
                },
                onPanResponderMove: (evt, gestureState) => {
                    const px = gestureState.moveX || evt.nativeEvent.pageX;
                    latestCallbackRef.current(computeRatio(px, evt.nativeEvent.locationX), false);
                },
                onPanResponderRelease: (evt, gestureState) => {
                    const px = gestureState.moveX || evt.nativeEvent.pageX;
                    latestCallbackRef.current(computeRatio(px, evt.nativeEvent.locationX), true);
                },
                onPanResponderTerminate: (evt, gestureState) => {
                    const px = gestureState.moveX || evt.nativeEvent.pageX;
                    latestCallbackRef.current(computeRatio(px, evt.nativeEvent.locationX), true);
                },
            }),
        []
    );

    const handleLayout = (e: LayoutChangeEvent) => {
        widthRef.current = e.nativeEvent.layout.width;
    };

    const clampedPct = Math.max(0, Math.min(100, ratio * 100));

    return (
        <View style={styles.sliderBlock}>
            <View style={styles.sliderLabelRow}>
                <Text style={[styles.sliderLabel, { color: labelColor }]}>{label}</Text>
                <Text style={[styles.sliderValue, { color: valueColor }]}>{valueText}</Text>
            </View>
            <View
                ref={trackRef}
                testID={testID}
                onLayout={handleLayout}
                style={[styles.trackOuter, { borderColor }]}
                {...panResponder.panHandlers}
            >
                <View style={styles.trackGradient} pointerEvents="none">
                    {colors.map((c, idx) => (
                        <View key={idx} style={[styles.trackSegment, { backgroundColor: c }]} />
                    ))}
                </View>
                <View
                    pointerEvents="none"
                    style={[
                        styles.thumb,
                        {
                            left: `${clampedPct}%`,
                            backgroundColor: thumbColor,
                        },
                    ]}
                />
            </View>
        </View>
    );
});

export interface ThemeColorPickerProps {
    activeHex: string;
    isCustomActive: boolean;
    isDarkMode: boolean;
    textColor: string;
    textLightColor: string;
    borderColor: string;
    inputBg: string;
    onSelectColor: (hex: string) => void;
    onResetDefault: () => void;
}

export default function ThemeColorPicker({
    activeHex,
    isCustomActive,
    isDarkMode,
    textColor,
    textLightColor,
    borderColor,
    inputBg,
    onSelectColor,
    onResetDefault,
}: ThemeColorPickerProps) {
    const normalizedProp = normalizeHexColor(activeHex) || '#2563EB';
    const [hsv, setHsv] = useState(() => hexToHsv(normalizedProp));
    const [hexInput, setHexInput] = useState(normalizedProp);
    const [exactHex, setExactHex] = useState(normalizedProp);

    useEffect(() => {
        const nextHex = normalizeHexColor(activeHex);
        if (!nextHex) return;
        setHexInput(nextHex);
        setExactHex(nextHex);
        setHsv(hexToHsv(nextHex));
    }, [activeHex]);

    const currentHex = exactHex;
    const previewPalette = useMemo(() => buildCustomPaletteDefinition(currentHex), [currentHex]);

    const hueColors = useMemo(
        () => Array.from({ length: HUE_STOPS }, (_, i) => hsvToHex((i / (HUE_STOPS - 1)) * 360, 100, 100)),
        []
    );
    const satColors = useMemo(
        () => Array.from({ length: SHADE_STOPS }, (_, i) => hsvToHex(hsv.h, (i / (SHADE_STOPS - 1)) * 100, hsv.v)),
        [hsv.h, hsv.v]
    );
    const valColors = useMemo(
        () => Array.from({ length: SHADE_STOPS }, (_, i) => hsvToHex(hsv.h, hsv.s, 12 + (i / (SHADE_STOPS - 1)) * 88)),
        [hsv.h, hsv.s]
    );

    const updateChannel = (channel: 'h' | 's' | 'v', ratio: number, isRelease: boolean) => {
        const next = { ...hsv };
        if (channel === 'h') next.h = Math.round(ratio * 360);
        if (channel === 's') next.s = Math.round(ratio * 100);
        if (channel === 'v') next.v = Math.round(12 + ratio * 88);

        const nextHex = hsvToHex(next.h, next.s, next.v);
        setHsv(next);
        setExactHex(nextHex);
        setHexInput(nextHex);
        if (isRelease) {
            onSelectColor(nextHex);
        }
    };

    const handleHexChange = (text: string) => {
        setHexInput(text.toUpperCase());
        const valid = normalizeHexColor(text);
        if (valid) {
            setExactHex(valid);
            setHsv(hexToHsv(valid));
        }
    };

    const handleApplyCustom = () => {
        const valid = normalizeHexColor(hexInput) || currentHex;
        setHexInput(valid);
        setHsv(hexToHsv(valid));
        onSelectColor(valid);
    };

    const hasPendingChanges = normalizeHexColor(currentHex) !== normalizedProp || !isCustomActive;

    return (
        <View style={styles.wrapper}>
            {/* Miniature Live Preview */}
            <View
                style={[
                    styles.previewCard,
                    {
                        backgroundColor: previewPalette.heroBg,
                        borderColor: previewPalette.heroBadgeBorder,
                    },
                ]}
            >
                <View style={styles.previewRow}>
                    <View style={styles.previewTextCol}>
                        <View
                            style={[
                                styles.previewBadge,
                                {
                                    backgroundColor: previewPalette.heroBadgeBg,
                                    borderColor: previewPalette.heroBadgeBorder,
                                },
                            ]}
                        >
                            <Text style={[styles.previewBadgeText, { color: previewPalette.heroBadgeText }]}>
                                LIVE THEME PREVIEW
                            </Text>
                        </View>
                        <Text style={styles.previewHexTitle}>{currentHex}</Text>
                        <Text style={[styles.previewSub, { color: previewPalette.heroBadgeText }]}>
                            {isCustomActive ? 'Custom Theme Active' : 'Drag sliders to craft your theme color'}
                        </Text>
                    </View>
                    <View style={[styles.previewPill, { backgroundColor: previewPalette.primary }]}>
                        <Ionicons name="color-wand-outline" size={14} color={previewPalette.onPrimary} />
                        <Text style={[styles.previewPillText, { color: previewPalette.onPrimary }]}>Accent</Text>
                    </View>
                </View>
            </View>

            {/* Interactive HSV Sliders */}
            <GradientSlider
                testID="hue-slider"
                label="Hue"
                valueText={`${hsv.h}°`}
                ratio={hsv.h / 360}
                colors={hueColors}
                thumbColor={hsvToHex(hsv.h, 100, 100)}
                borderColor={borderColor}
                labelColor={textColor}
                valueColor={textLightColor}
                onRatioChange={(r, done) => updateChannel('h', r, done)}
            />

            <GradientSlider
                testID="saturation-slider"
                label="Saturation"
                valueText={`${hsv.s}%`}
                ratio={hsv.s / 100}
                colors={satColors}
                thumbColor={currentHex}
                borderColor={borderColor}
                labelColor={textColor}
                valueColor={textLightColor}
                onRatioChange={(r, done) => updateChannel('s', r, done)}
            />

            <GradientSlider
                testID="brightness-slider"
                label="Brightness"
                valueText={`${hsv.v}%`}
                ratio={Math.max(0, Math.min(1, (hsv.v - 12) / 88))}
                colors={valColors}
                thumbColor={currentHex}
                borderColor={borderColor}
                labelColor={textColor}
                valueColor={textLightColor}
                onRatioChange={(r, done) => updateChannel('v', r, done)}
            />

            {/* Hex Input + Actions */}
            <View style={styles.controlsRow}>
                <View style={[styles.hexInputBox, { backgroundColor: inputBg, borderColor }]}>
                    <View style={[styles.hexDot, { backgroundColor: currentHex }]} />
                    <TextInput
                        value={hexInput}
                        onChangeText={handleHexChange}
                        onSubmitEditing={handleApplyCustom}
                        placeholder="#2563EB"
                        placeholderTextColor={textLightColor}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        maxLength={7}
                        style={[styles.hexInput, { color: textColor }]}
                        accessibilityLabel="Custom hex color input"
                    />
                </View>

                <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handleApplyCustom}
                    style={[
                        styles.applyBtn,
                        {
                            backgroundColor: previewPalette.primary,
                            opacity: hasPendingChanges ? 1 : 0.9,
                        },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Apply custom theme color"
                >
                    <Ionicons name="checkmark-circle-outline" size={16} color={previewPalette.onPrimary} />
                    <Text style={[styles.applyBtnText, { color: previewPalette.onPrimary }]}>Apply</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={onResetDefault}
                    style={[
                        styles.resetBtn,
                        {
                            borderColor,
                            backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#F8FAFC',
                        },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Reset theme to default color"
                >
                    <Ionicons name="refresh-outline" size={15} color={textColor} />
                    <Text style={[styles.resetBtnText, { color: textColor }]}>Default</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        gap: 14,
        paddingTop: 4,
    },
    previewCard: {
        borderRadius: 16,
        padding: 14,
        borderWidth: 1,
    },
    previewRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
    },
    previewTextCol: {
        flex: 1,
    },
    previewBadge: {
        alignSelf: 'flex-start',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        borderWidth: 1,
        marginBottom: 6,
    },
    previewBadgeText: {
        fontSize: 9,
        fontWeight: '800',
        letterSpacing: 0.6,
    },
    previewHexTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '800',
        letterSpacing: 0.4,
    },
    previewSub: {
        fontSize: 11,
        fontWeight: '600',
        marginTop: 2,
        opacity: 0.9,
    },
    previewPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
    },
    previewPillText: {
        fontSize: 12,
        fontWeight: '800',
    },
    sliderBlock: {
        gap: 6,
    },
    sliderLabelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    sliderLabel: {
        fontSize: 12,
        fontWeight: '700',
    },
    sliderValue: {
        fontSize: 12,
        fontWeight: '700',
    },
    trackOuter: {
        height: 28,
        borderRadius: 14,
        borderWidth: 1,
        justifyContent: 'center',
        position: 'relative',
    },
    trackGradient: {
        flex: 1,
        flexDirection: 'row',
        borderRadius: 13,
        overflow: 'hidden',
    },
    trackSegment: {
        flex: 1,
        height: '100%',
    },
    thumb: {
        position: 'absolute',
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2.5,
        borderColor: '#FFFFFF',
        marginLeft: -12,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.35,
        shadowRadius: 3,
        elevation: 4,
    },
    controlsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 2,
    },
    hexInputBox: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 10,
        height: 42,
        borderRadius: 12,
        borderWidth: 1,
    },
    hexDot: {
        width: 18,
        height: 18,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.4)',
    },
    hexInput: {
        flex: 1,
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.6,
    },
    applyBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 42,
        paddingHorizontal: 14,
        borderRadius: 12,
    },
    applyBtnText: {
        fontSize: 13,
        fontWeight: '800',
    },
    resetBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 42,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    resetBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
});
