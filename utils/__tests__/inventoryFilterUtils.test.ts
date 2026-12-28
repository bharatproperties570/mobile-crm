import {
    BUILT_IN_INVENTORY_PRESETS,
    INVENTORY_SORT_OPTIONS,
    buildInventoryFilterParams,
    countActiveInventoryFilters,
    formatInventoryFilterChipValue,
    getIstPresetDateRange,
    inferInventoryStatsCategoryFromStatus,
    sanitizeInventoryFilters,
    sortBuiltupOptions,
    sortFacingOptions,
    validateRangeInputs,
} from '../inventoryFilterUtils';

describe('Web CRM Aligned Inventory Filter Utilities', () => {
    it('sanitizes technical keys, orphan units, and computes accurate active filter counts', () => {
        const cleaned = sanitizeInventoryFilters({
            status: ['Active', '  '],
            intent: ['For Sale'],
            minSize: '',
            maxSize: '',
            sizeUnit: 'Sq.Yd.',
            minPrice: '50',
            priceUnit: 'Lac',
            location: '',
            locationLat: '30.1',
            range: 'Within 2 km',
            feedbackReason: ['Too High'],
            sizeMode: 'type',
            locationCoords: 'ignored',
        } as any);

        expect(cleaned).toEqual({
            status: ['Active'],
            intent: ['For Sale'],
            minPrice: '50',
            priceUnit: 'Lac',
        });
        // Technical keys like priceUnit must not inflate active badge count
        expect(countActiveInventoryFilters(cleaned)).toBe(3);

        const params = buildInventoryFilterParams(cleaned);
        expect(params).toEqual({
            status: 'Active',
            intent: 'For Sale',
            minPrice: '50',
            priceUnit: 'Lac',
        });
    });

    it('infers bi-directional Active / InActive hero status category cleanly', () => {
        expect(inferInventoryStatsCategoryFromStatus(['Active', 'Available'])).toBe('Active');
        expect(inferInventoryStatsCategoryFromStatus(['Sold Out', 'Inactive'])).toBe('InActive');
        expect(inferInventoryStatsCategoryFromStatus(['Active', 'Sold Out'])).toBe('');
        expect(inferInventoryStatsCategoryFromStatus([])).toBe('');
    });

    it('validates min > max ranges and formats chips with units and user/team labels', () => {
        expect(validateRangeInputs('500', '200', false)).toContain('Min size');
        expect(validateRangeInputs('2', '1', true)).toContain('Min budget');
        expect(validateRangeInputs('100', '300', false)).toBeNull();

        expect(
            formatInventoryFilterChipValue('minPrice', '75', { filters: { priceUnit: 'Lac' } })
        ).toBe('75 Lac');
        expect(
            formatInventoryFilterChipValue('minSize', '250', { filters: { sizeUnit: 'Sq.Yd.' } })
        ).toBe('250 Sq.Yd.');
        expect(
            formatInventoryFilterChipValue('assignedTo', ['unassigned', 'u1'], {
                users: [{ _id: 'u1', fullName: 'Suraj Kumar' }],
            })
        ).toBe('Unassigned, Suraj Kumar');
    });

    it('prioritizes facing & structural built-up options and exposes all 7 Web CRM sort options', () => {
        expect(sortFacingOptions(['West', 'Park Facing', 'Corner', 'North']).slice(0, 2)).toEqual([
            'Park Facing',
            'Corner',
        ]);
        const builtup = sortBuiltupOptions(['Store', 'Vacant', 'Single Storey', 'Kitchen']);
        expect(builtup.slice(0, 2)).toEqual(['Single Storey', 'Vacant']);
        expect(builtup.slice(2)).toEqual(['Kitchen', 'Store']);
        expect(BUILT_IN_INVENTORY_PRESETS).toHaveLength(5);
        expect(INVENTORY_SORT_OPTIONS).toHaveLength(7);

        const today = getIstPresetDateRange('today');
        expect(today.from).toBe(today.to);
        expect(today.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});
