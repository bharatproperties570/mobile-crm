import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Modal, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { ActionSheetHeader, ActionGridTile, actionSheetStyles } from "@/components/ActionSheetPrimitives";
import { OriginAwareSheet } from "@/components/common/MotionPrimitives";

export interface QuickActionOption {
    key: string;
    label: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    onPress: () => void;
}

interface QuickAddActionModalProps {
    visible: boolean;
    onClose: () => void;
    title?: string;
    options: QuickActionOption[];
}

export default function QuickAddActionModal({
    visible,
    onClose,
    title = "Quick Actions",
    options,
}: QuickAddActionModalProps) {
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <Pressable style={actionSheetStyles.modalOverlay} onPress={onClose}>
                <OriginAwareSheet visible={visible} origin="bottom-right">
                <Pressable
                    onPress={(e) => e.stopPropagation()}
                    style={[
                        actionSheetStyles.sheetContainer,
                        {
                            backgroundColor: isDark ? (theme.card || "#181818") : "#FFFFFF",
                            borderColor: theme.border,
                            borderTopWidth: isDark ? 1 : 0,
                        },
                    ]}
                >
                    <ActionSheetHeader
                        title={title}
                        subtitle="Select an action"
                        accentColor="#2563EB"
                        icon="flash-outline"
                        onClose={onClose}
                        accessibilityLabel={`Close ${title}`}
                    />

                    <View style={actionSheetStyles.sheetBody}>
                        <View style={actionSheetStyles.actionGrid}>
                            {options.map((opt) => (
                                <ActionGridTile
                                    key={opt.key}
                                    icon={opt.icon as any}
                                    label={opt.label}
                                    color={opt.color}
                                    onPress={() => {
                                        onClose();
                                        opt.onPress();
                                    }}
                                />
                            ))}
                        </View>
                    </View>
                </Pressable>
                </OriginAwareSheet>
            </Pressable>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: "rgba(15, 23, 42, 0.5)",
        justifyContent: "flex-end",
    },
    sheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
        paddingBottom: 34,
    },
    sheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },
    sheetTitle: {
        fontSize: 17,
        fontWeight: "800",
    },
    optionRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    optionLabel: {
        fontSize: 14.5,
        fontWeight: "700",
    },
    optionSub: {
        fontSize: 12,
        marginTop: 2,
    },
});
