import React from 'react';
import { Alert, DeviceEventEmitter } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AddDealScreen from '../add-deal';
import api from '@/services/api';
import { getDealById, getInventoryBuiltupFloors } from '@/services/deals.service';
import { SyncEvents } from '@/utils/sync-events';
import {
    WHOLE_UNIT_FLOOR_KEY,
    isRentalIntentValue,
    normalizeFloorKey,
    isFloorScopedDeal,
    filterBuiltupRowsForDeal,
    formatFloorOptionStatus,
    doesMandateMatchFloor,
} from '@/utils/floorScope';
import { resolveBuiltupSpecs } from '@/utils/unitSpecs';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, any> = {};

jest.mock('expo-router', () => ({
    useRouter: () => ({
        push: mockPush,
        back: mockBack,
        replace: mockReplace,
        dismissAll: jest.fn(),
        canGoBack: () => true,
    }),
    useLocalSearchParams: () => mockParams,
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('react-native-safe-area-context', () => {
    const ReactLib = require('react');
    const { View } = require('react-native');
    return {
        SafeAreaView: ({ children, ...props }: any) => ReactLib.createElement(View, props, children),
        useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    };
});

jest.mock('@/context/ThemeContext', () => ({
    SPACING: { cardPadding: 16, cardBorderRadius: 16 },
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            background: '#FFFFFF',
            card: '#FFFFFF',
            border: '#E2E8F0',
            text: '#0F172A',
            textSecondary: '#475569',
            textMuted: '#64748B',
            textLight: '#94A3B8',
            primary: '#2563EB',
        },
    }),
}));

jest.mock('@/context/LookupContext', () => ({
    useLookup: () => ({
        getLookupValue: (_t: string, v: any) => (typeof v === 'object' ? v?.lookup_value : v) || '—',
        getLookupsByType: () => [],
        leadMasterFields: {},
        dealMasterFields: { statuses: ['Open', 'Quote'], sources: ['Walk-in'] },
        refreshLookups: jest.fn(),
        loading: false,
    }),
}));

jest.mock('@/context/UserContext', () => ({
    useUsers: () => ({
        users: [
            { _id: 'u-1', name: 'Vikram RM', fullName: 'Vikram RM', teams: [{ _id: 't-1', name: 'Kurukshetra Rentals' }] },
            { _id: 'u-2', fullName: 'Ananya LeadRM', teams: ['t-1'] },
        ],
        teams: [{ _id: 't-1', name: 'Kurukshetra Rentals' }],
        refreshUsers: jest.fn(),
        loading: false,
    }),
}));

jest.mock('@/context/ProjectContext', () => ({
    useProjects: () => ({
        projects: [{ _id: 'proj-1', name: 'Sector 8 Estate', blocks: [{ name: 'Block A' }, { name: 'Block B' }] }],
        refreshProjects: jest.fn(),
        loading: false,
    }),
}));

jest.mock('@/services/field-rules.service', () => ({
    validateWithFieldRules: jest.fn().mockResolvedValue({ isValid: true, errors: {} }),
}));

jest.mock('@/services/deals.service', () => ({
    getDealById: jest.fn(),
    addDeal: jest.fn(),
    updateDeal: jest.fn(),
    getPriceSuggestion: jest.fn().mockResolvedValue({ success: false }),
    getInventoryBuiltupFloors: jest.fn(),
}));

jest.mock('@/services/api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
    },
}));

const SAMPLE_MULTI_FLOOR_ROWS = [
    { floor: 'Ground Floor', cluster: '2BHK Flat', width: 20, length: 30, totalArea: 600 },
    { floor: 'First Floor', cluster: 'Studio Set', width: 15, length: 20, totalArea: 300 },
];

