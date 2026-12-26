import React, { useMemo, useState } from 'react';
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActionSheetHeader, actionSheetStyles } from '@/components/ActionSheetPrimitives';
import { useFormTheme } from '@/components/form/FormPrimitives';

export const ADAPTIVE_SWIPE_MIN = 6;
export const ADAPTIVE_DROPDOWN_MIN = 13;

export type AdaptiveOptionLayout = 'auto' | 'wrap' | 'horizontal' | 'dropdown';
export type ResolvedOptionLayout = 'wrap' | 'horizontal' | 'dropdown';

export function resolveAdaptiveOptionMode(
    optionCount: number,
    layout: AdaptiveOptionLayout = 'auto'
): ResolvedOptionLayout {
    if (layout !== 'auto') return layout;
    if (optionCount >= ADAPTIVE_DROPDOWN_MIN) return 'dropdown';
    if (optionCount >= ADAPTIVE_SWIPE_MIN) return 'horizontal';
    return 'wrap';
}

export interface FilterOption {
    value: string;
    label: string;
    sublabel?: string;
    toneColor?: string;
}

export interface BuiltinPreset<T> {
    id: string;
    label: string;
    icon?: string;
    filters: Partial<T>;
}

export interface SavedCustomView<T> {
    id: string;
    label: string;
    filters: T;
}

interface FilterModalShellProps<T> {
    visible: boolean;
    title: string;
    subtitle?: string;
    activeCount: number;
    builtinPresets?: BuiltinPreset<T>[];
    savedViews?: SavedCustomView<T>[];
    activePresetId?: string;
    onSelectPreset?: (preset: BuiltinPreset<T> | SavedCustomView<T>) => void;
    onSaveCustomView?: (name: string) => void;
    onDeleteCustomView?: (id: string) => void;
    onReset: () => void;
    onApply: () => void;
    onClose: () => void;
    children: React.ReactNode;
}

