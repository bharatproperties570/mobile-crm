import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActiveFilterChipItem, FilterOption, SavedCustomView } from '@/components/filter/EnterpriseFilterPrimitives';

const UNIT_ONLY_KEYS = new Set(['sizeUnit', 'priceUnit']);

export function buildGenericFilterChips<T extends Record<string, any>>(
    filters: T,
    emptyFilters: T,
    labels: Partial<Record<keyof T, string>>,
    onRemoveKey: (key: keyof T) => void,
    formatValue?: (key: keyof T, val: any) => string
): ActiveFilterChipItem[] {
    const chips: ActiveFilterChipItem[] = [];
    for (const key of Object.keys(filters) as Array<keyof T>) {
        if (UNIT_ONLY_KEYS.has(String(key))) continue;
        const val = filters[key];
        if (val === undefined || val === null || val === '' || val === false) continue;
        if (Array.isArray(val) && val.length === 0) continue;

        const fieldLabel = labels[key] || String(key);
        let displayVal = '';
        if (formatValue) {
            displayVal = formatValue(key, val);
        }
        if (!displayVal) {
            if (typeof val === 'boolean') displayVal = 'Yes';
            else if (Array.isArray(val)) {
                displayVal = val.length <= 2 ? val.join(', ') : `${val.slice(0, 2).join(', ')} +${val.length - 2}`;
            } else {
                displayVal = String(val);
            }
        }
        chips.push({
            key: String(key),
            label: `${fieldLabel}: ${displayVal}`,
            onRemove: () => onRemoveKey(key),
        });
    }
    void emptyFilters;
    return chips;
}

const HEX_OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export function toLookupOptions(
    rawList: any[] = [],
    options: { valueField?: 'id' | 'label'; fallbackLabels?: string[] } = {}
): FilterOption[] {
    const { valueField = 'label', fallbackLabels = [] } = options;
    const seen = new Set<string>();
    const out: FilterOption[] = [];

    const addOption = (value: string, label: string) => {
        const cleanVal = String(value || '').trim();
        const cleanLabel = String(label || '').trim();
        if (!cleanVal || !cleanLabel) return;
        const dedupKey = cleanVal.toLowerCase();
        if (seen.has(dedupKey)) return;
        seen.add(dedupKey);
        out.push({ value: cleanVal, label: cleanLabel });
    };

    if (Array.isArray(rawList)) {
        for (const item of rawList) {
            if (!item) continue;
            if (typeof item === 'string') {
                if (!HEX_OBJECT_ID_RE.test(item.trim())) {
                    addOption(item, item);
                }
                continue;
            }
            const label = String(item.lookup_value || item.name || item.label || '').trim();
            const id = String(item._id || item.id || '').trim();
            if (!label || HEX_OBJECT_ID_RE.test(label)) continue;
            const val = valueField === 'id' ? (id || label) : label;
            addOption(val, label);
        }
    }

    if (out.length === 0 && Array.isArray(fallbackLabels)) {
        for (const lbl of fallbackLabels) {
            addOption(lbl, lbl);
        }
    }

    return out;
}

export function filterCascadingLookups(
    childList: any[] = [],
    selectedParents: string[] = []
): any[] {
    if (!Array.isArray(childList)) return [];
    if (!Array.isArray(selectedParents) || selectedParents.length === 0) return childList;
    const normalized = new Set(selectedParents.map((p) => String(p).trim().toLowerCase()));
    const filtered = childList.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        const pVal = String(item.parent_lookup_value || '').trim().toLowerCase();
        const pId = String(item.parent_lookup_id?._id || item.parent_lookup_id || '').trim().toLowerCase();
        return (pVal && normalized.has(pVal)) || (pId && normalized.has(pId));
    });
    return filtered.length > 0 ? filtered : childList;
}

export function toUserOptions(users: any[] = []): FilterOption[] {
    const seen = new Set<string>();
    const out: FilterOption[] = [];
    if (!Array.isArray(users)) return out;
    for (const u of users) {
        if (!u) continue;
        const id = String(u._id || u.id || '').trim();
        const label = String(u.fullName || u.name || u.email || '').trim();
        if (!id || !label || seen.has(id)) continue;
        seen.add(id);
        out.push({ value: id, label, sublabel: u.email && u.email !== label ? u.email : undefined });
    }
    return out;
}

export function toTeamOptions(teams: any[] = []): FilterOption[] {
    const seen = new Set<string>();
    const out: FilterOption[] = [];
    if (!Array.isArray(teams)) return out;
    for (const t of teams) {
        if (!t) continue;
        const id = String(t._id || t.id || '').trim();
        const label = String(t.name || t.title || '').trim();
        if (!id || !label || seen.has(id)) continue;
        seen.add(id);
        out.push({ value: id, label });
    }
    return out;
}

export function toProjectNameOptions(projects: any[] = []): FilterOption[] {
    const seen = new Set<string>();
    const out: FilterOption[] = [];
    if (!Array.isArray(projects)) return out;
    for (const p of projects) {
        if (!p) continue;
        const name = String(p.name || p.projectName || '').trim();
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push({ value: name, label: name });
    }
    return out;
}

export function useSavedFilterViews<T>(
    storageKey: string,
    sanitize: (raw: Partial<T>) => T
) {
    const [savedViews, setSavedViews] = useState<SavedCustomView<T>[]>([]);

    useEffect(() => {
        let mounted = true;
        AsyncStorage.getItem(storageKey)
            .then((raw) => {
                if (!mounted || !raw) return;
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    setSavedViews(
                        parsed.map((v: any) => ({
                            id: String(v.id || Date.now()),
                            label: String(v.label || 'Saved View'),
                            filters: sanitize(v.filters || {}),
                        }))
                    );
                }
            })
            .catch(() => {});
        return () => {
            mounted = false;
        };
    }, [storageKey, sanitize]);

    const saveView = useCallback(
        (name: string, filters: T) => {
            const entry: SavedCustomView<T> = {
                id: `custom_${Date.now()}`,
                label: name.trim(),
                filters: sanitize(filters),
            };
            setSavedViews((prev) => {
                const next = [entry, ...prev].slice(0, 12);
                AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => {});
                return next;
            });
            return entry.id;
        },
        [storageKey, sanitize]
    );

    const deleteView = useCallback(
        (id: string) => {
            setSavedViews((prev) => {
                const next = prev.filter((v) => v.id !== id);
                AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => {});
                return next;
            });
        },
        [storageKey]
    );

    return { savedViews, saveView, deleteView };
}
