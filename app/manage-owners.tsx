import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    ActivityIndicator,
    Alert,
    SafeAreaView,
    Dimensions
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { getInventoryById, updateInventory, getSuggestedOwners, Inventory } from "@/services/inventory.service";
import { getContacts, Contact, contactFullName, contactPhone } from "@/services/contacts.service";
import FormHeroHeader from "@/components/form/FormHeroHeader";
import { FormSectionHeader, useFormTheme } from "@/components/form/FormPrimitives";

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const RELATIONSHIPS = [
    "Spouse", "Partner", "Child", "Parent", "Sibling",
    "Father", "Mother", "Brother", "Sister",
    "Friend", "Colleague", "Broker", "Agent", "Other"
];

const OWNER_SOURCE_OPTIONS = [
    "Deal by us",
    "Deal by competitor",
    "Family transfer",
    "Deal by yourself",
    "Update data"
];

export default function ManageOwnersScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { theme } = useTheme();
    const { getLookupsByType } = useLookup();

    const dynamicRelationships = (() => {
        const fromLookups = [
            ...getLookupsByType("Relation"),
            ...getLookupsByType("RelationshipType"),
        ]
            .map((l: any) => l?.lookup_value)
            .filter(Boolean);
        return fromLookups.length > 0 ? Array.from(new Set(fromLookups)) : RELATIONSHIPS;
    })();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [inv, setInv] = useState<Inventory | null>(null);
    const [owners, setOwners] = useState<any[]>([]);
    const [associates, setAssociates] = useState<any[]>([]);
    const [suggestedOwners, setSuggestedOwners] = useState<any[]>([]);

    // Search State
    const [searchTerm, setSearchTerm] = useState('');
    const [searching, setSearching] = useState(false);
    const [searchResults, setSearchResults] = useState<Contact[]>([]);
    const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
    const [linkRole, setLinkRole] = useState<'Property Owner' | 'Associate'>('Property Owner');
    const [linkRelationship, setLinkRelationship] = useState('');
    const [linkSource, setLinkSource] = useState('Update data');

    useEffect(() => {
        if (id) fetchInventory();
    }, [id]);

    const fetchInventory = async () => {
        try {
            const body = await getInventoryById(id!);
            const data = body.data || body; // Handle both {success, data} and direct object
            setInv(data);
            setOwners(data.owners || []);
            setAssociates(data.associates || []);
            if (typeof getSuggestedOwners === 'function') {
                getSuggestedOwners(id!).then((sRes) => {
                    const list = Array.isArray(sRes?.data) ? sRes.data : (Array.isArray(sRes) ? sRes : []);
                    setSuggestedOwners(list);
                }).catch(() => {});
            }
        } catch (error) {
            console.error("Fetch error:", error);
            Alert.alert("Error", "Failed to load inventory details");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            if (searchTerm.trim().length > 1) {
                performSearch();
            } else {
                setSearchResults([]);
            }
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const performSearch = async () => {
        setSearching(true);
        try {
            const res = await getContacts({ search: searchTerm });
            // Handle both {success, records} and other shapes
            const list = res.records || res.data || (Array.isArray(res) ? res : []);
            setSearchResults(list.slice(0, 5));
        } catch (error) {
            console.error("Search error:", error);
        } finally {
            setSearching(false);
        }
    };

    const handleAddPerson = () => {
        if (!selectedContact) return;

        const newEntry = {
            _id: selectedContact._id,
            name: contactFullName(selectedContact),
            mobile: contactPhone(selectedContact),
            phones: selectedContact.phones || [],
            emails: selectedContact.emails || []
        };

        if (linkRole === 'Property Owner') {
            if (owners.some(o => String(o?._id || o?.id || o) === String(newEntry._id))) {
                return Alert.alert("Already Added", "This contact is already an owner.");
            }
            setOwners([...owners, { ...newEntry, role: 'Property Owner', source: linkSource }]);
        } else {
            if (associates.some(a => String(a?.contact?._id || a?.contact || a?._id || a) === String(newEntry._id))) {
                return Alert.alert("Already Added", "This contact is already an associate.");
            }
            if (!linkRelationship) return Alert.alert("Input Required", "Please select a relationship for the associate.");
            setAssociates([...associates, { ...newEntry, relationship: linkRelationship }]);
        }

        // Reset search
        setSelectedContact(null);
        setSearchTerm('');
        setSearchResults([]);
        setLinkRelationship('');
        setLinkSource('Update data');
    };

    const handleRemove = (type: 'owner' | 'associate', index: number) => {
        if (type === 'owner') {
            const updated = [...owners];
            updated.splice(index, 1);
            setOwners(updated);
        } else {
            const updated = [...associates];
            updated.splice(index, 1);
            setAssociates(updated);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const primaryOwner = owners.find(o => o.role === 'Property Owner') || owners[0];
            const primaryAssociate = associates[0];
            const ownerIds = owners
                .map(o => (typeof o === 'object' ? (o._id || o.id) : o))
                .filter(Boolean);
            const ownerSources: Record<string, string> = {};
            owners.forEach(o => {
                if (typeof o === 'object' && (o._id || o.id) && o.source) {
                    ownerSources[String(o._id || o.id)] = o.source;
                }
            });
            const cleanAssociates = associates
                .map(a => {
                    const cId = typeof a === 'object' ? (a.contact?._id || a._id || a.id) : a;
                    return cId ? { contact: cId, relationship: a.relationship || '' } : null;
                })
                .filter(Boolean);

            const updates = {
                owners: ownerIds,
                ownerSources,
                associates: cleanAssociates,
                ownerName: typeof primaryOwner === 'object' ? (primaryOwner.name || primaryOwner.fullName) : (primaryOwner || ''),
                ownerPhone: typeof primaryOwner === 'object' ? (primaryOwner.mobile || primaryOwner.phones?.[0]?.number) : '',
                associatedContact: primaryAssociate?.name || primaryAssociate?.fullName || '',
                associatedPhone: primaryAssociate?.mobile || primaryAssociate?.phones?.[0]?.number || ''
            };

            await updateInventory(id!, updates);
            
            if (router.canGoBack()) {
                router.back();
            } else {
                router.replace("/(tabs)/inventory");
            }
        } catch (error: any) {
            console.error("Save error:", error);
            const isLock = error?.response?.status === 503 && (error?.response?.data?.error === 'INVENTORY_WRITE_LOCK_ACTIVE' || error?.response?.data?.code === 'INVENTORY_WRITE_LOCK_ACTIVE');
            Alert.alert(isLock ? "Maintenance Mode" : "Error", isLock ? (error?.response?.data?.message || "Inventory maintenance in progress. Please try again later.") : "Failed to save changes");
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
                title="Manage Owners"
                subtitle="Primary & Co-Owner Mapping"
                badgeLabel="OWNERS"
                onBack={() => router.back()}
                rightActionLabel="Save"
                onRightAction={handleSave}
                rightActionDisabled={saving}
                rightActionLoading={saving}
            />

            <ScrollView contentContainerStyle={styles.scroll}>
                {suggestedOwners.length > 0 && (
                    <View style={[styles.section, { backgroundColor: theme.card, borderColor: '#2563EB40' }]}>
                        <Text style={[styles.sectionTitle, { color: accentBlue }]}>Suggested Owners (AI / History)</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                            {suggestedOwners.slice(0, 6).map((s: any, i: number) => {
                                const sId = s._id || s.contactId || `sug-${i}`;
                                const sName = s.name || s.fullName || 'Suggested Owner';
                                const sPhone = s.mobile || s.phone || s.phones?.[0]?.number || '';
                                return (
                                    <TouchableOpacity
                                        key={sId}
                                        onPress={() => {
                                            if (owners.some(o => (o._id || o) === sId)) {
                                                Alert.alert("Already Added", "This suggested owner is already linked.");
                                                return;
                                            }
                                            setOwners(prev => [...prev, { _id: sId, name: sName, mobile: sPhone, role: 'Property Owner' }]);
                                        }}
                                        style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE' }}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E3A8A' }}>+ {sName}</Text>
                                        {sPhone ? <Text style={{ fontSize: 10, color: '#2563EB', marginTop: 1 }}>{sPhone}</Text> : null}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                )}

                {/* Search Section */}
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border, zIndex: 99, elevation: 99 }]}>
                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Add New Person</Text>

                    {!selectedContact ? (
                        <View style={[styles.searchContainer, { zIndex: 100, elevation: 100 }]}>
                            <View style={[styles.searchInputWrapper, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                <Ionicons name="search" size={20} color={theme.textLight} />
                                <TextInput
                                    style={[styles.searchInput, { color: theme.text }]}
                                    placeholder="Search by name or mobile..."
                                    placeholderTextColor={theme.textLight}
                                    value={searchTerm}
                                    onChangeText={setSearchTerm}
                                />
                                {searching && <ActivityIndicator size="small" color={accentBlue} />}
                            </View>

                            {searchResults.length > 0 && (
                                <View style={[styles.resultsContainer, { backgroundColor: theme.card, borderColor: theme.border }]}>
                                    {searchResults.map(contact => (
                                        <TouchableOpacity
                                            key={contact._id}
                                            style={[styles.resultItem, { borderBottomColor: theme.border }]}
                                            onPress={() => {
                                                setSelectedContact(contact);
                                                setSearchTerm('');
                                                setSearchResults([]);
                                            }}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.resultName, { color: theme.text }]}>{contactFullName(contact)}</Text>
                                                <Text style={[styles.resultPhone, { color: theme.textLight }]}>{contactPhone(contact)}</Text>
                                            </View>
                                            <Ionicons name="add-circle" size={24} color={accentBlue} />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                        </View>
                    ) : (
                        <View style={[styles.selectedCard, { backgroundColor: theme.background, borderColor: '#2563EB40' }]}>
                            <View style={styles.selectedInfo}>
                                <View style={[styles.avatar, { backgroundColor: '#2563EB20' }]}>
                                    <Text style={[styles.avatarText, { color: accentBlue }]}>{contactFullName(selectedContact).charAt(0)}</Text>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.selectedName, { color: theme.text }]}>{contactFullName(selectedContact)}</Text>
                                    <Text style={[styles.selectedPhone, { color: theme.textLight }]}>{contactPhone(selectedContact)}</Text>
                                </View>
                                <TouchableOpacity onPress={() => setSelectedContact(null)}>
                                    <Ionicons name="close-circle" size={24} color="#EF4444" />
                                </TouchableOpacity>
                            </View>

                            <View style={styles.roleRow}>
                                <TouchableOpacity
                                    style={[styles.roleBtn, linkRole === 'Property Owner' && { backgroundColor: '#2563EB', borderColor: '#2563EB' }]}
                                    onPress={() => setLinkRole('Property Owner')}
                                >
                                    <Text style={[styles.roleBtnText, linkRole === 'Property Owner' && { color: '#fff' }]}>Property Owner</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.roleBtn, linkRole === 'Associate' && { backgroundColor: '#2563EB', borderColor: '#2563EB' }]}
                                    onPress={() => setLinkRole('Associate')}
                                >
                                    <Text style={[styles.roleBtnText, linkRole === 'Associate' && { color: '#fff' }]}>Associate</Text>
                                </TouchableOpacity>
                            </View>

                            {linkRole === 'Property Owner' && (
                                <View style={styles.relationshipContainer}>
                                    <Text style={[styles.label, { color: theme.textLight }]}>Source / Reason</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.relScroll}>
                                        {OWNER_SOURCE_OPTIONS.map(src => (
                                            <TouchableOpacity
                                                key={src}
                                                style={[styles.relChip, linkSource === src && { backgroundColor: '#2563EB', borderColor: '#2563EB' }]}
                                                onPress={() => setLinkSource(src)}
                                            >
                                                <Text style={[styles.relChipText, linkSource === src && { color: '#fff' }]}>{src}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>
                            )}

                            {linkRole === 'Associate' && (
                                <View style={styles.relationshipContainer}>
                                    <Text style={[styles.label, { color: theme.textLight }]}>Relationship</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.relScroll}>
                                        {dynamicRelationships.map(rel => (
                                            <TouchableOpacity
                                                key={rel}
                                                style={[styles.relChip, linkRelationship === rel && { backgroundColor: '#2563EB', borderColor: '#2563EB' }]}
                                                onPress={() => setLinkRelationship(rel)}
                                            >
                                                <Text style={[styles.relChipText, linkRelationship === rel && { color: '#fff' }]}>{rel}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>
                            )}

                            <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: '#2563EB' }]} onPress={handleAddPerson}>
                                <Text style={styles.confirmBtnText}>Confirm & Add</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>

                {/* Current Owners List */}
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Current Owners</Text>
                    {owners.length === 0 ? (
                        <Text style={styles.emptyText}>No owners assigned.</Text>
                    ) : (
                        owners.map((owner, idx) => (
                            <View key={idx} style={[styles.itemCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                <View style={styles.itemInfo}>
                                    <View style={[styles.avatar, { backgroundColor: '#2563EB18' }]}>
                                        <Text style={[styles.avatarText, { color: accentBlue }]}>{(typeof owner === 'object' ? owner.name : 'U').charAt(0)}</Text>
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.itemName, { color: theme.text }]}>{typeof owner === 'object' ? owner.name : 'Unknown'}</Text>
                                        <Text style={[styles.itemMeta, { color: theme.textLight }]}>{typeof owner === 'object' ? (owner.phones?.[0]?.number || owner.mobile || "No Phone") : ""}</Text>
                                    </View>
                                    <TouchableOpacity onPress={() => handleRemove('owner', idx)}>
                                        <Ionicons name="trash-outline" size={20} color="#EF4444" />
                                    </TouchableOpacity>
                                </View>
                            </View>
                        ))
                    )}
                </View>

                {/* Current Associates List */}
                <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Text style={[styles.sectionTitle, { color: theme.text }]}>Associates</Text>
                    {associates.length === 0 ? (
                        <Text style={styles.emptyText}>No associates assigned.</Text>
                    ) : (
                        associates.map((assoc, idx) => {
                            const contactObj = assoc.contact && typeof assoc.contact === 'object' ? assoc.contact : assoc;
                            const displayName = [contactObj?.name, contactObj?.surname].filter(Boolean).join(' ') || assoc.name || 'Unknown';
                            const displayPhone = contactObj?.phones?.[0]?.number || contactObj?.mobile || assoc.phones?.[0]?.number || assoc.mobile || "No Phone";
                            const displayRelation = typeof assoc.relationship === 'object'
                                ? (assoc.relationship?.lookup_value || assoc.relationship?.name || '')
                                : (assoc.relationship || '');
                            return (
                                <View key={idx} style={[styles.itemCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
                                    <View style={styles.itemInfo}>
                                        <View style={[styles.avatar, { backgroundColor: '#F59E0B' + '10' }]}>
                                            <Text style={[styles.avatarText, { color: '#F59E0B' }]}>{displayName.charAt(0) || 'U'}</Text>
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                <Text style={[styles.itemName, { color: theme.text }]}>{displayName}</Text>
                                                {!!displayRelation && (
                                                    <View style={[styles.pill, { backgroundColor: '#F59E0B' + '15' }]}>
                                                        <Text style={[styles.pillText, { color: '#F59E0B' }]}>{displayRelation}</Text>
                                                    </View>
                                                )}
                                            </View>
                                            <Text style={[styles.itemMeta, { color: theme.textLight }]}>{displayPhone}</Text>
                                        </View>
                                        <TouchableOpacity onPress={() => handleRemove('associate', idx)}>
                                            <Ionicons name="trash-outline" size={20} color="#EF4444" />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            );
                        })
                    )}
                </View>
            </ScrollView>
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
    scroll: { padding: 16 },
    section: { padding: 16, borderRadius: 16, borderWidth: 1, marginBottom: 16 },
    sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 14 },
    searchContainer: { position: 'relative' },
    searchInputWrapper: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 48, borderRadius: 12, borderWidth: 1, gap: 10 },
    searchInput: { flex: 1, fontSize: 14, fontWeight: '600' },
    resultsContainer: { position: 'absolute', top: 52, left: 0, right: 0, borderRadius: 12, borderWidth: 1, zIndex: 10, elevation: 5, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10, maxHeight: 250, overflow: 'hidden' },
    resultItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderBottomWidth: 1 },
    resultName: { fontSize: 14, fontWeight: '700' },
    resultPhone: { fontSize: 12, marginTop: 2 },
    selectedCard: { padding: 14, borderRadius: 14, borderWidth: 1 },
    selectedInfo: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
    avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontSize: 16, fontWeight: '800' },
    selectedName: { fontSize: 15, fontWeight: '800' },
    selectedPhone: { fontSize: 12 },
    roleRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
    roleBtn: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center' },
    roleBtnText: { fontSize: 13, fontWeight: '700', color: '#64748B' },
    relationshipContainer: { marginBottom: 14 },
    label: { fontSize: 11, fontWeight: '800', marginBottom: 8, textTransform: 'uppercase' },
    relScroll: { flexDirection: 'row' },
    relChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', marginRight: 8 },
    relChipText: { fontSize: 12, fontWeight: '700', color: '#64748B' },
    confirmBtn: { height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    confirmBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
    itemCard: { padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 10 },
    itemInfo: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    itemName: { fontSize: 14, fontWeight: '800' },
    itemMeta: { fontSize: 11, marginTop: 2 },
    emptyText: { textAlign: 'center', padding: 20, fontSize: 13, opacity: 0.5, fontWeight: '600' },
    pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    pillText: { fontSize: 9, fontWeight: '800' },
});
