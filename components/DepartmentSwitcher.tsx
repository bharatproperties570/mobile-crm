import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useDepartment, Department } from "@/context/DepartmentContext";

export default function DepartmentSwitcher() {
    const { currentDept, setDepartment } = useDepartment();

    const depts: { name: Department; icon: string; label: string; color: string }[] = [
        { name: 'All', icon: 'layers', label: 'All', color: '#4F46E5' },
        { name: 'Sales', icon: 'trending-up', label: 'Sales', color: '#2563EB' },
        { name: 'Rental', icon: 'key', label: 'Rental', color: '#0F766E' },
        { name: 'Inventory', icon: 'business', label: 'Inventory', color: '#D97706' },
        { name: 'Post-Sales', icon: 'receipt', label: 'Post-Sales', color: '#10B981' },
    ];

    return (
        <View style={styles.container}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hud}>
                {depts.map((dept) => {
                    const isActive = currentDept === dept.name;
                    return (
                        <TouchableOpacity
                            key={dept.name}
                            style={[
                                styles.btn,
                                isActive && { backgroundColor: dept.color + "20", borderColor: dept.color }
                            ]}
                            onPress={() => setDepartment(dept.name)}
                            activeOpacity={0.7}
                        >
                            <Ionicons
                                name={dept.icon as any}
                                size={16}
                                color={isActive ? dept.color : "#94A3B8"}
                            />
                            <Text style={[styles.label, { color: isActive ? dept.color : "#64748B" }]}>{dept.label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 5,
        backgroundColor: "#fff",
    },
    hud: {
        flexDirection: "row",
        backgroundColor: "#F8FAFC",
        borderRadius: 20,
        padding: 4,
        gap: 6,
        borderWidth: 1,
        borderColor: "#F1F5F9",
    },
    btn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        gap: 6,
        borderWidth: 1,
        borderColor: "transparent",
    },
    label: {
        fontSize: 12,
        fontWeight: "800",
        letterSpacing: -0.2,
    },
});