export function FilterModalShell<T>({
    visible,
    title,
    subtitle = 'Refine records with live server filters',
    activeCount,
    builtinPresets = [],
    savedViews = [],
    activePresetId,
    onSelectPreset,
    onSaveCustomView,
    onDeleteCustomView,
    onReset,
    onApply,
    onClose,
    children,
}: FilterModalShellProps<T>) {
    const ft = useFormTheme();
    const [showSaveInput, setShowSaveInput] = useState(false);
    const [viewName, setViewName] = useState('');

    const handleSave = () => {
        const clean = viewName.trim();
        if (!clean || !onSaveCustomView) return;
        onSaveCustomView(clean);
        setViewName('');
        setShowSaveInput(false);
    };

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={actionSheetStyles.modalOverlay}
            >
                <View
                    style={[
                        styles.sheet,
                        { backgroundColor: ft.pageBg, borderColor: ft.cardBorder },
                    ]}
                >
                    <ActionSheetHeader
                        title={title}
                        subtitle={activeCount > 0 ? `${activeCount} active filter${activeCount > 1 ? 's' : ''}` : subtitle}
                        accentColor={ft.accentBlueSolid}
                        icon="options-outline"
                        onClose={onClose}
                        accessibilityLabel="Close filters"
                    />

                    {(builtinPresets.length > 0 || savedViews.length > 0 || onSaveCustomView) && (
                        <View style={[styles.presetStripWrap, { borderBottomColor: ft.cardBorder, backgroundColor: ft.cardBg }]}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetStrip}>
                                {builtinPresets.map((p) => {
                                    const active = activePresetId === p.id;
                                    return (
                                        <TouchableOpacity
                                            key={p.id}
                                            onPress={() => onSelectPreset?.(p)}
                                            style={[
                                                styles.presetPill,
                                                { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg },
                                                active && { borderColor: ft.accentBlue, backgroundColor: ft.accentSoft },
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.presetPillText,
                                                    { color: ft.secondaryText },
                                                    active && { color: ft.accentBlue, fontWeight: '800' },
                                                ]}
                                            >
                                                {p.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}

                                {savedViews.map((sv) => {
                                    const active = activePresetId === sv.id;
                                    return (
                                        <View
                                            key={sv.id}
                                            style={[
                                                styles.presetPill,
                                                { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, flexDirection: 'row', alignItems: 'center', gap: 5 },
                                                active && { borderColor: ft.accentBlue, backgroundColor: ft.accentSoft },
                                            ]}
                                        >
                                            <TouchableOpacity onPress={() => onSelectPreset?.(sv)}>
                                                <Text
                                                    style={[
                                                        styles.presetPillText,
                                                        { color: ft.secondaryText },
                                                        active && { color: ft.accentBlue, fontWeight: '800' },
                                                    ]}
                                                >
                                                    ★ {sv.label}
                                                </Text>
                                            </TouchableOpacity>
                                            {onDeleteCustomView ? (
                                                <TouchableOpacity onPress={() => onDeleteCustomView(sv.id)}>
                                                    <Ionicons name="close-circle" size={14} color={ft.mutedText} />
                                                </TouchableOpacity>
                                            ) : null}
                                        </View>
                                    );
                                })}

                                {onSaveCustomView && activeCount > 0 ? (
                                    <TouchableOpacity
                                        onPress={() => setShowSaveInput((v) => !v)}
                                        style={[styles.presetPill, { borderColor: ft.accentBlue, borderStyle: 'dashed' }]}
                                    >
                                        <Text style={[styles.presetPillText, { color: ft.accentBlue, fontWeight: '700' }]}>
                                            + Save View
                                        </Text>
                                    </TouchableOpacity>
                                ) : null}
                            </ScrollView>

                            {showSaveInput && (
                                <View style={styles.saveViewRow}>
                                    <TextInput
                                        value={viewName}
                                        onChangeText={setViewName}
                                        placeholder="Saved view name..."
                                        placeholderTextColor={ft.mutedText}
                                        style={[
                                            styles.saveViewInput,
                                            { color: ft.primaryText, borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg },
                                        ]}
                                    />
                                    <TouchableOpacity
                                        onPress={handleSave}
                                        style={[styles.saveViewBtn, { backgroundColor: ft.accentBlueSolid }]}
                                    >
                                        <Text style={styles.saveViewBtnText}>Save</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    )}

                    <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
                        {children}
                    </ScrollView>

                    <View style={[styles.footer, { borderTopColor: ft.cardBorder, backgroundColor: ft.cardBg }]}>
                        <TouchableOpacity
                            style={[styles.resetBtn, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                            onPress={onReset}
                        >
                            <Text style={[styles.resetBtnText, { color: ft.secondaryText }]}>Reset</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.applyBtn, { backgroundColor: ft.accentBlueSolid }]}
                            onPress={onApply}
                        >
                            <Text style={styles.applyBtnText}>
                                {activeCount > 0 ? `Apply Filters (${activeCount})` : 'Apply Filters'}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

interface FilterSectionProps {
    title: string;
    icon?: keyof typeof Ionicons.glyphMap;
    count?: number;
    collapsible?: boolean;
    defaultExpanded?: boolean;
    children: React.ReactNode;
}

export function FilterSection({
    title,
    icon = 'funnel-outline',
    count = 0,
    collapsible = false,
    defaultExpanded = true,
    children,
}: FilterSectionProps) {
    const ft = useFormTheme();
    const [expanded, setExpanded] = useState(defaultExpanded);

    return (
        <View style={[styles.sectionCard, { backgroundColor: ft.cardBg, borderColor: ft.cardBorder }]}>
            <TouchableOpacity
                activeOpacity={collapsible ? 0.7 : 1}
                onPress={() => collapsible && setExpanded((prev) => !prev)}
                style={styles.sectionHeader}
            >
                <View style={styles.sectionTitleGroup}>
                    <View style={[styles.sectionIconBadge, { backgroundColor: ft.accentSoft }]}>
                        <Ionicons name={icon} size={14} color={ft.accentBlue} />
                    </View>
                    <Text style={[styles.sectionTitle, { color: ft.primaryText }]}>{title}</Text>
                    {count > 0 && (
                        <View style={[styles.countBadge, { backgroundColor: ft.accentBlueSolid }]}>
                            <Text style={styles.countBadgeText}>{count}</Text>
                        </View>
                    )}
                </View>
                {collapsible ? (
                    <Ionicons
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={ft.mutedText}
                    />
                ) : null}
            </TouchableOpacity>
            {expanded ? <View style={styles.sectionBody}>{children}</View> : null}
        </View>
    );
}

interface FilterChipGroupProps {
    label?: string;
    options: FilterOption[];
    selected: string | string[];
    multi?: boolean;
    layout?: AdaptiveOptionLayout;
    placeholder?: string;
    emptyText?: string;
    toneColor?: string;
    onChange: (next: any) => void;
    testID?: string;
}

export function FilterChipGroup({
    label,
    options,
    selected,
    multi = true,
    layout = 'auto',
    placeholder,
    emptyText = 'No matching options',
    toneColor,
    onChange,
    testID,
}: FilterChipGroupProps) {
    const ft = useFormTheme();
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [query, setQuery] = useState('');

    const selectedArr = useMemo(
        () => (Array.isArray(selected) ? selected : selected ? [selected] : []),
        [selected]
    );

    const mode = resolveAdaptiveOptionMode(options?.length || 0, layout);

    const filteredOptions = useMemo(() => {
        if (mode !== 'dropdown') return options || [];
        const q = query.trim().toLowerCase();
        if (!q) return options || [];
        return (options || []).filter(
            (o) =>
                o.label.toLowerCase().includes(q) ||
                (o.sublabel && o.sublabel.toLowerCase().includes(q))
        );
    }, [mode, options, query]);

    const selectedOptions = useMemo(
        () => (options || []).filter((o) => selectedArr.includes(o.value)),
        [options, selectedArr]
    );

    if (!options || options.length === 0) return null;

    const handlePress = (val: string) => {
        if (multi) {
            const exists = selectedArr.includes(val);
            onChange(exists ? selectedArr.filter((v) => v !== val) : [...selectedArr, val]);
        } else {
            onChange(selected === val ? '' : val);
            if (mode === 'dropdown') {
                setDropdownOpen(false);
            }
        }
    };

    const renderChip = (opt: FilterOption, keyPrefix = '') => {
        const isSelected = selectedArr.includes(opt.value);
        const activeColor = opt.toneColor || toneColor || ft.accentBlue;
        return (
            <TouchableOpacity
                key={`${keyPrefix}${opt.value}`}
                onPress={() => handlePress(opt.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={[
                    styles.chip,
                    { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg },
                    isSelected && {
                        borderColor: activeColor,
                        backgroundColor: opt.toneColor || toneColor ? `${activeColor}18` : ft.accentSoft,
                    },
                ]}
            >
                <Text
                    style={[
                        styles.chipText,
                        { color: ft.secondaryText },
                        isSelected && { color: activeColor, fontWeight: '700' },
                    ]}
                    numberOfLines={1}
                >
                    {opt.label}
                </Text>
            </TouchableOpacity>
        );
    };

    if (mode === 'dropdown') {
        const triggerPlaceholder = placeholder || `Select from ${options.length} options...`;
        const clearAll = () => onChange(multi ? [] : '');
        return (
            <View style={styles.fieldBlock} testID={testID}>
                {label ? (
                    <View style={styles.fieldLabelRow}>
                        <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>{label}</Text>
                        <Text style={[styles.fieldMetaBadge, { color: ft.mutedText, backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                            {options.length} options
                        </Text>
                    </View>
                ) : null}
                <TouchableOpacity
                    onPress={() => setDropdownOpen((e) => !e)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: dropdownOpen }}
                    style={[styles.selectorTrigger, { borderColor: selectedArr.length > 0 ? ft.accentBlue : ft.cardBorder, backgroundColor: ft.subBoxBg }]}
                >
                    <Text
                        style={[styles.selectorTriggerText, { color: selectedArr.length > 0 ? ft.primaryText : ft.mutedText }]}
                        numberOfLines={1}
                    >
                        {selectedArr.length > 0
                            ? `${selectedArr.length} selected (${selectedOptions.map((o) => o.label).slice(0, 2).join(', ')}${selectedOptions.length > 2 ? '...' : ''})`
                            : triggerPlaceholder}
                    </Text>
                    {selectedArr.length > 0 && (
                        <TouchableOpacity onPress={clearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: ft.accentBlue }}>Clear</Text>
                        </TouchableOpacity>
                    )}
                    <Ionicons name={dropdownOpen ? 'chevron-up' : 'chevron-down'} size={16} color={ft.mutedText} />
                </TouchableOpacity>

                {selectedOptions.length > 0 && !dropdownOpen && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChipStrip}>
                        {selectedOptions.map((opt) => (
                            <TouchableOpacity
                                key={`sel-${opt.value}`}
                                onPress={() => handlePress(opt.value)}
                                style={[styles.chip, { borderColor: ft.accentBlue, backgroundColor: ft.accentSoft, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                            >
                                <Text style={[styles.chipText, { color: ft.accentBlue, fontWeight: '700' }]} numberOfLines={1}>
                                    {opt.label}
                                </Text>
                                <Ionicons name="close" size={12} color={ft.accentBlue} />
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                )}

                {dropdownOpen && (
                    <View style={[styles.dropdownBox, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg }]}>
                        <View style={[styles.dropdownSearchRow, { borderBottomColor: ft.cardBorder }]}>
                            <Ionicons name="search-outline" size={15} color={ft.mutedText} />
                            <TextInput
                                value={query}
                                onChangeText={setQuery}
                                placeholder={placeholder || 'Search options...'}
                                placeholderTextColor={ft.mutedText}
                                style={[styles.dropdownSearchInput, { color: ft.primaryText }]}
                            />
                            {query ? (
                                <TouchableOpacity onPress={() => setQuery('')}>
                                    <Ionicons name="close-circle" size={15} color={ft.mutedText} />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                        <ScrollView style={{ maxHeight: 210 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                            {filteredOptions.length === 0 ? (
                                <Text style={{ padding: 12, fontSize: 12, color: ft.mutedText, textAlign: 'center' }}>
                                    {emptyText}
                                </Text>
                            ) : (
                                filteredOptions.map((opt) => {
                                    const isSelected = selectedArr.includes(opt.value);
                                    const activeColor = opt.toneColor || toneColor || ft.accentBlue;
                                    return (
                                        <TouchableOpacity
                                            key={opt.value}
                                            onPress={() => handlePress(opt.value)}
                                            style={[styles.dropdownRow, { borderBottomColor: ft.cardBorder }]}
                                        >
                                            <Ionicons
                                                name={
                                                    multi
                                                        ? (isSelected ? 'checkbox' : 'square-outline')
                                                        : (isSelected ? 'radio-button-on' : 'radio-button-off')
                                                }
                                                size={18}
                                                color={isSelected ? activeColor : ft.mutedText}
                                            />
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.dropdownLabel, { color: ft.primaryText }]} numberOfLines={1}>
                                                    {opt.label}
                                                </Text>
                                                {opt.sublabel ? (
                                                    <Text style={{ fontSize: 10.5, color: ft.mutedText }} numberOfLines={1}>
                                                        {opt.sublabel}
                                                    </Text>
                                                ) : null}
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </ScrollView>
                    </View>
                )}
            </View>
        );
    }

    if (mode === 'horizontal') {
        return (
            <View style={styles.fieldBlock} testID={testID}>
                {label ? (
                    <View style={styles.fieldLabelRow}>
                        <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>{label}</Text>
                        <Text style={[styles.fieldMetaBadge, { color: ft.mutedText, backgroundColor: ft.subBoxBg, borderColor: ft.cardBorder }]}>
                            {options.length} · Swipe →
                        </Text>
                    </View>
                ) : null}
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalChipStrip}
                >
                    {options.map((opt) => renderChip(opt))}
                </ScrollView>
            </View>
        );
    }

    return (
        <View style={styles.fieldBlock} testID={testID}>
            {label ? <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>{label}</Text> : null}
            <View style={styles.chipGrid}>
                {options.map((opt) => renderChip(opt))}
            </View>
        </View>
    );
}

interface FilterSearchableMultiSelectProps {
    label: string;
    options: FilterOption[];
    selected: string[];
    onChange: (next: string[]) => void;
    placeholder?: string;
    emptyText?: string;
    maxPreviewChips?: number;
}

export function FilterSearchableMultiSelect({
    label,
    options,
    selected,
    onChange,
    placeholder = 'Search options...',
    emptyText = 'No options available',
    maxPreviewChips = ADAPTIVE_DROPDOWN_MIN - 1,
}: FilterSearchableMultiSelectProps) {
    const forcedLayout: AdaptiveOptionLayout =
        options.length > maxPreviewChips ? 'dropdown' : 'auto';
    return (
        <FilterChipGroup
            label={label}
            options={options}
            selected={selected}
            multi
            layout={forcedLayout}
            placeholder={placeholder}
            emptyText={emptyText}
            onChange={onChange}
        />
    );
}

interface FilterRangeRowProps {
    label: string;
    minValue: string;
    maxValue: string;
    onMinChange: (v: string) => void;
    onMaxChange: (v: string) => void;
    minPlaceholder?: string;
    maxPlaceholder?: string;
    unitOptions?: FilterOption[];
    selectedUnit?: string;
    onUnitChange?: (unit: string) => void;
}

export function FilterRangeRow({
    label,
    minValue,
    maxValue,
    onMinChange,
    onMaxChange,
    minPlaceholder = 'Min',
    maxPlaceholder = 'Max',
    unitOptions,
    selectedUnit,
    onUnitChange,
}: FilterRangeRowProps) {
    const ft = useFormTheme();
    return (
        <View style={styles.fieldBlock}>
            <Text style={[styles.fieldLabel, { color: ft.secondaryText }]}>{label}</Text>
            <View style={styles.rangeRow}>
                <TextInput
                    value={minValue}
                    onChangeText={onMinChange}
                    placeholder={minPlaceholder}
                    placeholderTextColor={ft.mutedText}
                    keyboardType="numeric"
                    style={[styles.rangeInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText }]}
                />
                <Text style={{ color: ft.mutedText, fontSize: 12, fontWeight: '700' }}>to</Text>
                <TextInput
                    value={maxValue}
                    onChangeText={onMaxChange}
                    placeholder={maxPlaceholder}
                    placeholderTextColor={ft.mutedText}
                    keyboardType="numeric"
                    style={[styles.rangeInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText }]}
                />
            </View>
            {unitOptions && unitOptions.length > 0 && onUnitChange ? (
                <View style={[styles.chipGrid, { marginTop: 8 }]}>
                    {unitOptions.map((u) => {
                        const active = selectedUnit === u.value;
                        return (
                            <TouchableOpacity
                                key={u.value}
                                onPress={() => onUnitChange(u.value)}
                                style={[
                                    styles.unitPill,
                                    { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg },
                                    active && { borderColor: ft.accentBlue, backgroundColor: ft.accentSoft },
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.unitPillText,
                                        { color: ft.secondaryText },
                                        active && { color: ft.accentBlue, fontWeight: '800' },
                                    ]}
                                >
                                    {u.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            ) : null}
        </View>
    );
}

interface FilterDateSectionProps {
    label?: string;
    presets: FilterOption[];
    datePreset: string;
    dateFrom: string;
    dateTo: string;
    onSelectPreset: (preset: string) => void;
    onFromChange: (val: string) => void;
    onToChange: (val: string) => void;
}

export function FilterDateSection({
    label = 'Created Date Range',
    presets,
    datePreset,
    dateFrom,
    dateTo,
    onSelectPreset,
    onFromChange,
    onToChange,
}: FilterDateSectionProps) {
    const ft = useFormTheme();
    return (
        <View style={styles.fieldBlock}>
            <FilterChipGroup
                label={label}
                options={presets}
                selected={datePreset}
                multi={false}
                onChange={onSelectPreset}
            />
            <View style={[styles.rangeRow, { marginTop: 4 }]}>
                <TextInput
                    value={dateFrom}
                    onChangeText={onFromChange}
                    placeholder="From YYYY-MM-DD"
                    placeholderTextColor={ft.mutedText}
                    style={[styles.rangeInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText, fontSize: 13 }]}
                />
                <Text style={{ color: ft.mutedText, fontSize: 12, fontWeight: '700' }}>to</Text>
                <TextInput
                    value={dateTo}
                    onChangeText={onToChange}
                    placeholder="To YYYY-MM-DD"
                    placeholderTextColor={ft.mutedText}
                    style={[styles.rangeInput, { borderColor: ft.cardBorder, backgroundColor: ft.subBoxBg, color: ft.primaryText, fontSize: 13 }]}
                />
            </View>
        </View>
    );
}

export interface ActiveFilterChipItem {
    key: string;
    label: string;
    onRemove: () => void;
}

export function ActiveFilterChipsBar({
    chips,
    onClearAll,
}: {
    chips: ActiveFilterChipItem[];
    onClearAll: () => void;
}) {
    const ft = useFormTheme();
    if (!chips || chips.length === 0) return null;

    return (
        <View style={styles.activeBarWrap}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.activeBarContent}>
                {chips.map((c) => (
                    <TouchableOpacity
                        key={c.key}
                        onPress={c.onRemove}
                        style={[styles.activeChip, { backgroundColor: ft.accentSoft, borderColor: ft.accentBlue }]}
                    >
                        <Text style={[styles.activeChipText, { color: ft.accentBlue }]} numberOfLines={1}>
                            {c.label}
                        </Text>
                        <Ionicons name="close" size={13} color={ft.accentBlue} />
                    </TouchableOpacity>
                ))}
                <TouchableOpacity
                    onPress={onClearAll}
                    style={[styles.clearAllChip, { borderColor: '#EF444450', backgroundColor: '#EF444412' }]}
                >
                    <Text style={styles.clearAllText}>Clear All</Text>
                </TouchableOpacity>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    sheet: {
        width: '100%',
        height: '92%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderWidth: 1,
        overflow: 'hidden',
    },
    presetStripWrap: {
        borderBottomWidth: 1,
        paddingVertical: 10,
    },
    presetStrip: {
        paddingHorizontal: 14,
        gap: 8,
        alignItems: 'center',
    },
    presetPill: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 999,
        borderWidth: 1,
    },
    presetPillText: {
        fontSize: 12,
        fontWeight: '600',
    },
    saveViewRow: {
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 14,
        paddingTop: 10,
    },
    saveViewInput: {
        flex: 1,
        height: 38,
        borderRadius: 10,
        borderWidth: 1,
        paddingHorizontal: 12,
        fontSize: 13,
    },
    saveViewBtn: {
        paddingHorizontal: 14,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
    },
    saveViewBtnText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '800',
    },
    scroll: {
        flex: 1,
    },
    scrollContent: {
        padding: 14,
        paddingBottom: 32,
        gap: 12,
    },
    sectionCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    sectionTitleGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    sectionIconBadge: {
        width: 26,
        height: 26,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sectionTitle: {
        fontSize: 14,
        fontWeight: '800',
    },
    countBadge: {
        minWidth: 20,
        height: 20,
        borderRadius: 10,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    countBadgeText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '800',
    },
    sectionBody: {
        marginTop: 12,
        gap: 12,
    },
    fieldBlock: {
        gap: 7,
    },
    fieldLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    fieldLabel: {
        fontSize: 11.5,
        fontWeight: '800',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    fieldMetaBadge: {
        fontSize: 10,
        fontWeight: '700',
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
        borderWidth: 1,
        overflow: 'hidden',
    },
    chipGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 7,
    },
    horizontalChipStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 2,
        paddingRight: 8,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 999,
        borderWidth: 1,
    },
    chipText: {
        fontSize: 12.5,
        fontWeight: '600',
    },
    selectorTrigger: {
        height: 42,
        borderRadius: 11,
        borderWidth: 1,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    selectorTriggerText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
    },
    dropdownBox: {
        borderRadius: 12,
        borderWidth: 1,
        overflow: 'hidden',
        marginTop: 4,
    },
    dropdownSearchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 10,
        height: 40,
        borderBottomWidth: 1,
    },
    dropdownSearchInput: {
        flex: 1,
        fontSize: 13,
    },
    dropdownRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderBottomWidth: 1,
    },
    dropdownLabel: {
        fontSize: 13,
        fontWeight: '600',
    },
    rangeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    rangeInput: {
        flex: 1,
        height: 42,
        borderRadius: 11,
        borderWidth: 1,
        paddingHorizontal: 12,
        fontSize: 14,
        fontWeight: '600',
    },
    unitPill: {
        paddingHorizontal: 11,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    unitPillText: {
        fontSize: 12,
        fontWeight: '600',
    },
    footer: {
        flexDirection: 'row',
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 14,
        paddingBottom: Platform.OS === 'ios' ? 28 : 14,
        borderTopWidth: 1,
    },
    resetBtn: {
        flex: 1,
        height: 48,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    resetBtnText: {
        fontSize: 14,
        fontWeight: '800',
    },
    applyBtn: {
        flex: 2,
        height: 48,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    applyBtnText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '800',
    },
    activeBarWrap: {
        marginTop: 4,
        marginBottom: 4,
    },
    activeBarContent: {
        paddingHorizontal: 14,
        paddingVertical: 4,
        gap: 7,
        alignItems: 'center',
    },
    activeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        maxWidth: 210,
    },
    activeChipText: {
        fontSize: 11.5,
        fontWeight: '700',
    },
    clearAllChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
    },
    clearAllText: {
        color: '#EF4444',
        fontSize: 11.5,
        fontWeight: '800',
    },
});
