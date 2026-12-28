import React, { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, ScrollView, TouchableOpacity,
    TextInput, ActivityIndicator, Alert, SafeAreaView
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { getInventoryById, updateInventory } from "@/services/inventory.service";
import FormHeroHeader from "@/components/form/FormHeroHeader";

export default function ManageTagsScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme } = useTheme();
    const { getLookupsByType } = useLookup();
    const lookupTags = getLookupsByType("Tag").map((l: any) => l?.lookup_value).filter(Boolean);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [tags, setTags] = useState<string[]>([]);
    const [newTag, setNewTag] = useState('');

    useEffect(() => {
        if (id) fetchInventory();
    }, [id]);

    const fetchInventory = async () => {
        try {
            const body = await getInventoryById(id!);
            const data = body.data || body;
            
            // Normalize tags: backend stores them as a comma-separated string
            let rawTags = data.tags || [];
            let processedTags: string[] = [];
            
            if (Array.isArray(rawTags)) {
                processedTags = rawTags.map((t: any) => String(t).trim()).filter(t => Boolean(t) && t !== '-');
            } else if (typeof rawTags === 'string') {
                processedTags = rawTags.split(',').map(t => t.trim()).filter(t => Boolean(t) && t !== '-');
            }
            
            setTags(processedTags);
        } catch (error) {
            console.error("Fetch error:", error);
            Alert.alert("Error", "Failed to load tags");
        } finally {
            setLoading(false);
        }
    };

    const handleAddTag = () => {
        const trimmed = newTag.trim();
        if (!trimmed) return;
        if (tags.includes(trimmed)) {
            Alert.alert("Duplicate", "This tag already exists.");
            return;
        }
        setTags([...tags, trimmed]);
        setNewTag('');
    };

    const handleRemoveTag = (tagToRemove: string) => {
        setTags(tags.filter(t => t !== tagToRemove));
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            // Save as a comma-separated string to match Web CRM expectations
            const tagsString = tags.join(', ');
            await updateInventory(id!, { tags: tagsString });
            Alert.alert("Success", "Tags updated successfully", [
                { text: "OK", onPress: () => router.back() }
            ]);
        } catch (error: any) {
            console.error("Save error:", error);
            const isLock = error?.response?.status === 503 && (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' || error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            Alert.alert(isLock ? "Maintenance Mode" : "Error", isLock ? (error?.response?.data?.message || "Inventory maintenance in progress. Please try again later.") : "Failed to save tags");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <View style={[styles.center, { backgroundColor: theme.background }]}>
                <ActivityIndicator size="large" color="#2563EB" />
            </View>
        );
    }

    const accentBlue = theme.background === '#121212' || theme.background === '#0F172A' ? '#60A5FA' : '#2563EB';

    return (
        <View style={[styles.container, { backgroundColor: theme.background }]}>
            <FormHeroHeader
                title="Manage Tags"
                subtitle="Inventory Labels & Filters"
                badgeLabel="TAGS"
                onBack={() => router.back()}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <View style={styles.content}>
                <View style={[styles.inputContainer, { borderColor: theme.border, backgroundColor: theme.card }]}>
                    <TextInput
                        style={[styles.input, { color: theme.text }]}
                        placeholder="Type a new tag..."
                        placeholderTextColor={theme.textLight}
                        value={newTag}
                        onChangeText={setNewTag}
                        onSubmitEditing={handleAddTag}
                    />
                    <TouchableOpacity onPress={handleAddTag} style={[styles.addBtn, { backgroundColor: "#0B1E3D" }]}>
                        <Ionicons name="add" size={24} color="#fff" />
                    </TouchableOpacity>
                </View>

                <View style={styles.tagsContainer}>
                    {lookupTags.length > 0 && (
                        <View style={{ marginBottom: 18 }}>
                            <Text style={[styles.sectionLabel, { color: theme.textLight }]}>CRM TAG PRESETS</Text>
                            <View style={styles.tagsInner}>
                                {lookupTags.map((preset: string) => {
                                    const active = tags.includes(preset);
                                    return (
                                        <TouchableOpacity
                                            key={preset}
                                            onPress={() => active ? handleRemoveTag(preset) : setTags(prev => [...prev, preset])}
                                            style={[
                                                styles.tagChip,
                                                {
                                                    backgroundColor: active ? '#2563EB' : theme.card,
                                                    borderColor: active ? '#2563EB' : theme.border,
                                                }
                                            ]}
                                        >
                                            <Text style={[styles.tagText, { color: active ? '#fff' : theme.text }]}>+ {preset}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>
                    )}
                    <Text style={[styles.sectionLabel, { color: theme.textLight }]}>ACTIVE TAGS</Text>
                    <ScrollView contentContainerStyle={styles.tagsInner}>
                        {(!tags || !Array.isArray(tags) || tags.length === 0) ? (
                            <Text style={[styles.emptyText, { color: theme.textLight }]}>No tags added yet.</Text>
                        ) : (
                            tags.map(tag => (
                                <View key={tag} style={[styles.tagChip, { backgroundColor: '#2563EB18', borderColor: '#2563EB35' }]}>
                                    <Text style={[styles.tagText, { color: accentBlue }]}>{tag}</Text>
                                    <TouchableOpacity onPress={() => handleRemoveTag(tag)} style={styles.removeTag}>
                                        <Ionicons name="close-circle" size={18} color={accentBlue} />
                                    </TouchableOpacity>
                                </View>
                            ))
                        )}
                    </ScrollView>
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' },
    backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontSize: 18, fontWeight: '800' },
    saveBtn: { fontSize: 16, fontWeight: '800' },
    content: { padding: 16 },
    inputContainer: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, paddingLeft: 14, overflow: 'hidden', marginBottom: 22 },
    input: { flex: 1, height: 48, fontSize: 15, fontWeight: '600' },
    addBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    tagsContainer: { flex: 1 },
    sectionLabel: { fontSize: 11, fontWeight: '800', marginBottom: 12, letterSpacing: 1 },
    tagsInner: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tagChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
    tagText: { fontSize: 14, fontWeight: '700' },
    removeTag: { marginLeft: 8 },
    emptyText: { fontSize: 14, fontStyle: 'italic', marginTop: 10 },
});
