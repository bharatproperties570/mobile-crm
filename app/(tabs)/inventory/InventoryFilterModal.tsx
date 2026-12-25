import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useLookup } from '@/context/LookupContext';
import { getInventoryBlocks } from '@/services/inventory.service';
import {
    ACTIVITY_HEALTH_OPTIONS,
    AREA_UNITS,
    AUTHORITY_STATUS_OPTIONS,
    BUILT_IN_INVENTORY_PRESETS,
    DATE_PRESET_OPTIONS,
    DEAL_LINK_OPTIONS,
    DEFAULT_INVENTORY_FILTERS,
    FOLLOWUP_PRESET_OPTIONS,
    INTENT_OPTIONS,
    INVENTORY_STATUS_OPTIONS,
    InventoryFilters,
    InventorySavedPreset,
    MANDATE_OPTIONS,
    MEDIA_STATUS_OPTIONS,
    OWNER_STATUS_OPTIONS,
    PRICE_UNITS,
    RANGE_OPTIONS,
    RENTAL_STATUS_OPTIONS,
    countActiveInventoryFilters,
    getIstPresetDateRange,
    inferInventoryStatsCategoryFromStatus,
    sanitizeInventoryFilters,
    sortBuiltupOptions,
    sortFacingOptions,
    validateRangeInputs,
} from '@/utils/inventoryFilterUtils';

const SAVED_VIEWS_KEY = '@crm_inventory_saved_filter_presets_v1';

interface InventoryFilterModalProps {
    visible: boolean;
    onClose: () => void;
    filters: InventoryFilters;
    statusCategory: 'Active' | 'InActive' | '';
    onStatusCategoryChange: (next: 'Active' | 'InActive' | '') => void;
    onApply: (filters: InventoryFilters) => void;
    onReset: () => void;
    projects?: any[];
    users?: any[];
    teams?: any[];
    totalRecords?: number;
}

const toggleArrayValue = (arr: string[] = [], val: string): string[] => {
    const str = String(val);
    return arr.includes(str) ? arr.filter((v) => v !== str) : [...arr, str];
};

const extractOptionLabel = (item: any): string => {
    if (typeof item === 'object' && item !== null) {
        return String(item.lookup_value || item.name || item.label || item.value || '').trim();
    }
    return String(item || '').trim();
};

const mergeUniqueStrings = (...lists: Array<any[] | undefined>): string[] => {
    const map = new Map<string, string>();
    for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            const label = extractOptionLabel(item);
            if (!label || /^[0-9a-fA-F]{24}$/.test(label)) continue;
            const key = label.toLowerCase();
            if (!map.has(key)) map.set(key, label);
        }
    }
    return Array.from(map.values());
};

