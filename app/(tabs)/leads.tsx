import { useEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import {
    View, Text, StyleSheet, FlatList, TouchableOpacity,
    TextInput, RefreshControl, ActivityIndicator, Alert, Linking,
    Modal, Animated, Dimensions, Pressable, ScrollView, Vibration, Platform, SectionList, Switch, StatusBar
} from "react-native";
import { shareContent } from "@/utils/share";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable } from "react-native-gesture-handler";
import { getLeads, leadName, updateLead, deleteLead } from "@/services/leads.service";
import { getMatchingDeals } from "@/services/deals.service";
import { getLeadScores, getStageDensity } from "@/services/stageEngine.service";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useLookup } from "@/context/LookupContext";
import { useUsers } from "@/context/UserContext";
import { useProjects } from "@/context/ProjectContext";
import { useCallTracking } from "@/context/CallTrackingContext";
import { usePaginatedSearch } from "@/hooks/usePaginatedSearch";
import { extractList, extractTotal, safeApiCall } from "@/services/api.helpers";
import api from "@/services/api";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionGridTile, ActionSheetHeader, actionSheetStyles } from "@/components/ActionSheetPrimitives";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const STAGE_CONFIG: Record<string, { color: string; icon: any }> = {
    "Incoming": { color: "#6366f1", icon: "flash" },
    "Prospect": { color: "#8b5cf6", icon: "people" },
    "Opportunity": { color: "#f59e0b", icon: "trending-up" },
    "Negotiation": { color: "#f97316", icon: "chatbubbles" },
    "Closed": { color: "#10b981", icon: "checkmark-done-circle" },
    "default": { color: "#94A3B8", icon: "help-circle" }
};

const DEFAULT_TABS = [
    { id: 'all', label: 'All', icon: 'list' },
    { id: 'incoming', label: 'Incoming', icon: 'star' },
    { id: 'prospect', label: 'Prospect', icon: 'people' },
    { id: 'opportunity', label: 'Opportunity', icon: 'trending-up' },
    { id: 'negotiation', label: 'Negotiation', icon: 'chatbubbles' },
    { id: 'closed', label: 'Closed', icon: 'checkmark-circle' },
];

const TERMINAL_STAGES = ['won', 'lost', 'unqualified', 'dormant', 'stalled', 'closed won', 'closed lost', 'not interested'];

const formatAmount = (amount?: any) => {
    if (amount == null) return "-";
    const val = Number(amount);
    if (isNaN(val)) return String(amount);
    if (val >= 10000000) return `${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `${(val / 100000).toFixed(2)} L`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)} K`;
    return String(val);
};

const formatTimeAgo = (dateString?: string) => {
    if (!dateString) return "-";
    const diff = Date.now() - new Date(dateString).getTime();
    const mins = Math.floor(diff / 60000);
    const hrs = Math.floor(mins / 60);
    const days = Math.floor(hrs / 24);
    if (mins < 60) return `${mins}m ago`;
    if (hrs < 24) return `${hrs}h ago`;
    return `${days}d ago`;
};

function resolveName(field: any, getLookupValue: any, findUser: any) {
    if (!field) return "-";
    if (typeof field === 'string' && /^[a-f0-9]{24}$/i.test(field)) {
        const user = findUser(field);
        if (user) return String(user.fullName || user.name);
        const lVal = getLookupValue("Any", field);
        return lVal && lVal !== field ? String(lVal) : "-";
    }
    if (typeof field === 'object') return String(field.fullName || field.name || field.lookup_value || "-");
    return String(field);
}

const LeadScoreRing = memo(({ score, color, size = 40 }: any) => {
    const { theme } = useTheme();
    const s = Number(score) || 0;
    return (
        <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
            <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: theme.border, position: 'absolute' }} />
            <View style={{ 
                width: size, height: size, borderRadius: size / 2, borderWidth: 3, 
                borderColor: color, 
                borderLeftColor: s > 75 ? color : 'transparent',
                borderBottomColor: s > 50 ? color : 'transparent',
                borderRightColor: s > 25 ? color : 'transparent',
                transform: [{ rotate: '-45deg' }],
                position: 'absolute'
            }} />
            <View style={{ width: size - 8, height: size - 8, borderRadius: (size - 8) / 2, backgroundColor: color + '10', justifyContent: 'center', alignItems: 'center' }}>
                <Text style={{ fontSize: 10, fontWeight: '900', color: theme.text }}>{String(Math.round(s))}</Text>
            </View>
        </View>
    );
});

