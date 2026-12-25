import React, { useState } from 'react';
import {
    View, Text, TextInput, TouchableOpacity, StyleSheet,
    Modal, FlatList, Animated
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFormTheme } from "@/components/form/FormPrimitives";
import { ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";

interface MultiSearchableDropdownProps {
    visible: boolean;
    onClose: () => void;
    options: { label: string, value: string }[];
    selectedValues: string[];
    onToggle: (v: string) => void;
    placeholder: string;
}

export function MultiSearchableDropdown({
    visible, onClose, options, selectedValues, onToggle, placeholder
}: MultiSearchableDropdownProps) {
    const ft = useFormTheme();
    const [search, setSearch] = useState("");
    
    const filtered = (options || []).filter(o =>
        o?.label?.toString().toLowerCase().includes(search.toLowerCase())
    );

    return (
        <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
            <View style={actionSheetStyles.modalOverlay}>
                <View style={[styles.modalContent, { backgroundColor: ft.pageBg, borderColor: ft.cardBorder, borderWidth: 1 }]}>
                    <ActionSheetHeader
                        title={placeholder}
                        subtitle={`${selectedValues.length} selected`}
                        accentColor={ft.accentBlueSolid}
                        icon="checkmark-done-outline"
                        onClose={onClose}
                        accessibilityLabel={`Close ${placeholder}`}
                    />
                    <View style={{ paddingHorizontal: 18, paddingTop: 14, flex: 1 }}>
                        <TextInput
                            style={[styles.modalSearchInput, { backgroundColor: ft.inputBg, color: ft.primaryText, borderColor: ft.cardBorder, borderWidth: 1 }]}
                            placeholder="Search..."
                            value={search}
                            onChangeText={setSearch}
                            placeholderTextColor={ft.mutedText}
                        />
                        <FlatList
                            data={filtered}
                            keyExtractor={(item, idx) => `${item.value}-${idx}`}
                            renderItem={({ item }) => {
                                const active = selectedValues.includes(item.value);
                                return (
                                    <TouchableOpacity
                                        style={[
                                            styles.modalListItem,
                                            { borderBottomColor: ft.cardBorder },
                                            active && { backgroundColor: ft.accentSoft, paddingHorizontal: 10, borderRadius: 10 },
                                            { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
                                        ]}
                                        onPress={() => onToggle(item.value)}
                                    >
                                        <Text style={[styles.modalListItemText, { color: active ? ft.accentBlue : ft.primaryText, fontWeight: active ? '700' : '500' }]}>
                                            {item.label}
                                        </Text>
                                        <Ionicons
                                            name={active ? "checkbox" : "square-outline"}
                                            size={22}
                                            color={active ? ft.accentBlueSolid : ft.mutedText}
                                        />
                                    </TouchableOpacity>
                                );
                            }}
                            ListEmptyComponent={
                                <View style={{ alignItems: 'center', marginTop: 60 }}>
                                    <Ionicons name="search-outline" size={48} color={ft.cardBorder} />
                                    <Text style={[styles.modalEmptyText, { color: ft.secondaryText }]}>No matching results found</Text>
                                </View>
                            }
                            keyboardShouldPersistTaps="handled"
                        />
                        <TouchableOpacity
                            style={{ backgroundColor: ft.accentBlueSolid, height: 50, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginTop: 10, marginBottom: 16 }}
                            onPress={onClose}
                        >
                            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>Done</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        height: '82%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        overflow: 'hidden',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '800',
    },
    modalSearchInput: {
        height: 50,
        borderRadius: 14,
        paddingHorizontal: 16,
        marginBottom: 16,
    },
    modalListItem: {
        paddingVertical: 16,
        borderBottomWidth: 1,
    },
    modalListItemText: {
        fontSize: 16,
    },
    modalEmptyText: {
        marginTop: 12,
        fontSize: 14,
    }
});