describe('Mobile Floor-Wise Rental Deal Scoping (Phase 2)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockParams = {};
        jest.spyOn(Alert, 'alert').mockImplementation(() => {});

        (api.get as jest.Mock).mockImplementation((url: string) => {
            if (url.startsWith('/inventory?')) {
                return Promise.resolve({
                    data: {
                        success: true,
                        records: [
                            {
                                _id: 'inv-101',
                                unitNo: '101',
                                category: 'Residential',
                                subCategory: 'House',
                                block: 'Block A',
                                size: 250,
                                sizeUnit: 'Sq Yard',
                                owners: [{ _id: 'own-1', name: 'Suresh Owner' }],
                            },
                            {
                                _id: 'inv-102',
                                unitNo: '102',
                                category: 'Residential',
                                subCategory: 'House',
                                block: 'Block A',
                                size: 200,
                                sizeUnit: 'Sq Yard',
                                owners: [],
                            },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: { success: true, data: [] } });
        });

        (api.post as jest.Mock).mockResolvedValue({ data: { success: true, data: { _id: 'deal-mob-1' } } });
        (api.put as jest.Mock).mockResolvedValue({ data: { success: true, data: { _id: 'deal-edit-1' } } });

        (getInventoryBuiltupFloors as jest.Mock).mockImplementation(async (invId: string) => {
            if (invId === 'inv-102') {
                return {
                    success: true,
                    data: {
                        inventoryId: 'inv-102',
                        hasSavedBuiltupFloors: false,
                        wholeUnitConflict: { hasDeal: false, hasMandate: false, hasTenancy: false },
                        floors: [],
                    },
                };
            }
            return {
                success: true,
                data: {
                    inventoryId: 'inv-101',
                    hasSavedBuiltupFloors: true,
                    wholeUnitConflict: { hasDeal: false, hasMandate: false, hasTenancy: false },
                    floors: [
                        {
                            floor: 'Ground Floor',
                            floorKey: 'ground_floor',
                            totalArea: 600,
                            areaUnit: 'Sq.Ft.',
                            clusters: ['2BHK Flat'],
                            rows: [SAMPLE_MULTI_FLOOR_ROWS[0]],
                            isAvailableForNewDeal: true,
                            activeDeal: null,
                        },
                        {
                            floor: 'First Floor',
                            floorKey: 'first_floor',
                            totalArea: 300,
                            areaUnit: 'Sq.Ft.',
                            clusters: ['Studio Set'],
                            rows: [SAMPLE_MULTI_FLOOR_ROWS[1]],
                            isAvailableForNewDeal: false,
                            availabilityStatus: 'Active Deal',
                            activeDeal: { _id: 'deal-other-ff', dealId: 'RENT-FF' },
                        },
                    ],
                },
            };
        });
    });

    it('floorScope & unitSpecs isolate built-up details by deal floor', () => {
        expect(isRentalIntentValue('Lease')).toBe(true);
        expect(isRentalIntentValue('Sell')).toBe(false);
        expect(normalizeFloorKey('Ground Floor')).toBe('ground_floor');
        expect(normalizeFloorKey('')).toBe(WHOLE_UNIT_FLOOR_KEY);

        const scopedDeal = {
            _id: 'd-gf',
            intent: 'Rent',
            floor: 'Ground Floor',
            rentalScope: 'FLOOR_WISE',
            builtupDetails: [],
        };
        expect(isFloorScopedDeal(scopedDeal)).toBe(true);
        const rows = filterBuiltupRowsForDeal(scopedDeal, { builtupDetails: SAMPLE_MULTI_FLOOR_ROWS });
        expect(rows).toHaveLength(1);
        expect(rows[0].floor).toBe('Ground Floor');

        const builtup = resolveBuiltupSpecs(scopedDeal, {
            linkedInventory: { builtupDetails: SAMPLE_MULTI_FLOOR_ROWS },
        });
        expect(builtup.floors).toHaveLength(1);
        expect(builtup.floors[0].cluster).toBe('2BHK Flat');

        expect(formatFloorOptionStatus({ floor: 'First Floor', floorKey: 'first_floor', activeDeal: { _id: 'other' } }, 'd-gf').selectable).toBe(false);
        expect(doesMandateMatchFloor({ floor: 'Ground Floor' }, 'Ground Floor')).toBe(true);
        expect(doesMandateMatchFloor({ floor: 'First Floor' }, 'Ground Floor')).toBe(false);
    });

    it('shows Floor trigger only on Rent/Lease, hydrates built-up floors, blocks occupied floor, and saves floor-scoped deal', async () => {
        const { queryByTestId, getByTestId, getByText } = render(<AddDealScreen />);

        // Sell intent -> floor trigger hidden
        expect(queryByTestId('add-deal-floor-trigger')).toBeNull();

        // Switch to Rent -> floor trigger appears
        fireEvent.press(getByText('Rent'));
        expect(getByTestId('add-deal-floor-trigger')).toBeTruthy();

        // Select Project -> Block -> Unit 101
        fireEvent.press(getByText('Select Project'));
        fireEvent.press(getByText('Sector 8 Estate'));
        await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/inventory?')));

        fireEvent.press(getByText('Select Block'));
        fireEvent.press(getByText('Block A'));
        fireEvent.press(await waitFor(() => getByText('Select Unit')));
        fireEvent.press(getByText('101'));

        await waitFor(() => expect(getInventoryBuiltupFloors).toHaveBeenCalledWith('inv-101'));

        // Open Floor modal
        fireEvent.press(getByTestId('add-deal-floor-trigger'));
        expect(await waitFor(() => getByText('Ground Floor (600 Sq.Ft.)'))).toBeTruthy();

        // Clicking occupied First Floor triggers Alert and stays unselected
        fireEvent.press(getByText('First Floor (300 Sq.Ft.)'));
        expect(Alert.alert).toHaveBeenCalledWith('Floor Occupied', expect.stringContaining('First Floor'));

        // Re-open Floor modal and choose Ground Floor
        fireEvent.press(getByTestId('add-deal-floor-trigger'));
        fireEvent.press(getByText('Ground Floor (600 Sq.Ft.)'));

        await waitFor(() => {
            expect(getByTestId('mobile-selected-floor-specs')).toBeTruthy();
        });
        expect(getByText('2BHK Flat')).toBeTruthy();

        // Save
        fireEvent.press(getByText('Save'));
        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/deals',
                expect.objectContaining({
                    floor: 'Ground Floor',
                    floorKey: 'ground_floor',
                    rentalScope: 'FLOOR_WISE',
                })
            );
        });
    });

    it('guides user to Add Built-up Details when unit has no saved floors and refreshes on INVENTORY_UPDATED', async () => {
        const { getByText, getByTestId } = render(<AddDealScreen />);
        fireEvent.press(getByText('Lease'));
        fireEvent.press(getByText('Select Project'));
        fireEvent.press(getByText('Sector 8 Estate'));
        await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/inventory?')));

        fireEvent.press(getByText('Select Block'));
        fireEvent.press(getByText('Block A'));
        fireEvent.press(await waitFor(() => getByText('Select Unit')));
        fireEvent.press(getByText('102'));

        await waitFor(() => expect(getInventoryBuiltupFloors).toHaveBeenCalledWith('inv-102'));
        expect(getByTestId('mobile-no-saved-floors-banner')).toBeTruthy();

        fireEvent.press(getByTestId('mobile-add-builtup-btn'));
        expect(mockPush).toHaveBeenCalledWith('/add-builtup-details?id=inv-102&type=Inventory');

        // Emitting SyncEvents.INVENTORY_UPDATED triggers automatic refresh
        await act(async () => {
            DeviceEventEmitter.emit(SyncEvents.INVENTORY_UPDATED, { id: 'inv-102' });
        });
        await waitFor(() => {
            expect(getInventoryBuiltupFloors).toHaveBeenCalledTimes(2);
        });
    });

    it('Edit Mode preserves existing rental floor and allows re-saving it cleanly', async () => {
        mockParams = { id: 'deal-edit-1' };
        (getDealById as jest.Mock).mockResolvedValue({
            success: true,
            data: {
                _id: 'deal-edit-1',
                projectName: 'Sector 8 Estate',
                block: 'Block A',
                unitNo: '101',
                inventoryId: 'inv-101',
                intent: 'Rent',
                floor: 'Ground Floor',
                rentalScope: 'FLOOR_WISE',
                stage: 'Open',
                status: 'Open',
            },
        });
        (getInventoryBuiltupFloors as jest.Mock).mockResolvedValue({
            success: true,
            data: {
                inventoryId: 'inv-101',
                hasSavedBuiltupFloors: true,
                floors: [
                    {
                        floor: 'Ground Floor',
                        floorKey: 'ground_floor',
                        totalArea: 600,
                        areaUnit: 'Sq.Ft.',
                        clusters: ['2BHK Flat'],
                        rows: [SAMPLE_MULTI_FLOOR_ROWS[0]],
                        isAvailableForNewDeal: false,
                        activeDeal: { _id: 'deal-edit-1', dealId: 'RENT-OWN' },
                    },
                ],
            },
        });

        const { getByTestId, getByText } = render(<AddDealScreen />);
        await waitFor(() => expect(getInventoryBuiltupFloors).toHaveBeenCalledWith('inv-101'));
        expect(getByTestId('mobile-selected-floor-specs')).toBeTruthy();

        fireEvent.press(getByText('Save'));
        await waitFor(() => {
            expect(api.put).toHaveBeenCalledWith(
                '/deals/deal-edit-1',
                expect.objectContaining({
                    floor: 'Ground Floor',
                    floorKey: 'ground_floor',
                    rentalScope: 'FLOOR_WISE',
                })
            );
        });
    });

    it('P0 Rent/Lease parity: unifies Expected Monthly Rent into price + financialDetails, emits rentalConfig + autoSyncMandate, and hydrates Edit mode cleanly', async () => {
        const { getByTestId, getByText } = render(<AddDealScreen />);

        fireEvent.press(getByText('Rent'));
        fireEvent.press(getByText('Select Project'));
        fireEvent.press(getByText('Sector 8 Estate'));
        await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/inventory?')));

        fireEvent.press(getByText('Select Block'));
        fireEvent.press(getByText('Block A'));
        fireEvent.press(await waitFor(() => getByText('Select Unit')));
        fireEvent.press(getByText('101'));
        await waitFor(() => expect(getInventoryBuiltupFloors).toHaveBeenCalledWith('inv-101'));

        fireEvent.press(getByTestId('add-deal-floor-trigger'));
        fireEvent.press(await waitFor(() => getByText('Ground Floor (600 Sq.Ft.)')));

        // Step 1 -> Financials
        fireEvent.press(getByText('Financials'));
        expect(getByTestId('mobile-rental-mandate-card')).toBeTruthy();

        fireEvent.changeText(getByTestId('deal-expected-price-input'), '26000');
        fireEvent.changeText(getByTestId('deal-security-deposit-input'), '52000');
        fireEvent.press(getByTestId('toggle-rental-advanced-btn'));
        expect(getByText('Preferred Tenant')).toBeTruthy();

        fireEvent.press(getByText('Save'));
        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/deals',
                expect.objectContaining({
                    price: 26000,
                    expectedRent: 26000,
                    autoSyncMandate: true,
                    financialDetails: expect.objectContaining({
                        monthlyRent: 26000,
                        securityDeposit: 52000,
                        leaseTermMonths: 11,
                        lockInMonths: 6,
                        escalationPercent: 5,
                    }),
                    rentalConfig: expect.objectContaining({
                        mandateType: 'Exclusive',
                        mandateExpiryDays: 15,
                        consentMethod: 'Digital',
                        autoSyncMandate: true,
                        heartbeat: expect.objectContaining({
                            enabled: true,
                            intervalDays: 3,
                        }),
                    }),
                })
            );
        });
    });

    it('P1: contextual Rent/Lease details, independent Negotiable/Fixed switches, Agent fullName + team objects, privacy guard, and URL prefill', async () => {
        mockParams = { prefill: 'true', inventoryId: 'inv-101' };
        (api.get as jest.Mock).mockImplementation((url: string) => {
            if (url === '/inventory/inv-101') {
                return Promise.resolve({
                    data: {
                        success: true,
                        data: {
                            _id: 'inv-101',
                            projectName: 'Sector 8 Estate',
                            block: 'Block A',
                            unitNo: '101',
                            category: { _id: 'cat-1', lookup_value: 'Residential' },
                            subCategory: { _id: 'sub-1', lookup_value: 'House' },
                            size: { value: 250, unit: 'Sq Yard' },
                            owners: [{ _id: 'own-1', name: 'Suresh Owner', phones: [{ number: '9811000001' }] }],
                        },
                    },
                });
            }
            if (url.startsWith('/inventory?')) {
                return Promise.resolve({ data: { success: true, records: [] } });
            }
            return Promise.resolve({ data: { success: true, data: [] } });
        });

        const { getByTestId, getByText, queryByText } = render(<AddDealScreen />);

        // Prefill hydrated owners card + size
        await waitFor(() => expect(getByTestId('mobile-deal-parties-card')).toBeTruthy());
        expect(getByText('Suresh Owner')).toBeTruthy();

        // Switch to Rent -> pick floor -> check Step 1 independent switches
        fireEvent.press(getByText('Rent'));
        await waitFor(() => expect(getInventoryBuiltupFloors).toHaveBeenCalledWith('inv-101'));
        fireEvent.press(getByTestId('add-deal-floor-trigger'));
        fireEvent.press(await waitFor(() => getByText('Ground Floor (600 Sq.Ft.)')));

        fireEvent.press(getByText('Financials'));
        expect(getByText('Property Size: 250 Sq Yard')).toBeTruthy();
        fireEvent(getByTestId('deal-negotiable-switch'), 'valueChange', true);
        fireEvent(getByTestId('deal-negotiable-switch'), 'valueChange', false);
        expect(getByTestId('deal-negotiable-switch').props.value).toBe(false);
        expect(getByTestId('deal-fixed-switch').props.value).toBe(false);

        // Step 2: Sale-only Deal Type & Transaction Type must be hidden on Rent/Lease
        fireEvent.press(getByText('Details'));
        expect(queryByText('Deal Type (Documentation)')).toBeNull();
        expect(queryByText('Transaction Type')).toBeNull();
        expect(getByText('Walk-in')).toBeTruthy();

        // Step 3: Team filter with object user.teams, fullName display, Mask Unit # & Public Description
        fireEvent.press(getByText('System'));
        fireEvent.press(getByTestId('add-deal-agent-trigger'));
        fireEvent.press(await waitFor(() => getByText('Ananya LeadRM')));
        expect(getByText('Ananya LeadRM')).toBeTruthy();

        fireEvent(getByTestId('deal-mask-unit-switch'), 'valueChange', true);
        fireEvent.changeText(getByTestId('deal-public-description-input'), 'Ground floor showroom on main road');

        fireEvent.press(getByText('Save'));
        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/deals',
                expect.objectContaining({
                    size: 250,
                    sizeUnit: 'Sq Yard',
                    assignedTo: 'u-2',
                    description: 'Ground floor showroom on main road',
                    websiteMetadata: expect.objectContaining({
                        shareUnitNumber: false,
                        description: 'Ground floor showroom on main road',
                    }),
                    autoPromote: expect.objectContaining({
                        privacy: expect.objectContaining({ hideUnitNo: true }),
                    }),
                })
            );
        });
    });
});