export default function InventoryFilterModal({
    visible,
    onClose,
    filters,
    statusCategory,
    onStatusCategoryChange,
    onApply,
    onReset,
    projects = [],
    users = [],
    teams = [],
    totalRecords = 0,
}: InventoryFilterModalProps) {
    const { theme, isDarkMode } = useTheme();
    const { propertyConfig = {}, masterFields = {}, getLookupsByType } = (useLookup() as any) || {};
    const safeGetLookupsByType = typeof getLookupsByType === 'function' ? getLookupsByType : () => [];

    const isDark = Boolean(isDarkMode) || theme?.background === '#121212' || theme?.background === '#0F172A';
    const pageBg = isDark ? (theme?.background || '#121212') : '#F8FAFC';
    const cardBg = isDark ? (theme?.card || '#181818') : '#FFFFFF';
    const cardBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : '#E2E8F0';
    const subBoxBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F1F5F9';
    const inputBg = isDark ? (theme?.inputBg || '#282828') : '#FFFFFF';
    const primaryText = isDark ? (theme?.text || '#FFFFFF') : '#0F172A';
    const mutedText = isDark ? (theme?.textMuted || theme?.textLight || '#94A3B8') : (theme?.textLight || theme?.textMuted || '#64748B');
    const accentBlue = isDark ? '#60A5FA' : '#2563EB';

    const [draft, setDraft] = useState<InventoryFilters>(() => sanitizeInventoryFilters(filters));
    const [draftStatusCategory, setDraftStatusCategory] = useState<'Active' | 'InActive' | ''>(statusCategory);
    const [sizeMode, setSizeMode] = useState<'type' | 'range'>(() => (filters?.minSize || filters?.maxSize ? 'range' : 'type'));
    const [selectedSizeUnit, setSelectedSizeUnit] = useState<string>(filters?.sizeUnit || 'Sq.Yd.');
    const [selectedPriceUnit, setSelectedPriceUnit] = useState<string>(filters?.priceUnit || '₹');
    const [showRentalSection, setShowRentalSection] = useState<boolean>(
        Boolean(filters?.rentalStatus?.length || filters?.hasMandate)
    );

    const [customPresets, setCustomPresets] = useState<InventorySavedPreset[]>([]);
    const [showSaveViewInput, setShowSaveViewInput] = useState(false);
    const [newViewName, setNewViewName] = useState('');
    const [projectSearch, setProjectSearch] = useState('');
    const [rmSearch, setRmSearch] = useState('');
    const [sizeTypeSearch, setSizeTypeSearch] = useState('');
    const [availableBlocks, setAvailableBlocks] = useState<string[]>([]);
    const [loadingBlocks, setLoadingBlocks] = useState(false);

    useEffect(() => {
        if (!visible) return;
        const clean = sanitizeInventoryFilters(filters);
        setDraft(clean);
        setDraftStatusCategory(statusCategory);
        setSizeMode(clean.minSize || clean.maxSize ? 'range' : 'type');
        setSelectedSizeUnit(clean.sizeUnit || 'Sq.Yd.');
        setSelectedPriceUnit(clean.priceUnit || '₹');
        setShowRentalSection(Boolean(clean.rentalStatus?.length || clean.hasMandate));
        AsyncStorage.getItem(SAVED_VIEWS_KEY)
            .then((raw) => {
                if (!raw) return;
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) setCustomPresets(parsed.filter((p) => p?.id && p?.name));
            })
            .catch(() => {});
    }, [visible, filters, statusCategory]);

    const selectedProjectsKey = useMemo(() => {
        return Array.isArray(draft.project) ? draft.project.filter(Boolean).join(',') : '';
    }, [draft.project]);

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        if (!selectedProjectsKey) {
            setAvailableBlocks([]);
            setLoadingBlocks(false);
            return;
        }
        setLoadingBlocks(true);
        getInventoryBlocks(selectedProjectsKey.split(','))
            .then((blocks) => {
                if (!cancelled) setAvailableBlocks(blocks);
            })
            .catch(() => {
                if (!cancelled) setAvailableBlocks([]);
            })
            .finally(() => {
                if (!cancelled) setLoadingBlocks(false);
            });
        return () => {
            cancelled = true;
        };
    }, [visible, selectedProjectsKey]);

    const categoryOptions = useMemo(() => {
        const cfgKeys = propertyConfig && typeof propertyConfig === 'object' ? Object.keys(propertyConfig) : [];
        return mergeUniqueStrings(cfgKeys, safeGetLookupsByType('Category'));
    }, [propertyConfig, safeGetLookupsByType]);

    const subCategoryOptions = useMemo(() => {
        const cfg = propertyConfig && typeof propertyConfig === 'object' ? propertyConfig : {};
        const selectedCats = (draft.category || []).map((c) => c.toLowerCase());
        const catsToRead = selectedCats.length > 0
            ? Object.entries(cfg).filter(([k, v]: [string, any]) =>
                selectedCats.includes(k.toLowerCase()) ||
                (v?.name && selectedCats.includes(String(v.name).toLowerCase())) ||
                (v?.lookup_value && selectedCats.includes(String(v.lookup_value).toLowerCase()))
            ).map(([, v]) => v)
            : Object.values(cfg);

        const cfgSubs: any[] = [];
        catsToRead.forEach((catObj: any) => {
            if (Array.isArray(catObj?.subCategories)) {
                cfgSubs.push(...catObj.subCategories);
            }
        });
        return mergeUniqueStrings(cfgSubs, selectedCats.length === 0 ? safeGetLookupsByType('SubCategory') : []);
    }, [propertyConfig, draft.category, safeGetLookupsByType]);

    const unitTypeOptions = useMemo(() => {
        return mergeUniqueStrings(
            masterFields?.unitTypes,
            ['Ordinary', 'Corner', 'Two Side Open', 'Three Side Open'],
            safeGetLookupsByType('UnitType')
        );
    }, [masterFields, safeGetLookupsByType]);

    const builtupOptions = useMemo(() => {
        const rawList: any[] = [];
        if (propertyConfig && typeof propertyConfig === 'object') {
            Object.values(propertyConfig).forEach((cat: any) => {
                (cat?.subCategories || []).forEach((sc: any) => {
                    if (Array.isArray(sc?.builtupTypes)) rawList.push(...sc.builtupTypes);
                });
            });
        }
        return sortBuiltupOptions([...rawList, ...safeGetLookupsByType('BuiltupType')]);
    }, [propertyConfig, safeGetLookupsByType]);

    const sizeTypeOptions = useMemo(() => {
        const sizeLookups = safeGetLookupsByType('Size') || [];
        const selectedCats = (draft.category || []).map((c) => c.toLowerCase());
        const selectedSubs = (draft.subCategory || []).map((s) => s.toLowerCase());

        const filteredLookups = sizeLookups.filter((s: any) => {
            const catMeta = String(s?.metadata?.category || '').toLowerCase();
            const subMeta = String(s?.metadata?.subCategory || '').toLowerCase();
            if (selectedCats.length > 0 && catMeta && !selectedCats.includes(catMeta)) return false;
            if (selectedSubs.length > 0 && subMeta && !selectedSubs.includes(subMeta)) return false;
            return true;
        });

        const unitTypeVals = filteredLookups
            .map((s: any) => s?.metadata?.unitType || s?.lookup_value)
            .filter(Boolean);

        const cfgSizes: any[] = [];
        if (propertyConfig && typeof propertyConfig === 'object') {
            Object.entries(propertyConfig).forEach(([catName, catObj]: [string, any]) => {
                if (selectedCats.length > 0 && !selectedCats.includes(catName.toLowerCase())) return;
                (catObj?.subCategories || []).forEach((sc: any) => {
                    const scName = String(sc?.name || sc?.lookup_value || '').toLowerCase();
                    if (selectedSubs.length > 0 && scName && !selectedSubs.includes(scName)) return;
                    if (Array.isArray(sc?.sizes)) cfgSizes.push(...sc.sizes);
                    if (Array.isArray(sc?.types)) cfgSizes.push(...sc.types);
                });
            });
        }

        const all = mergeUniqueStrings(unitTypeVals, cfgSizes, filteredLookups);
        const q = sizeTypeSearch.trim().toLowerCase();
        return q ? all.filter((s) => s.toLowerCase().includes(q)) : all;
    }, [safeGetLookupsByType, propertyConfig, draft.category, draft.subCategory, sizeTypeSearch]);

    const projectOptions = useMemo(() => {
        const all = mergeUniqueStrings(projects);
        const q = projectSearch.trim().toLowerCase();
        if (q) return all.filter((p) => p.toLowerCase().includes(q));
        return all.slice(0, 40);
    }, [projects, projectSearch]);

    const directionOptions = useMemo(
        () => mergeUniqueStrings(masterFields?.directions, safeGetLookupsByType('Direction')),
        [masterFields, safeGetLookupsByType]
    );
    const roadWidthOptions = useMemo(
        () => mergeUniqueStrings(masterFields?.roadWidths, safeGetLookupsByType('RoadWidth')),
        [masterFields, safeGetLookupsByType]
    );
    const facingOptions = useMemo(
        () => sortFacingOptions([...(masterFields?.facings || []), ...safeGetLookupsByType('Facing')]),
        [masterFields, safeGetLookupsByType]
    );

    const feedbackOutcomeOptions = useMemo(
        () => mergeUniqueStrings(masterFields?.propertyOwnerFeedback, safeGetLookupsByType('PropertyOwnerFeedback')),
        [masterFields, safeGetLookupsByType]
    );

    const feedbackReasonOptions = useMemo(() => {
        const outcomes = draft.feedbackOutcome || [];
        if (outcomes.length === 0 || !masterFields?.feedbackReasons) return [];
        const reasons: string[] = [];
        outcomes.forEach((out) => {
            const list = masterFields.feedbackReasons[out];
            if (Array.isArray(list)) reasons.push(...list);
        });
        return mergeUniqueStrings(reasons);
    }, [draft.feedbackOutcome, masterFields]);

    const tagOptions = useMemo(() => {
        return mergeUniqueStrings(
            masterFields?.tags,
            ['Verified', 'Hot', 'Urgent', 'Direct', 'Distress', 'Investor Deal']
        );
    }, [masterFields]);

    const rmOptions = useMemo(() => {
        const base = [
            { value: 'unassigned', label: 'Unassigned Only' },
            ...(users || [])
                .map((u) => ({
                    value: String(u?._id || u?.id || ''),
                    label: u.fullName || u.name || u.email || 'RM User',
                }))
                .filter((u) => Boolean(u.value)),
        ];
        const q = rmSearch.trim().toLowerCase();
        return q ? base.filter((u) => u.label.toLowerCase().includes(q)) : base;
    }, [users, rmSearch]);

    const teamOptions = useMemo(() => {
        return (teams || [])
            .map((t) => ({
                value: String(t?._id || t?.id || ''),
                label: t.name || t.lookup_value || 'Team',
            }))
            .filter((t) => Boolean(t.value));
    }, [teams]);

    const sizeValidationError = validateRangeInputs(draft.minSize, draft.maxSize, false);
    const priceValidationError = validateRangeInputs(draft.minPrice, draft.maxPrice, true);
    const activeDraftCount = countActiveInventoryFilters(draft);
    const allPresets = useMemo(() => [...BUILT_IN_INVENTORY_PRESETS, ...customPresets], [customPresets]);

    const handleSavePreset = () => {
        const cleanName = newViewName.trim();
        const cleanDraft = sanitizeInventoryFilters(draft);
        if (!cleanName || countActiveInventoryFilters(cleanDraft) === 0) return;
        const created: InventorySavedPreset = {
            id: `inv_custom_${Date.now()}`,
            name: cleanName,
            builtIn: false,
            filters: cleanDraft,
        };
        const nextCustom = [created, ...customPresets.filter((p) => p.name.toLowerCase() !== cleanName.toLowerCase())].slice(0, 12);
        setCustomPresets(nextCustom);
        setNewViewName('');
        setShowSaveViewInput(false);
        AsyncStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(nextCustom)).catch(() => {});
    };

    const handleDeletePreset = (id: string) => {
        const nextCustom = customPresets.filter((p) => p.id !== id);
        setCustomPresets(nextCustom);
        AsyncStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(nextCustom)).catch(() => {});
    };

    const applyCreatedPreset = (presetKey: string) => {
        if (draft.datePreset === presetKey) {
            setDraft((prev) => sanitizeInventoryFilters({ ...prev, datePreset: undefined, createdFrom: undefined, createdTo: undefined }));
            return;
        }
        const { from, to } = getIstPresetDateRange(presetKey);
        setDraft((prev) => sanitizeInventoryFilters({ ...prev, datePreset: presetKey, createdFrom: from, createdTo: to }));
    };

    const handleApplyPress = () => {
        if (sizeValidationError || priceValidationError) return;
        const prepared: InventoryFilters = { ...draft };
        if (sizeMode === 'type') {
            delete prepared.minSize;
            delete prepared.maxSize;
            delete prepared.sizeUnit;
        } else if (prepared.minSize || prepared.maxSize) {
            delete prepared.sizeType;
            prepared.sizeUnit = selectedSizeUnit;
        }
        if (prepared.minPrice || prepared.maxPrice) {
            prepared.priceUnit = selectedPriceUnit;
        }
        const sanitized = sanitizeInventoryFilters(prepared);
        const syncedCategory = sanitized.status?.length
            ? inferInventoryStatsCategoryFromStatus(sanitized.status)
            : draftStatusCategory;
        onStatusCategoryChange(syncedCategory);
        onApply(sanitized);
        onClose();
    };

    const handleResetPress = () => {
        setDraft(DEFAULT_INVENTORY_FILTERS);
        setDraftStatusCategory('');
        setSizeMode('type');
        setSelectedSizeUnit('Sq.Yd.');
        setSelectedPriceUnit('₹');
        onStatusCategoryChange('');
        onReset();
        onClose();
    };

    const renderPill = (
        key: string,
        label: string,
        selected: boolean,
        onPress: () => void,
        toneColor = '#2563EB'
    ) => (
        <TouchableOpacity
            key={key}
            onPress={onPress}
            style={[
                styles.chip,
                {
                    backgroundColor: selected ? (isDark ? `${toneColor}28` : `${toneColor}16`) : subBoxBg,
                    borderColor: selected ? toneColor : cardBorder,
                },
            ]}
        >
            <Text style={[styles.chipText, { color: selected ? (isDark ? '#93C5FD' : toneColor) : primaryText }]}>
                {label}
            </Text>
        </TouchableOpacity>
    );

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={[styles.sheet, { backgroundColor: pageBg, borderColor: cardBorder, borderTopWidth: isDark ? 1 : 0 }]}>
                    {/* Deep-Navy Tinted Action Header */}
                    <View style={[styles.header, { backgroundColor: isDark ? '#2563EB24' : '#2563EB15', borderBottomWidth: 1, borderBottomColor: '#2563EB30' }]}>
                        <View style={[styles.headerIconBox, { backgroundColor: '#2563EB' + (isDark ? '30' : '20') }]}>
                            <Ionicons name="funnel-outline" size={20} color="#2563EB" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <Text style={[styles.headerTitle, { color: primaryText }]}>Filter Inventory</Text>
                                {activeDraftCount > 0 && (
                                    <View style={styles.countBadge}>
                                        <Text style={styles.countBadgeText}>{activeDraftCount}</Text>
                                    </View>
                                )}
                            </View>
                            <Text style={[styles.headerSubtitle, { color: mutedText }]}>
                                Enterprise Property Supply Engine · {totalRecords.toLocaleString()} Units
                            </Text>
                        </View>
                        <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: '#2563EB20' }]} accessibilityLabel="Close inventory filters">
                            <Ionicons name="close" size={20} color="#2563EB" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                        {/* 0. Saved Views & Presets */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={styles.sectionHeaderRow}>
                                <Text style={[styles.sectionTitle, { color: mutedText, marginBottom: 0 }]}>SAVED VIEWS</Text>
                                {activeDraftCount > 0 && (
                                    <TouchableOpacity onPress={() => setShowSaveViewInput((prev) => !prev)}>
                                        <Text style={{ color: accentBlue, fontSize: 12, fontWeight: '800' }}>+ Save Current</Text>
                                    </TouchableOpacity>
                                )}
                            </View>

                            {showSaveViewInput && (
                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                    <TextInput
                                        style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                        placeholder="Preset name (e.g. Outreach Plots)"
                                        placeholderTextColor={mutedText}
                                        value={newViewName}
                                        onChangeText={setNewViewName}
                                    />
                                    <TouchableOpacity style={styles.smallSaveBtn} onPress={handleSavePreset}>
                                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Save</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            <View style={[styles.chipRow, { marginTop: 10 }]}>
                                {allPresets.map((preset) => (
                                    <View key={preset.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                        {renderPill(
                                            preset.id,
                                            preset.name,
                                            false,
                                            () => {
                                                const clean = sanitizeInventoryFilters(preset.filters);
                                                setDraft(clean);
                                                setDraftStatusCategory(inferInventoryStatsCategoryFromStatus(clean.status));
                                            },
                                            '#0284C7'
                                        )}
                                        {!preset.builtIn && (
                                            <TouchableOpacity onPress={() => handleDeletePreset(preset.id)} accessibilityLabel={`Delete ${preset.name}`}>
                                                <Ionicons name="trash-outline" size={14} color="#EF4444" />
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                ))}
                            </View>
                        </View>

                        {/* 1. Inventory Status */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={styles.sectionHeaderRow}>
                                <Text style={[styles.sectionTitle, { color: mutedText, marginBottom: 0 }]}>INVENTORY STATUS</Text>
                                <TouchableOpacity
                                    onPress={() => {
                                        setDraft((prev) => sanitizeInventoryFilters({ ...prev, status: undefined }));
                                        setDraftStatusCategory('');
                                    }}
                                >
                                    <Text style={{ color: !(draft.status?.length) && !draftStatusCategory ? '#16A34A' : mutedText, fontSize: 12, fontWeight: '800' }}>
                                        All Statuses
                                    </Text>
                                </TouchableOpacity>
                            </View>
                            <View style={[styles.chipRow, { marginTop: 10 }]}>
                                {INVENTORY_STATUS_OPTIONS.map((status) => {
                                    const selectedArr = draft.status || [];
                                    const isExplicit = selectedArr.some((s) => s.toLowerCase() === status.toLowerCase());
                                    const isGroupSynced = selectedArr.length === 0 && (
                                        (draftStatusCategory === 'Active' && status === 'Active') ||
                                        (draftStatusCategory === 'InActive' && status === 'Inactive')
                                    );
                                    return renderPill(
                                        status,
                                        status,
                                        isExplicit || isGroupSynced,
                                        () => {
                                            if (isGroupSynced) {
                                                setDraftStatusCategory('');
                                                return;
                                            }
                                            setDraft((prev) => ({
                                                ...prev,
                                                status: toggleArrayValue(prev.status, status),
                                            }));
                                        },
                                        status === 'Sold Out' || status === 'Inactive' ? '#EF4444' : '#16A34A'
                                    );
                                })}
                            </View>
                        </View>

                        {/* 2. Deal Intent & Pipeline Link */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>DEAL INTENT & PIPELINE LINK</Text>
                            <View style={styles.chipRow}>
                                {INTENT_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.val,
                                        opt.label,
                                        (draft.intent || []).includes(opt.val),
                                        () => setDraft((prev) => ({ ...prev, intent: toggleArrayValue(prev.intent, opt.val) }))
                                    )
                                )}
                            </View>
                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Pipeline Link</Text>
                            <View style={styles.chipRow}>
                                {DEAL_LINK_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.label,
                                        opt.label,
                                        (draft.dealLink || '') === opt.val,
                                        () => setDraft((prev) => ({ ...prev, dealLink: opt.val })),
                                        '#6366F1'
                                    )
                                )}
                            </View>
                        </View>

                        {/* 3. Owner & Stakeholder Readiness */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>OWNER & STAKEHOLDER READINESS</Text>
                            <View style={styles.chipRow}>
                                {OWNER_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.val,
                                        opt.label,
                                        (draft.ownerStatus || []).includes(opt.val),
                                        () => setDraft((prev) => ({ ...prev, ownerStatus: toggleArrayValue(prev.ownerStatus, opt.val) })),
                                        '#D97706'
                                    )
                                )}
                            </View>
                        </View>

                        {/* 4. Property Specifications & Size */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>PROPERTY SPECIFICATIONS & SIZE</Text>

                            {categoryOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText }]}>Category</Text>
                                    <View style={styles.chipRow}>
                                        {categoryOptions.map((cat) =>
                                            renderPill(
                                                `cat-${cat}`,
                                                cat,
                                                (draft.category || []).includes(cat),
                                                () => setDraft((prev) => ({
                                                    ...prev,
                                                    category: toggleArrayValue(prev.category, cat),
                                                    subCategory: [],
                                                    sizeType: [],
                                                }))
                                            )
                                        )}
                                    </View>
                                </>
                            )}

                            {subCategoryOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Sub Category</Text>
                                    <View style={styles.chipRow}>
                                        {subCategoryOptions.map((sub) =>
                                            renderPill(
                                                `sub-${sub}`,
                                                sub,
                                                (draft.subCategory || []).includes(sub),
                                                () => setDraft((prev) => ({
                                                    ...prev,
                                                    subCategory: toggleArrayValue(prev.subCategory, sub),
                                                    sizeType: [],
                                                }))
                                            )
                                        )}
                                    </View>
                                </>
                            )}

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Unit Type</Text>
                            <View style={styles.chipRow}>
                                {unitTypeOptions.map((ut) =>
                                    renderPill(
                                        `ut-${ut}`,
                                        ut,
                                        (draft.unitType || []).includes(ut),
                                        () => setDraft((prev) => ({ ...prev, unitType: toggleArrayValue(prev.unitType, ut) }))
                                    )
                                )}
                            </View>

                            {builtupOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Built-up Type</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                                        {builtupOptions.slice(0, 30).map((bt) =>
                                            renderPill(
                                                `bt-${bt}`,
                                                bt,
                                                (draft.builtupType || []).includes(bt),
                                                () => setDraft((prev) => ({ ...prev, builtupType: toggleArrayValue(prev.builtupType, bt) }))
                                            )
                                        )}
                                    </ScrollView>
                                </>
                            )}

                            {/* Size Mode Toggle: Type vs Min/Max */}
                            <View style={[styles.sectionHeaderRow, { marginTop: 14 }]}>
                                <Text style={[styles.subLabel, { color: mutedText, marginBottom: 0 }]}>Size</Text>
                                <View style={[styles.toggleGroup, { backgroundColor: subBoxBg }]}>
                                    <TouchableOpacity
                                        onPress={() => setSizeMode('type')}
                                        style={[styles.toggleBtn, sizeMode === 'type' && { backgroundColor: cardBg }]}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: sizeMode === 'type' ? primaryText : mutedText }}>Type</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => setSizeMode('range')}
                                        style={[styles.toggleBtn, sizeMode === 'range' && { backgroundColor: cardBg }]}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: sizeMode === 'range' ? primaryText : mutedText }}>Min/Max</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {sizeMode === 'type' ? (
                                <View style={{ marginTop: 8 }}>
                                    <TextInput
                                        style={[styles.input, { backgroundColor: inputBg, color: primaryText, borderColor: cardBorder, marginBottom: 8 }]}
                                        placeholder="Search size type (e.g. 10 Marla, 1 Kanal)..."
                                        placeholderTextColor={mutedText}
                                        value={sizeTypeSearch}
                                        onChangeText={setSizeTypeSearch}
                                    />
                                    <View style={styles.chipRow}>
                                        {sizeTypeOptions.slice(0, 24).map((st) =>
                                            renderPill(
                                                `st-${st}`,
                                                st,
                                                (draft.sizeType || []).includes(st),
                                                () => setDraft((prev) => ({
                                                    ...prev,
                                                    sizeType: toggleArrayValue(prev.sizeType, st),
                                                    minSize: undefined,
                                                    maxSize: undefined,
                                                    sizeUnit: undefined,
                                                }))
                                            )
                                        )}
                                    </View>
                                </View>
                            ) : (
                                <View style={{ marginTop: 8 }}>
                                    <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                                        {AREA_UNITS.map((u) =>
                                            renderPill(
                                                `unit-${u}`,
                                                u,
                                                selectedSizeUnit === u,
                                                () => setSelectedSizeUnit(u),
                                                '#2563EB'
                                            )
                                        )}
                                    </View>
                                    <View style={styles.row2}>
                                        <TextInput
                                            style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                            placeholder={`Min (${selectedSizeUnit})`}
                                            placeholderTextColor={mutedText}
                                            keyboardType="numeric"
                                            value={draft.minSize || ''}
                                            onChangeText={(v) => setDraft((prev) => ({ ...prev, minSize: v, sizeType: undefined }))}
                                        />
                                        <TextInput
                                            style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                            placeholder={`Max (${selectedSizeUnit})`}
                                            placeholderTextColor={mutedText}
                                            keyboardType="numeric"
                                            value={draft.maxSize || ''}
                                            onChangeText={(v) => setDraft((prev) => ({ ...prev, maxSize: v, sizeType: undefined }))}
                                        />
                                    </View>
                                    {sizeValidationError && <Text style={styles.errorText}>{sizeValidationError}</Text>}
                                </View>
                            )}
                        </View>

                        {/* 5. Location, Radius, Projects & Block */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>LOCATION, RADIUS & PROJECTS</Text>
                            <TextInput
                                style={[styles.input, { backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                placeholder="Sector, City or Address..."
                                placeholderTextColor={mutedText}
                                value={draft.location || ''}
                                onChangeText={(v) => setDraft((prev) => ({ ...prev, location: v }))}
                            />
                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 10 }]}>Radius</Text>
                            <View style={styles.chipRow}>
                                {RANGE_OPTIONS.map((r) =>
                                    renderPill(
                                        `range-${r}`,
                                        r,
                                        (draft.range || 'Exact') === r,
                                        () => setDraft((prev) => ({ ...prev, range: r }))
                                    )
                                )}
                            </View>

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Projects</Text>
                            <TextInput
                                style={[styles.input, { backgroundColor: inputBg, color: primaryText, borderColor: cardBorder, marginBottom: 8 }]}
                                placeholder="Filter projects by name..."
                                placeholderTextColor={mutedText}
                                value={projectSearch}
                                onChangeText={setProjectSearch}
                            />
                            <View style={styles.chipRow}>
                                {projectOptions.map((proj) =>
                                    renderPill(
                                        `proj-${proj}`,
                                        proj,
                                        (draft.project || []).includes(proj),
                                        () => setDraft((prev) => ({
                                            ...prev,
                                            project: toggleArrayValue(prev.project, proj),
                                            block: [],
                                        }))
                                    )
                                )}
                            </View>

                            <View style={[styles.sectionHeaderRow, { marginTop: 12 }]}>
                                <Text style={[styles.subLabel, { color: mutedText, marginBottom: 0 }]}>Block / Phase</Text>
                                {loadingBlocks && <ActivityIndicator size="small" color={accentBlue} />}
                            </View>
                            {!selectedProjectsKey ? (
                                <Text style={{ color: mutedText, fontSize: 12, fontStyle: 'italic', marginTop: 4 }}>
                                    Select project(s) above to load blocks
                                </Text>
                            ) : availableBlocks.length === 0 && !loadingBlocks ? (
                                <Text style={{ color: mutedText, fontSize: 12, fontStyle: 'italic', marginTop: 4 }}>
                                    No blocks found for selected project(s)
                                </Text>
                            ) : (
                                <View style={[styles.chipRow, { marginTop: 6 }]}>
                                    {availableBlocks.map((b) =>
                                        renderPill(
                                            `blk-${b}`,
                                            b,
                                            (draft.block || []).includes(b),
                                            () => setDraft((prev) => ({ ...prev, block: toggleArrayValue(prev.block, b) }))
                                        )
                                    )}
                                </View>
                            )}
                        </View>

                        {/* 6. Orientation */}
                        {(directionOptions.length > 0 || roadWidthOptions.length > 0 || facingOptions.length > 0) && (
                            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                                <Text style={[styles.sectionTitle, { color: mutedText }]}>ORIENTATION</Text>
                                {directionOptions.length > 0 && (
                                    <>
                                        <Text style={[styles.subLabel, { color: mutedText }]}>Direction</Text>
                                        <View style={styles.chipRow}>
                                            {directionOptions.map((d) =>
                                                renderPill(
                                                    `dir-${d}`,
                                                    d,
                                                    (draft.direction || []).includes(d),
                                                    () => setDraft((prev) => ({ ...prev, direction: toggleArrayValue(prev.direction, d) }))
                                                )
                                            )}
                                        </View>
                                    </>
                                )}
                                {roadWidthOptions.length > 0 && (
                                    <>
                                        <Text style={[styles.subLabel, { color: mutedText, marginTop: 10 }]}>Road Width</Text>
                                        <View style={styles.chipRow}>
                                            {roadWidthOptions.map((rw) =>
                                                renderPill(
                                                    `rw-${rw}`,
                                                    rw,
                                                    (draft.roadWidth || []).includes(rw),
                                                    () => setDraft((prev) => ({ ...prev, roadWidth: toggleArrayValue(prev.roadWidth, rw) }))
                                                )
                                            )}
                                        </View>
                                    </>
                                )}
                                {facingOptions.length > 0 && (
                                    <>
                                        <Text style={[styles.subLabel, { color: mutedText, marginTop: 10 }]}>Facing</Text>
                                        <View style={styles.chipRow}>
                                            {facingOptions.map((f) =>
                                                renderPill(
                                                    `fac-${f}`,
                                                    f,
                                                    (draft.facing || []).includes(f),
                                                    () => setDraft((prev) => ({ ...prev, facing: toggleArrayValue(prev.facing, f) }))
                                                )
                                            )}
                                        </View>
                                    </>
                                )}
                            </View>
                        )}

                        {/* 7. Budget / Valuation */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <View style={styles.sectionHeaderRow}>
                                <Text style={[styles.sectionTitle, { color: mutedText, marginBottom: 0 }]}>BUDGET / VALUATION</Text>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                    {PRICE_UNITS.map((u) =>
                                        renderPill(
                                            `pu-${u}`,
                                            u,
                                            selectedPriceUnit === u,
                                            () => setSelectedPriceUnit(u),
                                            '#2563EB'
                                        )
                                    )}
                                </View>
                            </View>
                            <View style={[styles.row2, { marginTop: 10 }]}>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder={`Min (${selectedPriceUnit})`}
                                    placeholderTextColor={mutedText}
                                    keyboardType="numeric"
                                    value={draft.minPrice || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, minPrice: v }))}
                                />
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder={`Max (${selectedPriceUnit})`}
                                    placeholderTextColor={mutedText}
                                    keyboardType="numeric"
                                    value={draft.maxPrice || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, maxPrice: v }))}
                                />
                            </View>
                            {priceValidationError && <Text style={styles.errorText}>{priceValidationError}</Text>}
                        </View>

                        {/* 8. Feedback, Calling Health, Follow-up & Created Date */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>FEEDBACK, CALLING HEALTH & DATES</Text>

                            {feedbackOutcomeOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText }]}>Latest Feedback Outcome</Text>
                                    <View style={styles.chipRow}>
                                        {feedbackOutcomeOptions.map((fb) =>
                                            renderPill(
                                                `fb-${fb}`,
                                                fb,
                                                (draft.feedbackOutcome || []).includes(fb),
                                                () => setDraft((prev) => ({
                                                    ...prev,
                                                    feedbackOutcome: toggleArrayValue(prev.feedbackOutcome, fb),
                                                    feedbackReason: [],
                                                }))
                                            )
                                        )}
                                    </View>
                                </>
                            )}

                            {feedbackReasonOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText, marginTop: 10 }]}>Specific Reason</Text>
                                    <View style={styles.chipRow}>
                                        {feedbackReasonOptions.map((r) =>
                                            renderPill(
                                                `fbr-${r}`,
                                                r,
                                                (draft.feedbackReason || []).includes(r),
                                                () => setDraft((prev) => ({ ...prev, feedbackReason: toggleArrayValue(prev.feedbackReason, r) }))
                                            )
                                        )}
                                    </View>
                                </>
                            )}

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Calling Health</Text>
                            <View style={styles.chipRow}>
                                {ACTIVITY_HEALTH_OPTIONS.map((opt) =>
                                    renderPill(
                                        opt.val,
                                        opt.label,
                                        (draft.activityFilter || []).includes(opt.val),
                                        () => setDraft((prev) => ({ ...prev, activityFilter: toggleArrayValue(prev.activityFilter, opt.val) }))
                                    )
                                )}
                            </View>

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Follow-up Schedule</Text>
                            <View style={styles.chipRow}>
                                {FOLLOWUP_PRESET_OPTIONS.map((p) =>
                                    renderPill(
                                        `fup-${p.val}`,
                                        p.label,
                                        draft.followUpPreset === p.val,
                                        () => setDraft((prev) => ({
                                            ...prev,
                                            followUpPreset: prev.followUpPreset === p.val ? '' : p.val,
                                            followUpFrom: '',
                                            followUpTo: '',
                                        })),
                                        p.val === 'overdue' ? '#EF4444' : '#2563EB'
                                    )
                                )}
                            </View>
                            <View style={[styles.row2, { marginTop: 8 }]}>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Follow-up From (YYYY-MM-DD)"
                                    placeholderTextColor={mutedText}
                                    value={draft.followUpFrom || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, followUpFrom: v, followUpPreset: '' }))}
                                />
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Follow-up To (YYYY-MM-DD)"
                                    placeholderTextColor={mutedText}
                                    value={draft.followUpTo || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, followUpTo: v, followUpPreset: '' }))}
                                />
                            </View>

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Created Date</Text>
                            <View style={styles.chipRow}>
                                {DATE_PRESET_OPTIONS.map((p) =>
                                    renderPill(
                                        `cd-${p.val}`,
                                        p.label,
                                        draft.datePreset === p.val,
                                        () => applyCreatedPreset(p.val)
                                    )
                                )}
                            </View>
                            <View style={[styles.row2, { marginTop: 8 }]}>
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Created From (YYYY-MM-DD)"
                                    placeholderTextColor={mutedText}
                                    value={draft.createdFrom || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, datePreset: 'custom', createdFrom: v }))}
                                />
                                <TextInput
                                    style={[styles.input, { flex: 1, backgroundColor: inputBg, color: primaryText, borderColor: cardBorder }]}
                                    placeholder="Created To (YYYY-MM-DD)"
                                    placeholderTextColor={mutedText}
                                    value={draft.createdTo || ''}
                                    onChangeText={(v) => setDraft((prev) => ({ ...prev, datePreset: 'custom', createdTo: v }))}
                                />
                            </View>
                        </View>

                        {/* 9. Assignment, Compliance, Media & Rental */}
                        <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                            <Text style={[styles.sectionTitle, { color: mutedText }]}>ASSIGNMENT, COMPLIANCE & MEDIA</Text>

                            <Text style={[styles.subLabel, { color: mutedText }]}>Assigned RM</Text>
                            <TextInput
                                style={[styles.input, { backgroundColor: inputBg, color: primaryText, borderColor: cardBorder, marginBottom: 8 }]}
                                placeholder="Search RM..."
                                placeholderTextColor={mutedText}
                                value={rmSearch}
                                onChangeText={setRmSearch}
                            />
                            <View style={styles.chipRow}>
                                {rmOptions.slice(0, 20).map((u) =>
                                    renderPill(
                                        `rm-${u.value}`,
                                        u.label,
                                        (draft.assignedTo || []).includes(u.value),
                                        () => setDraft((prev) => ({ ...prev, assignedTo: toggleArrayValue(prev.assignedTo, u.value) }))
                                    )
                                )}
                            </View>

                            {teamOptions.length > 0 && (
                                <>
                                    <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Team</Text>
                                    <View style={styles.chipRow}>
                                        {teamOptions.map((t) =>
                                            renderPill(
                                                `tm-${t.value}`,
                                                t.label,
                                                (draft.team || []).includes(t.value),
                                                () => setDraft((prev) => ({ ...prev, team: toggleArrayValue(prev.team, t.value) }))
                                            )
                                        )}
                                    </View>
                                </>
                            )}

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Tags</Text>
                            <View style={styles.chipRow}>
                                {tagOptions.map((tag) =>
                                    renderPill(
                                        `tag-${tag}`,
                                        tag,
                                        (draft.tags || []).includes(tag),
                                        () => setDraft((prev) => ({ ...prev, tags: toggleArrayValue(prev.tags, tag) }))
                                    )
                                )}
                            </View>

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Authority Verification</Text>
                            <View style={styles.chipRow}>
                                {AUTHORITY_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        `auth-${opt.val}`,
                                        opt.label,
                                        (draft.authorityStatus || []).includes(opt.val),
                                        () => setDraft((prev) => ({ ...prev, authorityStatus: toggleArrayValue(prev.authorityStatus, opt.val) })),
                                        '#4F46E5'
                                    )
                                )}
                            </View>

                            <Text style={[styles.subLabel, { color: mutedText, marginTop: 12 }]}>Media & Geo Pin</Text>
                            <View style={styles.chipRow}>
                                {MEDIA_STATUS_OPTIONS.map((opt) =>
                                    renderPill(
                                        `media-${opt.val}`,
                                        opt.label,
                                        (draft.mediaStatus || []).includes(opt.val),
                                        () => setDraft((prev) => ({ ...prev, mediaStatus: toggleArrayValue(prev.mediaStatus, opt.val) }))
                                    )
                                )}
                            </View>

                            <TouchableOpacity
                                onPress={() => setShowRentalSection((prev) => !prev)}
                                style={[styles.collapseHeader, { borderColor: cardBorder, marginTop: 14 }]}
                            >
                                <Text style={{ color: primaryText, fontSize: 13, fontWeight: '700' }}>Rental & Mandate Controls</Text>
                                <Ionicons name={showRentalSection ? 'chevron-up' : 'chevron-down'} size={16} color={mutedText} />
                            </TouchableOpacity>
                            {showRentalSection && (
                                <View style={{ marginTop: 10 }}>
                                    <Text style={[styles.subLabel, { color: mutedText }]}>Rental Board Status</Text>
                                    <View style={styles.chipRow}>
                                        {RENTAL_STATUS_OPTIONS.map((rs) =>
                                            renderPill(
                                                `rs-${rs}`,
                                                rs,
                                                (draft.rentalStatus || []).includes(rs),
                                                () => setDraft((prev) => ({ ...prev, rentalStatus: toggleArrayValue(prev.rentalStatus, rs) })),
                                                '#7C3AED'
                                            )
                                        )}
                                    </View>
                                    <Text style={[styles.subLabel, { color: mutedText, marginTop: 10 }]}>Mandate</Text>
                                    <View style={styles.chipRow}>
                                        {MANDATE_OPTIONS.map((m) =>
                                            renderPill(
                                                `m-${m.label}`,
                                                m.label,
                                                (draft.hasMandate || '') === m.val,
                                                () => setDraft((prev) => ({ ...prev, hasMandate: m.val })),
                                                '#7C3AED'
                                            )
                                        )}
                                    </View>
                                </View>
                            )}
                        </View>
                    </ScrollView>

                    {/* Footer CTA */}
                    <View style={[styles.footer, { backgroundColor: cardBg, borderTopColor: cardBorder }]}>
                        <TouchableOpacity
                            onPress={handleResetPress}
                            style={[styles.footerResetBtn, { borderColor: cardBorder }]}
                        >
                            <Text style={{ color: primaryText, fontWeight: '700', fontSize: 14 }}>Reset All</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={handleApplyPress}
                            disabled={Boolean(sizeValidationError || priceValidationError)}
                            style={[
                                styles.footerApplyBtn,
                                Boolean(sizeValidationError || priceValidationError) && { opacity: 0.5 },
                            ]}
                        >
                            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>
                                {activeDraftCount > 0 ? `Apply Filters (${activeDraftCount})` : 'Show Matching Properties'}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'flex-end' },
    sheet: { height: '90%', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 18,
        paddingVertical: 15,
        gap: 12,
    },
    headerIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontSize: 17, fontWeight: '800' },
    headerSubtitle: { fontSize: 12, fontWeight: '500', marginTop: 2 },
    countBadge: { backgroundColor: '#2563EB', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
    countBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    closeBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    body: { padding: 14, gap: 12, paddingBottom: 32 },
    sectionCard: { borderRadius: 16, borderWidth: 1, padding: 14 },
    sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginBottom: 10 },
    subLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
    chipText: { fontSize: 12, fontWeight: '600' },
    input: {
        height: 42,
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        fontSize: 13,
        fontWeight: '500',
    },
    row2: { flexDirection: 'row', gap: 10 },
    toggleGroup: { flexDirection: 'row', padding: 3, borderRadius: 8, gap: 4 },
    toggleBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
    smallSaveBtn: { backgroundColor: '#2563EB', paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
    collapseHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 10,
        borderWidth: 1,
    },
    errorText: { color: '#EF4444', fontSize: 12, fontWeight: '600', marginTop: 6 },
    footer: {
        flexDirection: 'row',
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 14,
        paddingBottom: Platform.OS === 'ios' ? 24 : 14,
        borderTopWidth: 1,
    },
    footerResetBtn: {
        flex: 0.9,
        height: 46,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    footerApplyBtn: {
        flex: 1.6,
        height: 46,
        borderRadius: 12,
        backgroundColor: '#16A34A',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
