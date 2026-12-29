import React, { useState } from "react";
import {
    ActivityIndicator,
    ReturnKeyTypeOptions,
    StyleProp,
    TextInput,
    TextStyle,
    ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import HeroSearchActionControls from "@/components/common/HeroSearchActionControls";
import { SearchExpandContainer, TactilePressable } from "@/components/common/MotionPrimitives";

export interface HeroSearchBarProps {
    value: string;
    onChangeText: (text: string) => void;
    onClear?: () => void;
    placeholder: string;
    accentColor?: string;
    badgeTextColor?: string;
    searching?: boolean;
    onPressSort: () => void;
    onPressFilter: () => void;
    sortActive?: boolean;
    filterCount?: number;
    sortAccessibilityLabel?: string;
    filterAccessibilityLabel?: string;
    searchAccessibilityLabel?: string;
    clearAccessibilityLabel?: string;
    returnKeyType?: ReturnKeyTypeOptions;
    iconSize?: number;
    containerStyle?: StyleProp<ViewStyle>;
    inputStyle?: StyleProp<TextStyle>;
}

/**
 * Shared dark-hero Search Bar featuring Pattern #1 (Search Expand glow + spring scale on focus)
 * paired with right-aligned Sort & Filter controls (`HeroSearchActionControls`).
 */
export default function HeroSearchBar({
    value,
    onChangeText,
    onClear,
    placeholder,
    accentColor = "#2563EB",
    badgeTextColor = "#0B1E3D",
    searching = false,
    onPressSort,
    onPressFilter,
    sortActive = false,
    filterCount = 0,
    sortAccessibilityLabel = "Sort",
    filterAccessibilityLabel = "Filter",
    searchAccessibilityLabel,
    clearAccessibilityLabel = "Clear search",
    returnKeyType = "search",
    iconSize = 17,
    containerStyle,
    inputStyle,
}: HeroSearchBarProps) {
    const [focused, setFocused] = useState(false);

    return (
        <SearchExpandContainer focused={focused} accentColor={accentColor} style={containerStyle}>
            <Ionicons
                name="search"
                size={iconSize}
                color={focused ? accentColor : "#94A3B8"}
            />
            <TextInput
                style={inputStyle}
                placeholder={placeholder}
                placeholderTextColor="#94A3B8"
                value={value}
                onChangeText={onChangeText}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                returnKeyType={returnKeyType}
                accessibilityLabel={searchAccessibilityLabel}
            />
            {searching && (
                <ActivityIndicator
                    size="small"
                    color={accentColor}
                    style={{ marginRight: 4 }}
                />
            )}
            {value.length > 0 && (
                <TactilePressable
                    onPress={() => {
                        if (onClear) onClear();
                        else onChangeText("");
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel={clearAccessibilityLabel}
                    scaleTo={0.9}
                >
                    <Ionicons name="close-circle" size={iconSize} color="#94A3B8" />
                </TactilePressable>
            )}
            <HeroSearchActionControls
                onPressSort={onPressSort}
                onPressFilter={onPressFilter}
                sortActive={sortActive}
                filterCount={filterCount}
                accentColor={accentColor}
                badgeTextColor={badgeTextColor}
                sortAccessibilityLabel={sortAccessibilityLabel}
                filterAccessibilityLabel={filterAccessibilityLabel}
            />
        </SearchExpandContainer>
    );
}