const AdvancedFilterModal = memo(({ visible, onClose, filters, setFilters, users, projects }: any) => {
    const { theme, isDarkMode } = useTheme();
    const { getLookupsByType } = useLookup();
    const insets = useSafeAreaInsets();
    
    const sources = getLookupsByType("Source");
    const stages = getLookupsByType("Stage");
    const intents = getLookupsByType("Requirement");
    const categories = getLookupsByType("Category");
    const subCategories = getLookupsByType("SubCategory");
    const sizes = getLookupsByType("UnitType");
    const facings = getLookupsByType("Facing");
    const directions = getLookupsByType("Direction");
    const roadWidths = getLookupsByType("RoadWidth");

    const toggleArrayFilter = (key: string, val: string) => {
        const current = filters[key] || [];
        if (current.includes(val)) {
            setFilters({ ...filters, [key]: current.filter((item: string) => item !== val) });
        } else {
            setFilters({ ...filters, [key]: [...current, val] });
        }
    };

    const isSelected = (key: string, val: string) => (filters[key] || []).includes(val);

    const FilterSection = ({ title, children }: any) => (
        <View style={styles.filterSection}>
            <Text style={[styles.filterSectionTitle, { color: theme.textMuted }]}>{title}</Text>
            {children}
        </View>
    );

    const SelectChips = ({ data, filterKey, labelKey = "lookup_value", idKey = "_id" }: any) => (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
            {data.map((item: any) => {
                const id = item[idKey];
                const label = item[labelKey];
                const active = isSelected(filterKey, id);
                return (
                    <TouchableOpacity 
                        key={id} 
                        onPress={() => toggleArrayFilter(filterKey, id)} 
                        style={[styles.filterChip, { borderColor: theme.border }, active && { backgroundColor: theme.primary, borderColor: theme.primary }]}
                    >
                        <Text style={{ color: active ? "#fff" : theme.textSecondary, fontSize: 12, fontWeight: '700' }}>{String(label)}</Text>
                    </TouchableOpacity>
                );
            })}
        </ScrollView>
    );

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: theme.background }}>
                <View style={styles.filterNavyHeader}>
                    <TouchableOpacity onPress={onClose} style={styles.filterCloseBtn}><Ionicons name="close" size={22} color="#FFFFFF" /></TouchableOpacity>
                    <Text style={styles.filterNavyTitle}>ADVANCED FILTERS</Text>
                    <TouchableOpacity onPress={() => { setFilters({}); onClose(); }}><Text style={{ color: '#93C5FD', fontWeight: '700' }}>Reset</Text></TouchableOpacity>
                </View>

                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 100 }}>
                    <FilterSection title="REQUIREMENT INTENT">
                        <View style={{ flexDirection: 'row', gap: 10 }}>
                            {intents.map((it: any) => (
                                <TouchableOpacity 
                                    key={it._id} 
                                    onPress={() => setFilters({ ...filters, requirement: filters.requirement === it._id ? "" : it._id })}
                                    style={[styles.filterChip, { flex: 1, alignItems: 'center', borderColor: theme.border }, filters.requirement === it._id && { backgroundColor: theme.primary, borderColor: theme.primary }]}
                                >
                                    <Text style={{ color: filters.requirement === it._id ? "#fff" : theme.textSecondary, fontWeight: '700' }}>{String(it.lookup_value)}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </FilterSection>

                    <FilterSection title="LEAD STAGE"><SelectChips data={stages} filterKey="stage" /></FilterSection>
                    <FilterSection title="LEAD SOURCE"><SelectChips data={sources} filterKey="source" /></FilterSection>
                    <FilterSection title="OWNER / ASSIGNED TO"><SelectChips data={users} filterKey="userId" labelKey="fullName" /></FilterSection>
                    
                    <FilterSection title="PROPERTY DETAILS">
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Category</Text><SelectChips data={categories} filterKey="category" />
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Sub Category</Text><SelectChips data={subCategories} filterKey="subCategory" />
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Size Type</Text><SelectChips data={sizes} filterKey="size" />
                    </FilterSection>

                    <FilterSection title="BUDGET RANGE (₹)">
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                            <TextInput placeholder="Min Budget" style={[styles.filterInput, { flex: 1, backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]} keyboardType="numeric" value={filters.budgetMin} onChangeText={(t) => setFilters({ ...filters, budgetMin: t })} placeholderTextColor={theme.textMuted} />
                            <TextInput placeholder="Max Budget" style={[styles.filterInput, { flex: 1, backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]} keyboardType="numeric" value={filters.budgetMax} onChangeText={(t) => setFilters({ ...filters, budgetMax: t })} placeholderTextColor={theme.textMuted} />
                        </View>
                    </FilterSection>

                    <FilterSection title="LOCATION & PROJECT">
                        <TextInput placeholder="Search Area..." style={[styles.filterInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border, marginBottom: 10 }]} value={filters.location} onChangeText={(t) => setFilters({ ...filters, location: t })} placeholderTextColor={theme.textMuted} />
                        <View style={{ height: 120, borderWidth: 1, borderColor: theme.border, borderRadius: 12, overflow: 'hidden' }}>
                            <ScrollView nestedScrollEnabled>
                                {projects.map((p: any) => (
                                    <TouchableOpacity key={p._id} onPress={() => setFilters({ ...filters, project: filters.project === p._id ? "" : p._id })} style={{ padding: 12, borderBottomWidth: 1, borderColor: theme.border, backgroundColor: filters.project === p._id ? theme.primary + '10' : 'transparent' }}>
                                        <Text style={{ color: filters.project === p._id ? theme.primary : theme.text, fontSize: 13, fontWeight: filters.project === p._id ? '700' : '400' }}>{p.name}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    </FilterSection>

                    <FilterSection title="ORIENTATION">
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Facing</Text><SelectChips data={facings} filterKey="facing" />
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Direction</Text><SelectChips data={directions} filterKey="direction" />
                        <Text style={[styles.fieldLabel, { color: theme.textSecondary, marginTop: 10, marginBottom: 5 }]}>Road Width</Text><SelectChips data={roadWidths} filterKey="roadWidth" />
                    </FilterSection>
                </ScrollView>

                <View style={[styles.filterFooter, { paddingBottom: Math.max(insets.bottom, 20), borderTopWidth: 1, borderColor: theme.border, backgroundColor: theme.card }]}>
                    <TouchableOpacity style={[styles.applyBtn, { backgroundColor: isDarkMode ? '#2563EB' : '#0B1E3D', width: '100%' }]} onPress={onClose}>
                        <Text style={styles.applyBtnText}>Apply Filters</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
});

const ActionSheet = memo(({ visible, onClose, lead, onUpdate, users, onMatch }: any) => {
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const { getLookupsByType } = useLookup();
    const [activeSection, setActiveSection] = useState<string | null>(null);
    const [newTag, setNewTag] = useState("");
    const [updating, setUpdating] = useState(false);

    const sequences = getLookupsByType("MarketingSequence");

    if (!lead || !visible) return null;

    const handleAction = async (updateData: any) => {
        setUpdating(true);
        const payload = { ...updateData };
        if (updateData.assignedTo) {
            payload.assignment = {
                assignedTo: updateData.assignedTo,
                visibleTo: lead.assignment?.visibleTo || "Everyone",
                team: lead.assignment?.team || []
            };
            payload.owner = updateData.assignedTo;
            delete payload.assignedTo;
        }

        const res = await safeApiCall(() => updateLead(lead._id, payload));
        setUpdating(false);
        if (!res.error) {
            Vibration.vibrate(20);
            onUpdate();
            onClose();
        } else {
            Alert.alert("Error", "Failed to update lead: " + (res.error || "Unknown error"));
        }
    };

    const handleAddTag = async () => {
        if (!newTag.trim()) return;
        const currentTags = lead.tags || [];
        if (currentTags.includes(newTag.trim())) return;
        handleAction({ tags: [...currentTags, newTag.trim()] });
    };

    const leadScoreVal = lead.leadScore || lead.intent_index || lead.intentIndex || 50;
    const leadAccent = leadScoreVal >= 81 ? "#8B5CF6" : leadScoreVal >= 61 ? "#EF4444" : leadScoreVal >= 31 ? "#F59E0B" : "#2563EB";
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    return (
        <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
            <Pressable style={actionSheetStyles.modalOverlay} onPress={onClose}>
                <View
                    style={[
                        actionSheetStyles.sheetContainer,
                        {
                            backgroundColor: isDark ? (theme.card || '#181818') : '#FFFFFF',
                            borderColor: theme.border,
                            borderTopWidth: isDark ? 1 : 0,
                        },
                    ]}
                >
                    <ActionSheetHeader
                        title={String(leadName(lead))}
                        subtitle={lead.mobile || "Lead Quick Actions"}
                        accentColor={leadAccent}
                        icon="person"
                        onClose={onClose}
                        accessibilityLabel="Close lead actions"
                    />
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={actionSheetStyles.sheetBody}>
                        <View style={actionSheetStyles.actionGrid}>
                            <ActionGridTile
                                icon="create"
                                label="Edit"
                                color="#2563EB"
                                onPress={() => { router.push(`/add-lead?id=${lead._id}`); onClose(); }}
                            />
                            <ActionGridTile
                                icon="git-compare"
                                label="Match"
                                color="#DB2777"
                                onPress={() => {
                                    if (onMatch) {
                                        onMatch(lead);
                                    } else {
                                        router.push(`/match-lead?id=${lead._id}`);
                                    }
                                    onClose();
                                }}
                            />
                            <ActionGridTile
                                icon="person-add"
                                label="Assign"
                                color="#7C3AED"
                                active={activeSection === 'assign'}
                                onPress={() => setActiveSection(activeSection === 'assign' ? null : 'assign')}
                            />
                            <ActionGridTile
                                icon="pricetags"
                                label="Tag"
                                color="#4F46E5"
                                active={activeSection === 'tag'}
                                onPress={() => setActiveSection(activeSection === 'tag' ? null : 'tag')}
                            />
                            <ActionGridTile
                                icon="calendar"
                                label="Activity"
                                color="#10B981"
                                onPress={() => { router.push(`/add-activity?id=${lead._id}&type=Lead`); onClose(); }}
                            />
                            <ActionGridTile
                                icon="checkmark-done-circle"
                                label="Outcome"
                                color="#F97316"
                                onPress={() => { router.push(`/outcome?id=new&entityId=${lead._id}&entityType=Lead&entityName=${encodeURIComponent(leadName(lead))}&mobile=${lead.mobile}`); onClose(); }}
                            />
                            <ActionGridTile
                                icon="share-social-outline"
                                label="Share"
                                color="#0EA5E9"
                                onPress={() => {
                                    const phone = lead.mobile;
                                    const name = leadName(lead);
                                    const text = `Lead Details:\nName: ${name}\nPhone: ${phone}\nRequirement: ${lead.requirement?.lookup_value || lead.requirement || 'N/A'}`;
                                    shareContent({ title: "Lead Details", message: text });
                                }}
                            />
                            <ActionGridTile
                                icon="document-attach-outline"
                                label="Docs"
                                color="#0EA5E9"
                                onPress={() => {
                                    if (lead._id) {
                                        onClose();
                                        router.push({ pathname: "/documents", params: { id: lead._id, type: "Lead" } });
                                    }
                                }}
                            />
                            <ActionGridTile
                                icon="list"
                                label="Sequence"
                                color="#8B5CF6"
                                active={activeSection === 'sequence'}
                                onPress={() => setActiveSection(activeSection === 'sequence' ? null : 'sequence')}
                            />
                            <ActionGridTile
                                icon="trash"
                                label="Delete"
                                color="#EF4444"
                                onPress={() => {
                                    Alert.alert("Delete Lead", "Are you sure you want to permanently remove this lead?", [
                                        { text: "Cancel", style: "cancel" },
                                        {
                                            text: "Delete",
                                            style: "destructive",
                                            onPress: async () => {
                                                if (!lead?._id) return Alert.alert("Error", "Lead ID missing");
                                                try {
                                                    console.log("[LeadsList] Attempting to delete lead:", lead._id);
                                                    await deleteLead(lead._id);
                                                    Vibration.vibrate(50);
                                                    Alert.alert("Success", "Lead removed successfully.");
                                                    onUpdate();
                                                    onClose();
                                                } catch (err: any) {
                                                    console.error("Delete Lead Error:", err);
                                                    const errorMsg = err.response?.data?.message || err.message || "Unknown error occurred";
                                                    Alert.alert("Failed to Delete", errorMsg);
                                                }
                                            }
                                        }
                                    ]);
                                }}
                            />
                        </View>

                        {activeSection === 'assign' && (
                            <View style={[styles.subSection, { backgroundColor: isDarkMode ? 'rgba(124, 58, 237, 0.05)' : '#F5F3FF' }]}>
                                <Text style={[styles.sectionTitle, { color: '#7C3AED' }]}>Assign to Team Member</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 10 }}>
                                    {users.map((u: any) => (
                                        <TouchableOpacity 
                                            key={u._id} 
                                            style={[styles.userChip, { borderColor: lead.owner === u._id || lead.assignment?.assignedTo === u._id ? '#7C3AED' : theme.border }]} 
                                            onPress={() => handleAction({ assignedTo: u._id, owner: u._id })}
                                        >
                                            <View style={[styles.userAvatar, { backgroundColor: theme.primary + '15' }]}><Text style={{ color: theme.primary, fontWeight: 'bold' }}>{String((u.fullName || u.name || "?")[0])}</Text></View>
                                            <Text style={[styles.userChipText, { color: theme.textSecondary }]}>{String(u.fullName || u.name)}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            </View>
                        )}

                        {activeSection === 'tag' && (
                            <View style={[styles.subSection, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.03)' : '#F8FAFC' }]}>
                                <Text style={[styles.sectionTitle, { color: theme.text }]}>Manage Tags</Text>
                                <View style={styles.tagInputRow}>
                                    <TextInput style={[styles.tagInput, { backgroundColor: theme.card, color: theme.text, borderColor: theme.border }]} placeholder="New tag..." placeholderTextColor={theme.textMuted} value={newTag} onChangeText={setNewTag} />
                                    <TouchableOpacity style={[styles.addTagBtn, { backgroundColor: theme.primary }]} onPress={handleAddTag} disabled={updating}>
                                        {updating ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="add" size={24} color="#fff" />}
                                    </TouchableOpacity>
                                </View>
                                <View style={styles.tagList}>
                                    {(lead.tags || []).map((t: string, i: number) => (
                                        <View key={i} style={[styles.tagBadge, { backgroundColor: theme.primary + '10' }]}>
                                            <Text style={[styles.tagText, { color: theme.primary }]}>{String(t)}</Text>
                                            <TouchableOpacity onPress={() => handleAction({ tags: (lead.tags || []).filter((tag: string) => tag !== t) })}><Ionicons name="close-circle" size={14} color={theme.primary} /></TouchableOpacity>
                                        </View>
                                    ))}
                                </View>
                            </View>
                        )}

                        {activeSection === 'sequence' && (
                            <View style={[styles.subSection, { backgroundColor: isDarkMode ? 'rgba(139,92,246,0.05)' : '#F5F3FF' }]}>
                                <Text style={[styles.sectionTitle, { color: '#7C3AED' }]}>Enroll in Marketing Sequence</Text>
                                <View style={{ gap: 8 }}>
                                    {sequences.map((s: any) => {
                                        const isCurrent = lead.sequence === s._id || lead.sequence?._id === s._id;
                                        return (
                                            <TouchableOpacity 
                                                key={s._id} 
                                                style={[styles.dropdownItem, { backgroundColor: theme.card, borderColor: isCurrent ? '#7C3AED' : theme.border, borderWidth: 1 }]} 
                                                onPress={() => handleAction({ sequence: s._id })}
                                            >
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: isCurrent ? '#7C3AED' : theme.text }}>{String(s.lookup_value)}</Text>
                                                {isCurrent && <Ionicons name="checkmark-circle" size={20} color="#7C3AED" />}
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>
                        )}
                        <View style={{ height: 40 }} />
                    </ScrollView>
                </View>
            </Pressable>
        </Modal>
    );
});

const LeadCard = memo(({ lead, index, onPress, onMore, liveScore, onAction, onSwipeWillOpen }: any) => {
    const swipeableRef = useRef<any>(null);
    const { theme, isDarkMode } = useTheme();
    const { getLookupValue } = useLookup();
    const { findUser } = useUsers();

    const name = String(leadName(lead) || "Unnamed");
    const scoreVal = lead.leadScore || lead.intent_index || lead.intentIndex || 50;
    const scoreColor = scoreVal >= 81 ? "#8B5CF6" : scoreVal >= 61 ? "#EF4444" : scoreVal >= 31 ? "#F59E0B" : "#64748B";

    const stageLabel = String(getLookupValue("Stage", lead.stage) || "Incoming");
    const stageCfg = STAGE_CONFIG[stageLabel] || STAGE_CONFIG.default;

    const selectLocation = getLookupValue("Location", lead.location);
    const searchLocation = lead.locArea || lead.searchLocation || "";
    const cityVal = getLookupValue("City", lead.locCity);
    
    const projects = Array.isArray(lead.projectName) && lead.projectName.length > 0 
        ? lead.projectName.map((p: any) => typeof p === 'object' ? (p.name || p.lookup_value || "—") : p).filter(Boolean).join(", ") 
        : (typeof lead.project === 'object' ? lead.project?.name : getLookupValue("Project", lead.project));

    let primaryLocation = "";
    if (projects && projects !== "-" && projects !== "—") {
        primaryLocation = projects;
    } else if (selectLocation && selectLocation !== "-" && selectLocation !== "—") {
        primaryLocation = selectLocation;
    } else if (searchLocation && searchLocation !== "-" && searchLocation !== "—") {
        primaryLocation = searchLocation;
    }

    let combinedLocation = primaryLocation;
    if (cityVal && cityVal !== "-" && cityVal !== "—") {
        if (combinedLocation && !combinedLocation.toLowerCase().includes(cityVal.toLowerCase())) {
            combinedLocation = `${combinedLocation}, ${cityVal}`;
        } else if (!combinedLocation) {
            combinedLocation = cityVal;
        }
    }
    
    if (!combinedLocation) combinedLocation = "Location Unspecified";

    const budgetText = lead.budgetMax ? `₹${formatAmount(lead.budgetMax)}` : (lead.budgetMin ? `₹${formatAmount(lead.budgetMin)}` : (lead.budget?.lookup_value || getLookupValue("Budget", lead.budget) || null));
    
    const resolveLookupArr = (type: string, val: any) => {
        if (!val) return "";
        if (Array.isArray(val)) return val.map(v => typeof v === 'object' ? (v.lookup_value || v.name) : getLookupValue(type, v)).filter(Boolean).join(", ");
        if (typeof val === 'object') return String(val.lookup_value || val.name || "");
        return String(getLookupValue(type, val) || "");
    };

    const reqRaw = resolveLookupArr("Requirement", lead.requirement);
    const requirementText = reqRaw && reqRaw !== "-" && reqRaw !== "—" ? reqRaw : "";
    
    const subCategoryText = resolveLookupArr("SubCategory", lead.subType);
    let sizeRaw = resolveLookupArr("PropertyType", lead.sizeType);
    if (!sizeRaw || sizeRaw === "-" || sizeRaw === "—") {
        sizeRaw = resolveLookupArr("Size", lead.sizeType) || lead.sizeType;
    }
    const sizeText = sizeRaw && sizeRaw !== "-" && sizeRaw !== "—" ? sizeRaw : "";

    const configText = [subCategoryText, sizeText].filter(v => v && v !== "" && v !== "-" && v !== "—").join(" • ");

    const renderRightActions = () => (
        <View style={styles.swipeActions}>
            <TouchableOpacity 
                activeOpacity={0.6}
                style={[styles.swipeBtn, { backgroundColor: theme.primary }]} 
                onPress={() => { swipeableRef.current?.close(); onAction('Call'); }}
            >
                <View style={{ alignItems: 'center' }}>
                    <Ionicons name="call" size={20} color="#fff" />
                    <Text style={styles.swipeLabel}>Call</Text>
                </View>
            </TouchableOpacity>
            <TouchableOpacity 
                activeOpacity={0.6}
                style={[styles.swipeBtn, { backgroundColor: '#25D366' }]} 
                onPress={() => { swipeableRef.current?.close(); onAction('WhatsApp'); }}
            >
                <View style={{ alignItems: 'center' }}>
                    <Ionicons name="logo-whatsapp" size={20} color="#fff" />
                    <Text style={styles.swipeLabel}>Chat</Text>
                </View>
            </TouchableOpacity>
        </View>
    );

    const renderLeftActions = () => (
        <View style={styles.swipeActions}>
            <TouchableOpacity 
                activeOpacity={0.6}
                style={[styles.swipeBtn, { backgroundColor: '#3B82F6' }]} 
                onPress={() => { swipeableRef.current?.close(); onAction('SMS'); }}
            >
                <View style={{ alignItems: 'center' }}>
                    <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
                    <Text style={styles.swipeLabel}>SMS</Text>
                </View>
            </TouchableOpacity>
            <TouchableOpacity 
                activeOpacity={0.6}
                style={[styles.swipeBtn, { backgroundColor: '#F59E0B' }]} 
                onPress={() => { swipeableRef.current?.close(); onAction('Email'); }}
            >
                <View style={{ alignItems: 'center' }}>
                    <Ionicons name="mail" size={20} color="#fff" />
                    <Text style={styles.swipeLabel}>Email</Text>
                </View>
            </TouchableOpacity>
        </View>
    );

    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';

    return (
        <Swipeable
            ref={swipeableRef}
            friction={2}
            rightThreshold={40}
            leftThreshold={40}
            renderRightActions={renderRightActions}
            renderLeftActions={renderLeftActions}
            onSwipeableWillOpen={() => onSwipeWillOpen(swipeableRef.current)}
        >
            <Pressable
                onPress={onPress}
                unstable_pressDelay={50}
                style={({ pressed }) => [{ opacity: pressed ? 0.75 : 1 }]}
            >
                <View
                    style={[
                        styles.card,
                        {
                            backgroundColor: isDark ? theme.card : '#FFFFFF',
                            borderColor: isDark ? ((theme as any).borderStrong || theme.border) : theme.border,
                        },
                    ]}
                >
                    <View style={styles.cardInner}>
                        <View style={styles.leftScoreCol}>
                            <LeadScoreRing score={scoreVal} color={scoreColor} size={40} />
                            <View style={[styles.ownerBadge, { backgroundColor: stageCfg.color + '16' }]}>
                                <Text style={[styles.ownerText, { color: stageCfg.color, fontSize: 8.5, fontWeight: '800' }]} numberOfLines={1}>
                                    {stageLabel.toUpperCase()}
                                </Text>
                            </View>
                        </View>

                        <View style={styles.cardContent}>
                            <View style={styles.cardHeader}>
                                <Text style={[styles.cardName, { color: theme.text }]} numberOfLines={1}>{name}</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    {Boolean(lead.source) && (
                                        <View style={[styles.sourceBadge, { backgroundColor: isDark ? 'rgba(96, 165, 250, 0.16)' : '#EFF6FF' }]}>
                                            <Text style={[styles.sourceText, { color: isDark ? '#93C5FD' : '#2563EB' }]}>
                                                {String(getLookupValue("Source", lead.source)).toUpperCase()}
                                            </Text>
                                        </View>
                                    )}
                                    <TouchableOpacity
                                        onPress={(e) => {
                                            e?.stopPropagation?.();
                                            onMore();
                                        }}
                                        style={styles.moreBtn}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Actions for ${name}`}
                                    >
                                        <Ionicons name="ellipsis-vertical" size={18} color={theme.textMuted} />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            <View style={styles.metaRow}>
                                <Ionicons name="call-outline" size={12.5} color="#22C55E" />
                                <Text style={{ fontSize: 12.5, color: theme.textSecondary, fontWeight: '600', marginLeft: 5 }}>{String(lead.mobile || "No Phone")}</Text>
                                {Boolean(budgetText && budgetText !== "-" && budgetText !== "—") && (
                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <Text style={{ color: theme.textMuted, marginHorizontal: 6 }}>•</Text>
                                        <Ionicons name="pricetag-outline" size={12} color="#10B981" />
                                        <Text style={{ fontSize: 12, color: '#10B981', fontWeight: '800', marginLeft: 4 }}>{budgetText}</Text>
                                    </View>
                                )}
                            </View>

                            {Boolean(requirementText || configText) && (
                                <View style={styles.requirementRow}>
                                    {Boolean(requirementText) && (
                                        <View style={[styles.sizeBadge, { backgroundColor: isDark ? stageCfg.color + '26' : stageCfg.color + '16', borderColor: stageCfg.color + '35', borderWidth: 1 }]}>
                                            <Text style={[styles.sizeText, { color: stageCfg.color }]}>{requirementText}</Text>
                                        </View>
                                    )}
                                    {Boolean(configText) && (
                                        <Text style={{ fontSize: 11.5, color: theme.textSecondary, fontWeight: '600', marginLeft: requirementText ? 8 : 0, flex: 1 }} numberOfLines={1}>
                                            {configText}
                                        </Text>
                                    )}
                                </View>
                            )}
                        </View>
                    </View>

                    <View
                        style={[
                            styles.footerRow,
                            {
                                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                                borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                            },
                        ]}
                    >
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 8 }}>
                            <Ionicons name="location-outline" size={12} color="#EF4444" />
                            <Text style={{ fontSize: 11.5, color: theme.textSecondary, fontWeight: '700', marginLeft: 4, flex: 1 }} numberOfLines={1}>{combinedLocation}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <Text style={[styles.ownerText, { color: isDark ? '#60A5FA' : '#2563EB', fontWeight: '700', marginRight: 6 }]}>{resolveName(lead.owner, getLookupValue, findUser)}</Text>
                            <Text style={[styles.timeText, { color: theme.textMuted }]}>{formatTimeAgo(lead.createdAt)}</Text>
                        </View>
                    </View>
                </View>
            </Pressable>
        </Swipeable>
    );
});

export default function LeadsScreen() {
    const router = useRouter();
    const { theme, isDarkMode } = useTheme();
    const isDark = Boolean(isDarkMode) || theme.background === '#121212' || theme.background === '#0F172A';
    const { isAuthenticated } = useAuth();
    const insets = useSafeAreaInsets();
    const { getLookupValue, getLookupsByType } = useLookup();
    const { findUser, users } = useUsers();
    const { projects } = useProjects();
    const { trackCall } = useCallTracking();

    const dynamicTabs = useMemo(() => {
        const statuses = getLookupsByType('Lead Status');
        if (!statuses || statuses.length === 0) return DEFAULT_TABS;
        
        const activeTabs = [{ id: 'all', label: 'All' }];
        statuses.forEach(l => {
            activeTabs.push({ id: l._id, label: l.lookup_value });
        });

        return activeTabs;
    }, [getLookupsByType]);

    const terminalIds = useMemo(() => {
        const statuses = getLookupsByType('Lead Status');
        return statuses
            .filter(l => TERMINAL_STAGES.includes(l.lookup_value.toLowerCase()))
            .map(l => l._id);
    }, [getLookupsByType]);

    const [closedSheetVisible, setClosedSheetVisible] = useState(false);
    const [terminalOptions, setTerminalOptions] = useState<any[]>([]);

    const [activeTab, setActiveTab] = useState("all");
    const [stats, setStats] = useState<any>({ total: 0, hot: 0, today: 0, fresh: 0, pipeline: {} });
    const [stageDensity, setStageDensity] = useState<{ totalLeads: number; density: { stage: string; count: number }[] }>({ totalLeads: 0, density: [] });
    const [selectedLead, setSelectedLead] = useState<any | null>(null);
    const [sheetVisible, setSheetVisible] = useState(false);
    const [filterVisible, setFilterVisible] = useState(false);
    const [sortVisible, setSortVisible] = useState(false);
    const [sortConfig, setSortConfig] = useState({ label: 'Newest First', by: 'createdAt', order: -1 });
    const [advFilters, setAdvFilters] = useState<any>({});
    const [liveScores, setLiveScores] = useState<any>({});

    const {
        items: leads,
        search,
        setSearch,
        setFilters: setHookFilters,
        loading,
        searching,
        refreshing,
        loadingMore,
        hasMore,
        loadMore,
        refresh: onRefresh,
        reload: reloadLeads,
    } = usePaginatedSearch<any, { activeTab: string; sortBy: string; sortOrder: number; advFilters: any }>({
        initialFilters: { activeTab: "all", sortBy: "createdAt", sortOrder: -1, advFilters: {} },
        limit: 20,
        debounceMs: 350,
        fetcher: async (params, opts) => {
            const [res, densityRes] = await Promise.all([
                getLeads(params, opts),
                params.page === "1" && typeof getStageDensity === "function"
                    ? getStageDensity("lead").catch(() => null)
                    : Promise.resolve(null),
            ]);
            if (densityRes?.success && Array.isArray(densityRes?.density)) {
                setStageDensity({
                    totalLeads: Number(densityRes.totalLeads || 0),
                    density: densityRes.density,
                });
            }
            return res;
        },
        buildParams: ({ search: q, filters: f, page: pg, limit: lim }) => {
            const params: any = {
                view: 'compact',
                page: String(pg),
                limit: String(lim),
                sortBy: f.sortBy,
                sortOrder: String(f.sortOrder),
                ...(f.advFilters || {}),
            };
            if (q) params.search = q;

            if (f.activeTab !== "all") {
                if (/^[0-9a-fA-F]{24}$/.test(f.activeTab)) {
                    params.stage = f.activeTab;
                } else {
                    params.status = f.activeTab;
                }
            } else if (f.advFilters?.status) {
                params.status = f.advFilters.status;
            }

            if (f.advFilters?.stage) params.stage = f.advFilters.stage;
            if (f.advFilters?.category) { params.propertyType = f.advFilters.category; delete params.category; }
            if (f.advFilters?.subCategory) { params.subType = f.advFilters.subCategory; delete params.subCategory; }
            if (f.advFilters?.size) { params.unitType = f.advFilters.size; delete params.size; }
            return params;
        },
        onResponse: (res, meta) => {
            if (meta.page === 1 && res?.stats) {
                setStats(res.stats);
            }
        },
        onError: (err) => {
            console.warn("FetchLeads Error:", err?.message || err);
        },
    });

    const didMountFiltersRef = useRef(false);
    useEffect(() => {
        if (!didMountFiltersRef.current) {
            didMountFiltersRef.current = true;
            return;
        }
        setHookFilters({
            activeTab,
            sortBy: sortConfig.by,
            sortOrder: sortConfig.order,
            advFilters,
        });
    }, [activeTab, sortConfig, advFilters, setHookFilters]);

    const activeRowRef = useRef<any>(null);

    const onSwipeableWillOpen = useCallback((rowRef: any) => {
        if (activeRowRef.current && activeRowRef.current !== rowRef) {
            activeRowRef.current.close();
        }
        activeRowRef.current = rowRef;
    }, []);

    const [contactPickerVisible, setContactPickerVisible] = useState(false);
    const [availableContacts, setAvailableContacts] = useState<any[]>([]);
    const [pendingAction, setPendingAction] = useState<{ type: string, lead: any } | null>(null);

    // Match Centre States
    const [matchesVisible, setMatchesVisible] = useState(false);
    const [matchingDeals, setMatchingDeals] = useState<any[]>([]);
    const [fetchingMatches, setFetchingMatches] = useState(false);
    const [matchesForLead, setMatchesForLead] = useState<any>(null);
    
    // Share Deal State
    const [selectedMatchDeals, setSelectedMatchDeals] = useState<string[]>([]);
    const [shareModalVisible, setShareModalVisible] = useState(false);
    const [dealsToShare, setDealsToShare] = useState<string[]>([]);
    const [shareToggles, setShareToggles] = useState({ whatsapp: true, email: true, sms: false });
    const [isSharing, setIsSharing] = useState(false);
    
    const handleShareDeal = async () => {
        if (!dealsToShare.length || !selectedLead) return;
        setIsSharing(true);
        
        try {
            // 1. Native WhatsApp Fallback
            if (shareToggles.whatsapp) {
                const selectedDealsData = matchingDeals.filter(d => 
                    dealsToShare.includes(d._id || d.id || (typeof d.inventoryId === 'object' ? d.inventoryId._id : null))
                );
                
                let message = `Hi ${selectedLead.firstName || selectedLead.name?.split(' ')[0] || 'there'},\n\nHere are some property matches for your requirement:\n\n`;
                
                selectedDealsData.forEach((deal, i) => {
                    const inv = typeof deal.inventoryId === 'object' ? deal.inventoryId : null;
                    const project = deal.projectName || inv?.projectName || deal.project?.name || "";
                    const unit = deal.unitNo || deal.unitNumber || inv?.unitNo || inv?.unitNumber || deal.dealId || "Property";
                    const priceRaw = deal.price || deal.quotePrice || inv?.price || inv?.quotePrice;
                    const pStr = priceRaw ? (Number(priceRaw) >= 10000000 ? `₹${(Number(priceRaw)/10000000).toFixed(2)}Cr` : `₹${(Number(priceRaw)/100000).toFixed(2)}L`) : '';
                    
                    message += `*${i+1}. ${unit} ${project ? 'in ' + project : ''}*\n`;
                    if (pStr) message += `💰 Price: ${pStr}\n`;
                    message += `\n`;
                });
                
                message += `Let me know if you'd like more details or a site visit!\n\nRegards,\nBharat Properties`;
                
                const phone = selectedLead.mobile || selectedLead.phone || selectedLead.phones?.[0]?.number || selectedLead.phones?.[0] || "";
                if (phone) {
                    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
                    const url = `whatsapp://send?phone=91${cleanPhone}&text=${encodeURIComponent(message)}`;
                    Linking.openURL(url).catch(() => Alert.alert("Notice", "WhatsApp is not installed on your device."));
                } else {
                    Alert.alert("Notice", "Lead does not have a valid mobile number for WhatsApp.");
                }
            }
            
            // 2. Dispatch Email/SMS via backend
            if (shareToggles.email || shareToggles.sms) {
                const apiToggles = { ...shareToggles, whatsapp: false }; // Bypass backend WA
                const { data } = await api.post('/marketing/send-manual', {
                    leadId: selectedLead._id,
                    dealIds: dealsToShare,
                    toggles: apiToggles
                });
                
                if (!data.success) {
                    Alert.alert("Error", data.error || "Failed to dispatch email/sms.");
                }
            }
            
            Alert.alert("Success", "Deals processed successfully.");
            setShareModalVisible(false);
            setSelectedMatchDeals([]);
            
        } catch (err: any) {
            Alert.alert("Error", err.response?.data?.error || err.message || "Something went wrong.");
        } finally {
            setIsSharing(false);
        }
    };

    const handleRunMatch = async (leadToMatch: any) => {
        setMatchesForLead(leadToMatch);
        setMatchesVisible(true);
        setFetchingMatches(true);
        setMatchingDeals([]);

        const res = await safeApiCall(() => getMatchingDeals(leadToMatch._id));
        if (!res.error && res.data) {
            const data = (res.data as any).data || (res.data as any).matchingDeals || (Array.isArray(res.data) ? res.data : []);
            setMatchingDeals(data);
        } else {
            Alert.alert("Match Failed", "Could not fetch matching properties.");
        }
        setFetchingMatches(false);
    };

    const getContactsForLead = (lead: any) => {
        if (!lead) return [];
        const contacts: any[] = [];
        const name = leadName(lead) || "Lead";

        if (lead.mobile) contacts.push({ name, phone: lead.mobile, type: 'Primary', email: lead.email });
        if (lead.mobile2) contacts.push({ name, phone: lead.mobile2, type: 'Secondary', email: lead.email2 });
        if (lead.phone) contacts.push({ name, phone: lead.phone, type: 'Work', email: lead.email });
        
        // Add unique emails if not already linked to a phone
        if (lead.email && !contacts.some(c => c.email === lead.email)) {
            contacts.push({ name, email: lead.email, type: 'Primary' });
        }
        if (lead.email2 && !contacts.some(c => c.email === lead.email2)) {
            contacts.push({ name, email: lead.email2, type: 'Secondary' });
        }

        return contacts;
    };

    const handleCommunicationAction = (lead: any, actionType: string) => {
        const contacts = getContactsForLead(lead);
        if (contacts.length === 0) {
            Alert.alert("No Contact", "No phone number or email available for this lead.");
            return;
        }

        if (contacts.length === 1) {
            executeAction(contacts[0], actionType, lead);
        } else {
            setAvailableContacts(contacts);
            setPendingAction({ type: actionType, lead });
            setContactPickerVisible(true);
        }
    };

    const executeAction = (contact: any, actionType: string, lead: any) => {
        const phone = contact.phone;
        const email = contact.email;
        const name = contact.name || leadName(lead);

        switch (actionType) {
            case 'Call':
                if (phone) trackCall(phone, lead._id, "Lead", name);
                break;
            case 'WhatsApp':
                if (phone) {
                    const cleanPhone = phone.replace(/\D/g, '');
                    const url = `whatsapp://send?phone=91${cleanPhone}`;
                    Linking.openURL(url).catch(() => Linking.openURL(`https://wa.me/91${cleanPhone}`));
                }
                break;
            case 'SMS':
                if (phone) Linking.openURL(`sms:${phone}`);
                break;
            case 'Email':
                if (email) Linking.openURL(`mailto:${email}`);
                break;
        }
    };

    const reloadLeadsRef = useRef(reloadLeads);
    reloadLeadsRef.current = reloadLeads;

    // Global Sync Listener
    useEffect(() => {
        const { DeviceEventEmitter } = require('react-native');
        const { SyncEvents } = require("@/utils/sync-events");
        
        const handleSync = (detail: any) => {
            console.log("[LeadsList] Sync event received, refreshing list:", detail);
            reloadLeadsRef.current(1);
        };

        const subs = [
            DeviceEventEmitter.addListener(SyncEvents.LEAD_UPDATED, handleSync),
            DeviceEventEmitter.addListener(SyncEvents.ACTIVITY_COMPLETED, handleSync)
        ];

        return () => {
            subs.forEach(s => s.remove());
        };
    }, []);

    const getStageIcon = (label: string) => {
        const l = label.toLowerCase();
        if (l.includes('incoming')) return 'mail-unread';
        if (l.includes('prospect')) return 'search';
        if (l.includes('opportunity')) return 'bulb';
        if (l.includes('negotiation')) return 'handshake';
        if (l.includes('all')) return 'apps';
        return 'archive';
    };

    const activeFilterCount = Object.keys(advFilters).filter((k) =>
        Array.isArray(advFilters[k]) ? advFilters[k].length > 0 : Boolean(advFilters[k])
    ).length;

    const getLiveStageMetrics = useCallback((label: string) => {
        const lower = String(label || "").trim().toLowerCase();
        const densityList = stageDensity?.density || [];
        const pipeline = stats?.pipeline || {};
        const totalRecords = stageDensity?.totalLeads || stats?.total || 0;

        const sumDensity = (names: string[]) => {
            if (!densityList.length) return null;
            const targets = new Set(names.map((n) => n.toLowerCase()));
            let sum = 0;
            let matched = false;
            densityList.forEach((d: any) => {
                if (targets.has(String(d?.stage || "").trim().toLowerCase())) {
                    sum += Number(d?.count || 0);
                    matched = true;
                }
            });
            return matched ? sum : null;
        };

        let count = 0;
        if (lower === "all") {
            count = totalRecords;
        } else if (lower.includes("incoming") || lower === "new" || lower === "open") {
            const dCount = sumDensity(["Incoming", "New", "Open"]);
            count = dCount !== null ? dCount : Number(pipeline.incoming || 0);
        } else if (lower.includes("prospect")) {
            const dCount = sumDensity(["Prospect"]);
            count = dCount !== null ? dCount : Number(pipeline.prospect || 0);
        } else if (lower.includes("opportunity")) {
            const dCount = sumDensity(["Opportunity"]);
            count = dCount !== null ? dCount : Number(pipeline.opportunity || 0);
        } else if (lower.includes("negotiation")) {
            const dCount = sumDensity(["Negotiation"]);
            count = dCount !== null ? dCount : Number(pipeline.negotiation || 0);
        } else if (lower.includes("won")) {
            const dCount = sumDensity(["Closed Won", "Closed (Won)", "Won"]);
            count = dCount !== null ? dCount : Number(pipeline.won || 0);
        } else if (lower.includes("lost")) {
            const dCount = sumDensity(["Closed Lost", "Closed (Lost)", "Lost"]);
            count = dCount !== null ? dCount : Number(pipeline.lost || 0);
        } else if (lower.includes("unqualified") || lower.includes("cancelled")) {
            const dCount = sumDensity(["Unqualified", "Cancelled"]);
            count = dCount !== null ? dCount : 0;
        } else if (lower.includes("closed")) {
            const dCount = sumDensity(["Closed Won", "Closed (Won)", "Won", "Closed", "Unqualified", "Cancelled", "Closed Lost", "Closed (Lost)", "Lost"]);
            count = dCount !== null ? dCount : Number(pipeline.won || 0) + Number(pipeline.lost || 0);
        } else {
            const exact = sumDensity([label]);
            count = exact !== null ? exact : 0;
        }

        const denom = totalRecords > 0 ? totalRecords : 0;
        const pct = denom > 0 ? Math.round((count / denom) * 100) : 0;
        return { count, pct };
    }, [stageDensity, stats]);

    const renderTabs = () => (
        <View style={styles.heroStageBox}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.heroStageScroll}
            >
                {dynamicTabs.map((tab, idx) => {
                    const isActive = activeTab === tab.id;
                    const lowerLabel = String(tab.label || "").toLowerCase();
                    const matchedStageCfg =
                        Object.entries(STAGE_CONFIG).find(([k]) => lowerLabel.includes(k.toLowerCase()))?.[1];
                    const stageAccent =
                        lowerLabel === "all" ? "#2563EB" : (matchedStageCfg?.color || "#2563EB");
                    const arrowBg = isActive ? stageAccent : "rgba(255, 255, 255, 0.13)";
                    const iconColor = isActive ? "#FFFFFF" : stageAccent;
                    const labelColor = isActive ? "#FFFFFF" : "#E2E8F0";
                    const { count: stageCount, pct: stagePct } = getLiveStageMetrics(tab.label);
                    const stepHeight = 42 + Math.min(idx, 5) * 2;
                    const halfHeight = stepHeight / 2;

                    return (
                        <TouchableOpacity
                            key={tab.id}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isActive }}
                            onPress={() => {
                                Vibration.vibrate(10);
                                setActiveTab(tab.id);
                            }}
                            style={[
                                styles.stageArrowTouchable,
                                isActive && {
                                    shadowColor: stageAccent,
                                    shadowOpacity: 0.55,
                                    shadowRadius: 8,
                                    shadowOffset: { width: 0, height: 2 },
                                    elevation: 4,
                                },
                            ]}
                        >
                            <View
                                style={[
                                    styles.stageArrowBody,
                                    {
                                        height: stepHeight,
                                        backgroundColor: arrowBg,
                                    },
                                ]}
                            >
                                <View
                                    pointerEvents="none"
                                    style={[
                                        styles.stageArrowBackNotch,
                                        {
                                            borderTopWidth: halfHeight,
                                            borderBottomWidth: halfHeight,
                                        },
                                    ]}
                                />
                                <View style={styles.stageArrowTopLine}>
                                    <Ionicons
                                        name={getStageIcon(tab.label) as any}
                                        size={11}
                                        color={iconColor}
                                    />
                                    <Text
                                        style={[
                                            styles.stageArrowLabel,
                                            {
                                                color: labelColor,
                                                fontWeight: isActive ? "800" : "700",
                                            },
                                        ]}
                                        numberOfLines={1}
                                    >
                                        {tab.label}
                                    </Text>
                                    {isActive && <View style={styles.stageActiveDot} />}
                                </View>
                                <View style={styles.stageArrowMetricsLine}>
                                    <Text
                                        style={[
                                            styles.stageArrowCount,
                                            { color: isActive ? "#FFFFFF" : stageAccent },
                                        ]}
                                        numberOfLines={1}
                                    >
                                        {stageCount}
                                    </Text>
                                    <Text
                                        style={[
                                            styles.stageArrowPct,
                                            { color: isActive ? "rgba(255,255,255,0.85)" : "#94A3B8" },
                                        ]}
                                        numberOfLines={1}
                                    >
                                        {stagePct}%
                                    </Text>
                                </View>
                            </View>
                            <View
                                style={[
                                    styles.stageArrowTip,
                                    {
                                        borderTopWidth: halfHeight,
                                        borderBottomWidth: halfHeight,
                                        borderLeftColor: arrowBg,
                                    },
                                ]}
                            />
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        </View>
    );

    const renderHeader = () => (
        <View style={styles.heroWrapper}>
            <SafeAreaView style={styles.navyHero} edges={['top', 'left', 'right']}>
                <View style={styles.heroGlow} pointerEvents="none" />

                <View style={styles.headerTop}>
                    <View style={{ flex: 1 }}>
                        <View style={styles.headerTitleLine}>
                            <Text style={styles.headerTitle}>SALES PIPELINE</Text>
                            <View style={styles.whiteCountBadge}>
                                <Text style={styles.whiteCountBadgeText}>{leads.length}</Text>
                            </View>
                        </View>
                        <Text style={styles.headerSub}>{stats.total} Total Records</Text>
                    </View>

                    <View style={styles.headerRightBtns}>
                        <TouchableOpacity
                            onPress={() => setSortVisible(true)}
                            style={styles.heroIconBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Sort leads"
                        >
                            <Ionicons name="swap-vertical" size={18} color="#E2E8F0" />
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => setFilterVisible(true)}
                            style={[styles.heroIconBtn, activeFilterCount > 0 && { backgroundColor: '#2563EB' }]}
                            accessibilityRole="button"
                            accessibilityLabel="Filter leads"
                        >
                            <Ionicons name="options-outline" size={18} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => router.push("/add-lead")}
                            style={[styles.heroIconBtn, { backgroundColor: '#2563EB' }]}
                            accessibilityRole="button"
                            accessibilityLabel="Add lead"
                        >
                            <Ionicons name="add" size={20} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.searchBar}>
                    <Ionicons name="search" size={17} color="#94A3B8" />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search leads..."
                        placeholderTextColor="#94A3B8"
                        value={search}
                        onChangeText={setSearch}
                    />
                    {(searching || (loading && leads.length > 0)) && (
                        <ActivityIndicator size="small" color="#60A5FA" style={{ marginRight: 6 }} />
                    )}
                    {search.length > 0 && (
                        <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <Ionicons name="close-circle" size={17} color="#94A3B8" />
                        </TouchableOpacity>
                    )}
                </View>

                {renderTabs()}
            </SafeAreaView>
        </View>
    );

    return (
        <View style={[styles.container, { backgroundColor: isDark ? theme.background : '#F8FAFC' }]}>
            <StatusBar barStyle="light-content" backgroundColor="#0B1E3D" />
            {renderHeader()}
            <FlatList
                data={leads}
                renderItem={({ item, index }) => (
                    <LeadCard
                        lead={item}
                        index={index}
                        liveScore={liveScores[item._id]}
                        onPress={() => {
                            if (activeRowRef.current) {
                                activeRowRef.current.close();
                                activeRowRef.current = null;
                                return;
                            }
                            router.push(`/lead-detail?id=${item._id}`);
                        }}
                        onMore={() => {
                            if (activeRowRef.current) {
                                activeRowRef.current.close();
                                activeRowRef.current = null;
                                return;
                            }
                            setSelectedLead(item); setSheetVisible(true);
                        }}
                        onAction={(type: string) => handleCommunicationAction(item, type)}
                        onSwipeWillOpen={onSwipeableWillOpen}
                    />
                )}
                keyExtractor={(item) => item._id}
                onEndReached={loadMore}
                onEndReachedThreshold={0.5}
                initialNumToRender={8}
                maxToRenderPerBatch={10}
                windowSize={5}
                removeClippedSubviews={Platform.OS === 'android'}
                onScrollBeginDrag={() => {
                    if (activeRowRef.current) {
                        activeRowRef.current.close();
                        activeRowRef.current = null;
                    }
                }}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2563EB" />}
                contentContainerStyle={{ paddingTop: 12, paddingHorizontal: 10, paddingBottom: 110 }}
                ListFooterComponent={loadingMore ? <ActivityIndicator size="small" color="#2563EB" style={{ marginVertical: 16 }} /> : null}
                ListEmptyComponent={
                    loading ? (
                        <View style={styles.empty}>
                            <ActivityIndicator size="large" color="#2563EB" />
                            <Text style={[styles.emptyText, { color: theme.textMuted }]}>Loading leads...</Text>
                        </View>
                    ) : (
                        <View style={styles.empty}><Ionicons name="person-outline" size={64} color={theme.textMuted} /><Text style={[styles.emptyText, { color: theme.textMuted }]}>No leads found matching criteria.</Text></View>
                    )
                }
            />
            <ActionSheet visible={sheetVisible} onClose={() => setSheetVisible(false)} lead={selectedLead} onUpdate={() => reloadLeads(1)} users={users} onMatch={handleRunMatch} />
            <AdvancedFilterModal visible={filterVisible} onClose={() => setFilterVisible(false)} filters={advFilters} setFilters={setAdvFilters} users={users} projects={projects} />
            <Modal visible={closedSheetVisible} transparent animationType="slide">
                <Pressable style={styles.modalOverlay} onPress={() => setClosedSheetVisible(false)}>
                    <View style={[styles.sheetContainer, { backgroundColor: theme.card }]}>
                        <View style={styles.sheetHandle} />
                        <Text style={[styles.sectionTitle, { color: theme.text, textAlign: 'center' }]}>Closed / Terminal Stages</Text>
                        <View style={{ gap: 8, marginTop: 20 }}>
                            {terminalOptions.map(opt => (
                                <TouchableOpacity 
                                    key={opt.id} 
                                    style={[styles.dropdownItem, { backgroundColor: activeTab === opt.id ? theme.primary + '15' : theme.background }]}
                                    onPress={() => {
                                        setActiveTab(opt.id);
                                        setClosedSheetVisible(false);
                                    }}
                                >
                                    <Text style={{ color: activeTab === opt.id ? theme.primary : theme.text, fontWeight: '700' }}>{opt.label}</Text>
                                    {activeTab === opt.id && <Ionicons name="checkmark-circle" size={18} color={theme.primary} />}
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>
            <Modal visible={sortVisible} transparent animationType="fade" onRequestClose={() => setSortVisible(false)}>
                <Pressable style={actionSheetStyles.modalOverlay} onPress={() => setSortVisible(false)}>
                    <View
                        style={[
                            actionSheetStyles.sheetContainer,
                            {
                                backgroundColor: isDarkMode || theme.background === '#121212' ? (theme.card || '#181818') : '#FFFFFF',
                                borderColor: theme.border,
                                borderTopWidth: isDarkMode || theme.background === '#121212' ? 1 : 0,
                            },
                        ]}
                    >
                        <ActionSheetHeader
                            title="Sort Leads"
                            subtitle="Order leads by recency, activity, or intent"
                            accentColor="#2563EB"
                            icon="swap-vertical"
                            onClose={() => setSortVisible(false)}
                            accessibilityLabel="Close sort modal"
                        />
                        <View style={{ padding: 18, gap: 10 }}>
                            {[
                                { label: 'Newest First', by: 'createdAt', order: -1, icon: 'time-outline' },
                                { label: 'Oldest First', by: 'createdAt', order: 1, icon: 'hourglass-outline' },
                                { label: 'Alphabetical', by: 'firstName', order: 1, icon: 'text-outline' },
                                { label: 'Last Activity', by: 'updatedAt', order: -1, icon: 'flash-outline' },
                                { label: 'High Intent Score', by: 'intent_index', order: -1, icon: 'trending-up-outline' }
                            ].map((opt: any) => {
                                const selected = sortConfig.label === opt.label;
                                const activeColor = '#2563EB';
                                return (
                                    <TouchableOpacity
                                        key={opt.label}
                                        onPress={() => { setSortConfig(opt); setSortVisible(false); }}
                                        style={[
                                            styles.sortItem,
                                            {
                                                backgroundColor: selected ? '#2563EB18' : (isDarkMode || theme.background === '#121212' ? 'rgba(255,255,255,0.04)' : '#F8FAFC'),
                                                borderColor: selected ? activeColor : theme.border,
                                            },
                                        ]}
                                    >
                                        <Ionicons name={opt.icon as any} size={20} color={selected ? activeColor : theme.textMuted} />
                                        <Text style={{ flex: 1, color: selected ? activeColor : theme.text, fontWeight: selected ? '800' : '600' }}>{opt.label}</Text>
                                        {selected && <Ionicons name="checkmark-circle" size={20} color={activeColor} />}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Contact Picker Modal for Leads */}
            <Modal transparent visible={contactPickerVisible} animationType="fade" onRequestClose={() => setContactPickerVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setContactPickerVisible(false)}>
                    <View style={[styles.sheetContainer, { backgroundColor: theme.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingBottom: 60 }]}>
                        <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
                        <Text style={[styles.sheetTitle, { color: theme.text }]}>Select Lead Contact</Text>
                        <Text style={[(styles as any).sheetSub, { color: theme.textLight, marginTop: 4, textTransform: 'uppercase', fontSize: 10, fontWeight: '800' }]}>Choose number/email for {pendingAction?.type.toLowerCase()}</Text>

                        <View style={{ marginTop: 20 }}>
                            {availableContacts.map((contact, idx) => (
                                <TouchableOpacity
                                    key={idx}
                                    style={[styles.dropdownItem, { backgroundColor: theme.background, borderBottomWidth: 1, borderBottomColor: theme.border }]}
                                    onPress={() => {
                                        executeAction(contact, pendingAction!.type, pendingAction!.lead);
                                        setContactPickerVisible(false);
                                    }}
                                >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: theme.primary + '15', justifyContent: 'center', alignItems: 'center' }}>
                                            <Ionicons name={contact.phone ? "call" : "mail"} size={18} color={theme.primary} />
                                        </View>
                                        <View>
                                            <Text style={{ fontSize: 14, fontWeight: '800', color: theme.text }}>{contact.type} {contact.phone ? 'Number' : 'Email'}</Text>
                                            <Text style={{ fontSize: 12, color: theme.textSecondary }}>{contact.phone || contact.email}</Text>
                                        </View>
                                    </View>
                                    <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            {/* Matches Modal */}
            <Modal transparent visible={matchesVisible} animationType="slide" onRequestClose={() => setMatchesVisible(false)}>
                <Pressable style={styles.modalOverlay} onPress={() => setMatchesVisible(false)}>
                    <View style={[styles.sheetContainer, { backgroundColor: theme.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingBottom: 60, maxHeight: '85%' }]}>
                        <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <View>
                                <Text style={[styles.sheetTitle, { color: theme.text }]}>Matched Properties</Text>
                                <Text style={[(styles as any).sheetSub, { color: theme.textLight, marginTop: 4, textTransform: 'uppercase', fontSize: 10, fontWeight: '800' }]}>{leadName(matchesForLead)}</Text>
                            </View>
                            {!fetchingMatches && matchingDeals.length > 0 && (
                                <TouchableOpacity 
                                    onPress={() => {
                                        if (selectedMatchDeals.length === matchingDeals.length) {
                                            setSelectedMatchDeals([]);
                                        } else {
                                            setSelectedMatchDeals(matchingDeals.map(d => d._id || d.id || (typeof d.inventoryId === 'object' ? d.inventoryId._id : null)).filter(Boolean));
                                        }
                                    }}
                                    style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: theme.primary + '15', borderRadius: 12 }}
                                >
                                    <Text style={{ fontSize: 12, fontWeight: '800', color: theme.primary }}>
                                        {selectedMatchDeals.length === matchingDeals.length ? "Deselect All" : "Select All"}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {fetchingMatches ? (
                            <View style={{ padding: 40, alignItems: 'center' }}>
                                <ActivityIndicator size="large" color="#DB2777" />
                                <Text style={{ marginTop: 12, color: theme.textLight }}>Analyzing requirements...</Text>
                            </View>
                        ) : (
                            <ScrollView style={{ marginTop: 16 }} showsVerticalScrollIndicator={false}>
                                {matchingDeals.length === 0 ? (
                                    <View style={{ padding: 40, alignItems: 'center' }}>
                                        <Ionicons name="sad-outline" size={48} color={theme.border} />
                                        <Text style={{ marginTop: 12, color: theme.textLight, fontSize: 16, fontWeight: '600' }}>No matched properties found.</Text>
                                    </View>
                                ) : (
                                    matchingDeals.map((deal, idx) => {
                                        const score = deal.score || deal.matchPercentage || 0;
                                        const isHighMatch = score > 80;
                                        
                                        return (
                                            <TouchableOpacity
                                                key={idx}
                                                style={[styles.dropdownItem, { 
                                                    backgroundColor: isHighMatch ? '#FEF08A20' : theme.background, 
                                                    borderWidth: 1,
                                                    borderColor: isHighMatch ? '#FBBF24' : theme.border,
                                                    marginBottom: 8,
                                                    borderRadius: 16,
                                                    padding: 16
                                                }]}
                                                onPress={() => {
                                                    setMatchesVisible(false);
                                                    router.push(`/deal-detail?id=${deal._id}`);
                                                }}
                                            >
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                                                    <TouchableOpacity
                                                        onPress={() => {
                                                            const id = deal._id || deal.id || (typeof deal.inventoryId === 'object' ? deal.inventoryId._id : null);
                                                            if (!id) return;
                                                            setSelectedMatchDeals(prev => 
                                                                prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                                                            );
                                                        }}
                                                        style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}
                                                    >
                                                        <Ionicons 
                                                            name={selectedMatchDeals.includes(deal._id || deal.id || (typeof deal.inventoryId === 'object' ? deal.inventoryId._id : null)) ? "checkmark-circle" : "ellipse-outline"} 
                                                            size={24} 
                                                            color={selectedMatchDeals.includes(deal._id || deal.id || (typeof deal.inventoryId === 'object' ? deal.inventoryId._id : null)) ? theme.primary : theme.textMuted} 
                                                        />
                                                    </TouchableOpacity>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 15, fontWeight: '800', color: theme.text }} numberOfLines={1}>
                                                            {(() => {
                                                                const inv = typeof deal.inventoryId === 'object' ? deal.inventoryId : null;
                                                                const project = deal.projectName || inv?.projectName || deal.project?.name || "";
                                                                const block = deal.block || inv?.block;
                                                                const unit = deal.unitNo || deal.unitNumber || inv?.unitNo || inv?.unitNumber;
                                                                
                                                                let mainTitle = unit ? unit : (deal.dealId || "Property");
                                                                let subTitle = "";
                                                                if (project) subTitle += ` • ${project}`;
                                                                if (block) subTitle += ` (Block ${block})`;
                                                                
                                                                return (
                                                                    <Text>
                                                                        <Text>{mainTitle}</Text>
                                                                        {subTitle ? <Text style={{ fontSize: 12, color: theme.textSecondary, fontWeight: '600' }}>{subTitle}</Text> : null}
                                                                    </Text>
                                                                );
                                                            })()}
                                                        </Text>
                                                        <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 4 }} numberOfLines={1}>
                                                            {(() => {
                                                                const priceRaw = deal.price || deal.quotePrice || deal.inventoryId?.price || deal.inventoryId?.quotePrice;
                                                                let priceStr = "";
                                                                if (priceRaw && Number(priceRaw) > 0) {
                                                                    const p = Number(priceRaw);
                                                                    priceStr = p >= 10000000 ? `₹${(p / 10000000).toFixed(2)}Cr` : `₹${(p / 100000).toFixed(2)}L`;
                                                                }
                                                            
                                                                const sizeRaw = deal.size?.value || deal.inventoryId?.size?.value || (typeof deal.size === 'number' ? deal.size : null) || (typeof deal.inventoryId?.size === 'number' ? deal.inventoryId.size : null);
                                                                const sizeUnit = deal.size?.unit || deal.inventoryId?.size?.unit || deal.sizeUnit || deal.inventoryId?.sizeUnit || "";
                                                                let sizeStr = "";
                                                                if (sizeRaw) {
                                                                    sizeStr = `${sizeRaw} ${sizeUnit}`.trim();
                                                                }
                                                            
                                                                const getLookupVal = (obj: any, type: any) => {
                                                                    if (!obj) return "";
                                                                    if (typeof obj === "string") {
                                                                        const val = getLookupValue(type || "Any", obj);
                                                                        return (val && val !== "—" && val !== obj) ? val : "";
                                                                    }
                                                                    return obj.lookup_value || obj.lookup_name || obj.name || obj.title || "";
                                                                };
                                                                
                                                                const inv = typeof deal.inventoryId === 'object' ? deal.inventoryId : null;
                                                                const sLabel = getLookupVal(deal.sizeLabel, "SizeLabel") || 
                                                                               getLookupVal(deal.unitSpecification?.sizeLabel, "SizeLabel") || 
                                                                               getLookupVal(inv?.unitSpecification?.sizeLabel, "SizeLabel") || 
                                                                               getLookupVal(deal.sizeConfig, "SizeConfig") || 
                                                                               getLookupVal(inv?.sizeConfig, "SizeConfig") || 
                                                                               getLookupVal(inv?.sizeLabel, "SizeLabel");
                                                                               
                                                                let sizeLabelStr = sLabel;
                                                                
                                                                const subCat = getLookupVal(deal.subCategory, "SubCategory") || getLookupVal(inv?.subCategory, "SubCategory");
                                                                let subCatStr = subCat;
                                                            
                                                                const parts = [priceStr, sizeStr, subCatStr, sizeLabelStr].filter(Boolean);
                                                                return parts.join(" • ") || "Details N/A";
                                                            })()}
                                                        </Text>
                                                    </View>
                                                    <View style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
                                                        {score > 0 && (
                                                            <View style={{ backgroundColor: isHighMatch ? '#F59E0B' : '#10B981', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                                                                <Text style={{ fontSize: 11, fontWeight: '900', color: '#fff' }}>{score}%</Text>
                                                            </View>
                                                        )}
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}>
                                                            <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
                                                        </View>
                                                    </View>
                                                </View>
                                            </TouchableOpacity>
                                        );
                                    })
                                )}
                            </ScrollView>
                        )}
                    </View>

                    {/* Bottom Action Bar for Multi-Select */}
                    {selectedMatchDeals.length > 0 && (
                        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 20, backgroundColor: theme.card, borderTopWidth: 1, borderColor: theme.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 40 }}>
                            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.text }}>
                                {selectedMatchDeals.length} Deal{selectedMatchDeals.length > 1 ? 's' : ''} Selected
                            </Text>
                            <TouchableOpacity 
                                onPress={() => {
                                    setDealsToShare(selectedMatchDeals);
                                    setShareModalVisible(true);
                                }}
                                style={{ backgroundColor: theme.primary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                            >
                                <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>Send</Text>
                                <Ionicons name="paper-plane" size={16} color="#fff" />
                            </TouchableOpacity>
                        </View>
                    )}
                </Pressable>
            </Modal>

            <Modal transparent visible={shareModalVisible} animationType="fade" onRequestClose={() => setShareModalVisible(false)}>
                <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }} onPress={() => setShareModalVisible(false)}>
                    <Pressable style={{ backgroundColor: theme.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24 }} onPress={e => e.stopPropagation()}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                            <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>Share Deal with Client</Text>
                            <TouchableOpacity onPress={() => setShareModalVisible(false)}>
                                <Ionicons name="close" size={24} color={theme.textMuted} />
                            </TouchableOpacity>
                        </View>
                        
                        <View style={{ gap: 16, marginBottom: 24 }}>
                            {['whatsapp', 'email', 'sms'].map((channel) => (
                                <View key={channel} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: theme.background, borderRadius: 12 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                        <Ionicons 
                                            name={channel === 'whatsapp' ? 'logo-whatsapp' : channel === 'email' ? 'mail' : 'chatbubble-ellipses'} 
                                            size={20} 
                                            color={channel === 'whatsapp' ? '#25D366' : theme.primary} 
                                        />
                                        <Text style={{ fontSize: 16, fontWeight: '600', color: theme.text, textTransform: 'capitalize' }}>{channel}</Text>
                                    </View>
                                    <Switch 
                                        value={shareToggles[channel as keyof typeof shareToggles]}
                                        onValueChange={(val) => setShareToggles(prev => ({ ...prev, [channel]: val }))}
                                        trackColor={{ false: theme.border, true: theme.primary }}
                                    />
                                </View>
                            ))}
                        </View>

                        <TouchableOpacity 
                            style={{ backgroundColor: theme.primary, padding: 16, borderRadius: 12, alignItems: 'center', opacity: isSharing ? 0.7 : 1 }}
                            onPress={handleShareDeal}
                            disabled={isSharing}
                        >
                            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>
                                {isSharing ? "Sending..." : "Send Deal"}
                            </Text>
                        </TouchableOpacity>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    heroWrapper: { zIndex: 10 },
    navyHero: {
        backgroundColor: '#0B1E3D',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 14,
        position: 'relative',
        overflow: 'hidden',
    },
    heroGlow: {
        position: 'absolute',
        top: -40,
        right: -30,
        width: 180,
        height: 180,
        borderRadius: 90,
        backgroundColor: 'rgba(59, 130, 246, 0.10)',
    },
    headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    headerTitle: { fontSize: 21, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
    whiteCountBadge: { backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
    whiteCountBadgeText: { fontSize: 12, fontWeight: '800', color: '#0B1E3D' },
    headerSub: { fontSize: 12, fontWeight: '600', color: '#94A3B8', marginTop: 2 },
    headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    heroIconBtn: {
        width: 36, height: 36, borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        alignItems: 'center', justifyContent: 'center',
    },
    searchBar: {
        height: 42, borderRadius: 12, borderWidth: 1,
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderColor: 'rgba(255, 255, 255, 0.15)',
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12
    },
    searchInput: { flex: 1, marginLeft: 9, fontSize: 14, color: '#FFFFFF', fontWeight: '500' },
    filterNavyHeader: {
        backgroundColor: '#0B1E3D',
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 18, paddingVertical: 16,
    },
    filterNavyTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.4 },
    filterCloseBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
    heroStageBox: {
        marginTop: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.10)',
        paddingVertical: 8,
    },
    heroStageScroll: {
        paddingHorizontal: 10,
        alignItems: 'center',
    },
    stageArrowTouchable: {
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: -5,
    },
    stageArrowBody: {
        paddingLeft: 17,
        paddingRight: 8,
        justifyContent: 'center',
        minWidth: 86,
        position: 'relative',
        overflow: 'hidden',
    },
    stageArrowBackNotch: {
        position: 'absolute',
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        borderStyle: 'solid',
        borderLeftWidth: 10,
        borderLeftColor: '#0B1E3D',
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
    },
    stageArrowTopLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    stageArrowLabel: {
        fontSize: 11,
    },
    stageArrowMetricsLine: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        marginTop: 1,
    },
    stageArrowCount: {
        fontSize: 11.5,
        fontWeight: '900',
    },
    stageArrowPct: {
        fontSize: 9.5,
        fontWeight: '700',
    },
    stageActiveDot: {
        width: 5,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: '#FFFFFF',
        marginLeft: 2,
    },
    stageArrowTip: {
        width: 0,
        height: 0,
        borderStyle: 'solid',
        borderLeftWidth: 10,
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
    },
    tabItem: { paddingHorizontal: 4, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent', marginRight: 10 },
    tabText: { fontSize: 11, fontWeight: '800' },
    card: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16, borderWidth: 1, marginBottom: 6, overflow: 'hidden' },
    cardInner: { flexDirection: 'row', alignItems: 'flex-start' },
    leftScoreCol: { alignItems: 'center', width: 50, gap: 4, paddingTop: 0 },
    cardContent: { flex: 1, marginLeft: 10 },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
    cardName: { fontSize: 15, fontWeight: '800', flex: 1, letterSpacing: -0.2 },
    moreBtn: { padding: 2 },
    metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 },
    requirementRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 0 },
    sizeBadge: { paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6 },
    sizeText: { fontSize: 10, fontWeight: '800' },
    footerRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        marginTop: 7, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 9, borderWidth: 1,
    },
    ownerText: { fontSize: 10.5 },
    timeText: { fontSize: 10, fontWeight: '600', color: '#64748B' },
    ownerBadge: { paddingHorizontal: 6, paddingVertical: 2.5, borderRadius: 6, marginTop: 2 },
    sourceBadge: { paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6 },
    sourceText: { fontSize: 9, fontWeight: '800' },
    swipeActions: { flexDirection: 'row', width: 140, height: '100%', marginBottom: 6 },
    swipeBtn: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    swipeLabel: { color: '#fff', fontSize: 10, fontWeight: '800', marginTop: 4 },
    empty: { alignItems: 'center', marginTop: 100 },
    emptyText: { marginTop: 12, fontSize: 15, fontWeight: '600', color: '#94A3B8' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheetContainer: { borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: 40, maxHeight: '85%' },
    sheetHandle: { width: 40, height: 4, backgroundColor: '#E2E8F0', borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
    sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20 },
    sheetTitle: { fontSize: 18, fontWeight: '900' },
    actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
    actionItem: { width: '22%', alignItems: 'center', marginBottom: 16 },
    actionIcon: { width: 56, height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
    actionLabel: { fontSize: 10, fontWeight: '800', textAlign: 'center' },
    subSection: { padding: 20, borderRadius: 20, marginTop: 10 },
    sectionTitle: { fontSize: 12, fontWeight: '900', textTransform: 'uppercase', marginBottom: 15, letterSpacing: 1 },
    userChip: { flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 12, borderWidth: 1, gap: 10 },
    userAvatar: { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
    userChipText: { fontSize: 13, fontWeight: '700' },
    tagInputRow: { flexDirection: 'row', gap: 10, marginBottom: 15 },
    tagInput: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 15, fontWeight: '700' },
    addTagBtn: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    tagList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tagBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
    tagText: { fontSize: 12, fontWeight: '700' },
    dropdownItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, borderRadius: 12, marginBottom: 8 },
    filterSection: { marginBottom: 25 },
    filterSectionTitle: { fontSize: 11, fontWeight: '900', textTransform: 'uppercase', marginBottom: 10, letterSpacing: 1 },
    filterChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' },
    filterInput: { height: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, fontSize: 14, fontWeight: '700' },
    filterFooter: { padding: 20 },
    applyBtn: { height: 56, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
    applyBtnText: { color: '#fff', fontSize: 16, fontWeight: '900' },
    fieldLabel: { fontSize: 12, fontWeight: '700' },
    sortItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
});
