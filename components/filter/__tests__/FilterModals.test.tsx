import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LeadFilterModal from '../LeadFilterModal';
import ContactFilterModal from '../ContactFilterModal';
import DealFilterModal from '../DealFilterModal';
import CommunicationFilterModal from '../CommunicationFilterModal';
import CompanyFilterModal from '../CompanyFilterModal';
import ProjectFilterModal from '../ProjectFilterModal';
import InventoryFilterModal from '@/app/(tabs)/inventory/InventoryFilterModal';
import BookingFilterModal from '@/app/(tabs)/bookings/BookingFilterModal';
import { ActiveFilterChipsBar, FilterChipGroup, resolveAdaptiveOptionMode } from '../EnterpriseFilterPrimitives';
import { DEFAULT_INVENTORY_FILTERS } from '@/utils/inventoryFilterUtils';
import { DEFAULT_BOOKING_FILTERS, DEFAULT_BOOKING_SORT } from '@/utils/bookingFilterUtils';
import { EMPTY_LEAD_FILTERS } from '@/utils/leadFilterUtils';
import { EMPTY_CONTACT_FILTERS } from '@/utils/contactFilterUtils';
import { EMPTY_DEAL_FILTERS } from '@/utils/dealFilterUtils';
import { EMPTY_COMMUNICATION_FILTERS } from '@/utils/communicationFilterUtils';
import { EMPTY_COMPANY_FILTERS } from '@/utils/companyFilterUtils';
import { EMPTY_PROJECT_FILTERS } from '@/utils/projectFilterUtils';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

jest.mock('@/context/ThemeContext', () => ({
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            background: '#F8FAFC',
            card: '#FFFFFF',
            border: '#E2E8F0',
            text: '#0F172A',
            textSecondary: '#475569',
            textLight: '#64748B',
            primary: '#2563EB',
        },
    }),
}));

jest.mock('@/context/LookupContext', () => ({
    useLookup: () => ({
        lookups: [],
        propertyConfig: {
            Residential: { subCategories: ['Plot', 'Flat'] },
            Commercial: { subCategories: ['SCO'] },
        },
        getLookupsByType: (t: string) => {
            if (t === 'Source') return [{ _id: 's1', lookup_value: 'MagicBricks' }];
            if (t === 'City') return [{ _id: 'c1', lookup_value: 'Kurukshetra' }];
            if (t === 'Direction') return [{ _id: 'd1', lookup_value: 'North' }];
            if (t === 'Facing') return [{ _id: 'f1', lookup_value: 'Park Facing' }];
            return [];
        },
    }),
}));

jest.mock('@/context/UserContext', () => ({
    useUsers: () => ({
        users: [{ _id: 'u1', fullName: 'Suraj Keshwar', email: 'suraj@bharat.co' }],
        teams: [{ _id: 't1', name: 'Sales Team A' }],
    }),
}));

jest.mock('@/services/contacts.service', () => ({
    getContactGroups: jest.fn().mockResolvedValue([{ _id: 'cg1', name: 'VIP Investors' }]),
}));

jest.mock('@/services/companyGroups.service', () => ({
    getCompanyGroups: jest.fn().mockResolvedValue({ data: [{ _id: 'g1', name: 'Top Developers' }] }),
}));

jest.mock('@/services/companies.service', () => ({
    getCompanies: jest.fn().mockResolvedValue({ records: [{ _id: 'comp1', name: 'Ansal Group' }] }),
}));

jest.mock('@/services/deals.service', () => ({
    getDealBlocks: jest.fn().mockResolvedValue(['Block A', 'Part II']),
}));

jest.mock('@/services/projects.service', () => ({
    getProjects: jest.fn().mockResolvedValue({ records: [{ _id: 'p1', name: 'Sector 29 Green Homes' }] }),
}));

jest.mock('@/services/api', () => ({
    __esModule: true,
    default: {
        get: jest.fn().mockResolvedValue({ data: { data: [] } }),
    },
}));

describe('Enterprise Web-CRM Filter Modals Integration', () => {
    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
    });

    it('LeadFilterModal applies preset & cascading sub-category filters', () => {
        const onApply = jest.fn();
        const { getByText } = render(
            <LeadFilterModal
                visible
                filters={EMPTY_LEAD_FILTERS}
                projects={[{ _id: 'p1', name: 'Sector 5' }]}
                onApply={onApply}
                onReset={jest.fn()}
                onClose={jest.fn()}
            />
        );

        fireEvent.press(getByText('Hot Intent'));
        fireEvent.press(getByText('Residential'));
        fireEvent.press(getByText('Plot'));
        fireEvent.press(getByText(/Apply Filters \(3\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                scoreBand: ['hot'],
                category: ['Residential'],
                subCategory: ['Plot'],
            })
        );
    });

    it('ContactFilterModal loads groups and applies role & status filters', async () => {
        const onApply = jest.fn();
        const { getByText, getAllByText } = render(
            <ContactFilterModal
                visible
                filters={EMPTY_CONTACT_FILTERS}
                onApply={onApply}
                onReset={jest.fn()}
                onClose={jest.fn()}
            />
        );

        await waitFor(() => expect(getByText('Contact Filters')).toBeTruthy());
        fireEvent.press(getByText('Buyer'));
        fireEvent.press(getAllByText('Property Owners')[1]);
        fireEvent.press(getByText(/Apply Filters \(2\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                contactType: 'Buyer',
                role: 'propertyOwners',
            })
        );
    });

    it('DealFilterModal applies preset, stage, and Reset cleanly', async () => {
        const onApply = jest.fn();
        const onReset = jest.fn();
        const { getByText } = render(
            <DealFilterModal
                visible
                filters={EMPTY_DEAL_FILTERS}
                projects={[{ _id: 'p1', name: 'Sector 29' }]}
                onApply={onApply}
                onReset={onReset}
                onClose={jest.fn()}
            />
        );

        await waitFor(() => expect(getByText('Deal Filters')).toBeTruthy());
        fireEvent.press(getByText('Live on Site'));
        fireEvent.press(getByText('Quote'));
        fireEvent.press(getByText(/Apply Filters \(2\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                isPublished: 'published',
                stage: ['Quote'],
            })
        );

        fireEvent.press(getByText('Reset'));
        expect(onReset).toHaveBeenCalled();
    });

    it('CommunicationFilterModal applies unread toggle, platform, and view preset', () => {
        const onApply = jest.fn();
        const { getByText } = render(
            <CommunicationFilterModal
                visible
                filters={EMPTY_COMMUNICATION_FILTERS}
                users={[{ _id: 'u1', fullName: 'Suraj' }]}
                teams={[{ _id: 't1', name: 'Team 1' }]}
                onApply={onApply}
                onReset={jest.fn()}
                onClose={jest.fn()}
            />
        );

        fireEvent.press(getByText('Unread Only'));
        fireEvent.press(getByText('WhatsApp API'));
        fireEvent.press(getByText(/Apply Filters \(2\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                unreadOnly: true,
                platform: ['WhatsApp API'],
            })
        );
    });

    it('CompanyFilterModal loads groups and applies Verified Brokers preset', async () => {
        const onApply = jest.fn();
        const { getByText } = render(
            <CompanyFilterModal
                visible
                filters={EMPTY_COMPANY_FILTERS}
                onApply={onApply}
                onReset={jest.fn()}
                onClose={jest.fn()}
            />
        );

        await waitFor(() => expect(getByText('Top Developers')).toBeTruthy());
        fireEvent.press(getByText('Verified Brokers'));
        fireEvent.press(getByText(/Apply Filters \(1\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                isVerifiedBroker: 'true',
            })
        );
    });

    it('ProjectFilterModal loads developers and applies publication + status filters', async () => {
        const onApply = jest.fn();
        const { getByText, getAllByText } = render(
            <ProjectFilterModal
                visible
                filters={EMPTY_PROJECT_FILTERS}
                projects={[{ _id: 'p1', name: 'Emerald Greens', developerName: 'Godrej' }]}
                onApply={onApply}
                onReset={jest.fn()}
                onClose={jest.fn()}
            />
        );

        await waitFor(() => expect(getByText('Ansal Group')).toBeTruthy());
        fireEvent.press(getAllByText('Ready to Move')[1]);
        fireEvent.press(getByText('Published Live'));
        fireEvent.press(getByText(/Apply Filters \(2\)/));

        expect(onApply).toHaveBeenCalledWith(
            expect.objectContaining({
                status: ['Ready to Move'],
                isPublished: 'true',
            })
        );
    });

    it('ActiveFilterChipsBar removes individual chips and supports Clear All', () => {
        const onRemove = jest.fn();
        const onClearAll = jest.fn();
        const { getByText } = render(
            <ActiveFilterChipsBar
                chips={[{ key: 'intent', label: 'Intent: Buy', onRemove }]}
                onClearAll={onClearAll}
            />
        );
        fireEvent.press(getByText('Intent: Buy'));
        expect(onRemove).toHaveBeenCalled();
        fireEvent.press(getByText('Clear All'));
        expect(onClearAll).toHaveBeenCalled();
    });

    it('enforces adaptive filter layout: <=5 wrap, 6..12 horizontal swipe, >12 searchable dropdown', () => {
        expect(resolveAdaptiveOptionMode(0)).toBe('wrap');
        expect(resolveAdaptiveOptionMode(5)).toBe('wrap');
        expect(resolveAdaptiveOptionMode(6)).toBe('horizontal');
        expect(resolveAdaptiveOptionMode(12)).toBe('horizontal');
        expect(resolveAdaptiveOptionMode(13)).toBe('dropdown');

        const { ScrollView } = require('react-native');
        const makeOpts = (n: number) =>
            Array.from({ length: n }, (_, i) => ({ value: `opt_${i + 1}`, label: `Option ${i + 1}` }));

        // 1. <= 5 options: wrap grid (no horizontal ScrollView, no dropdown trigger)
        const wrapOnChange = jest.fn();
        const wrapTree = render(
            <FilterChipGroup label="Compact Field" options={makeOpts(5)} selected={[]} onChange={wrapOnChange} />
        );
        expect(wrapTree.UNSAFE_queryAllByType(ScrollView).filter((s: any) => s.props.horizontal)).toHaveLength(0);
        expect(wrapTree.queryByText(/Swipe/)).toBeNull();
        expect(wrapTree.queryByText(/Select from/)).toBeNull();

        // 2. 6..12 options: horizontal left-right swipe strip
        const swipeOnChange = jest.fn();
        const swipeTree = render(
            <FilterChipGroup label="Swipe Field" options={makeOpts(8)} selected={[]} onChange={swipeOnChange} />
        );
        const hScrolls = swipeTree.UNSAFE_queryAllByType(ScrollView).filter((s: any) => s.props.horizontal);
        expect(hScrolls.length).toBeGreaterThanOrEqual(1);
        expect(swipeTree.getByText('8 · Swipe →')).toBeTruthy();
        fireEvent.press(swipeTree.getByText('Option 7'));
        expect(swipeOnChange).toHaveBeenCalledWith(['opt_7']);

        // 3. > 12 options: searchable dropdown (works for both multi and single select)
        const ddOnChange = jest.fn();
        const ddTree = render(
            <FilterChipGroup
                label="Dropdown Field"
                options={makeOpts(15)}
                selected={[]}
                multi
                onChange={ddOnChange}
            />
        );
        expect(ddTree.getByText('15 options')).toBeTruthy();
        fireEvent.press(ddTree.getByText('Select from 15 options...'));
        fireEvent.changeText(ddTree.getByPlaceholderText('Search options...'), 'Option 14');
        expect(ddTree.queryByText('Option 2')).toBeNull();
        fireEvent.press(ddTree.getByText('Option 14'));
        expect(ddOnChange).toHaveBeenCalledWith(['opt_14']);
    });

    it('InventoryFilterModal and BookingFilterModal render 6-12 horizontal swipe and >12 project dropdown', () => {
        const manyProjects = Array.from({ length: 15 }, (_, i) => ({
            _id: `p_${i + 1}`,
            name: `Project Alpha ${i + 1}`,
        }));

        const invOnApply = jest.fn();
        const invTree = render(
            <InventoryFilterModal
                visible
                onClose={jest.fn()}
                filters={DEFAULT_INVENTORY_FILTERS}
                statusCategory=""
                onStatusCategoryChange={jest.fn()}
                onApply={invOnApply}
                onReset={jest.fn()}
                projects={manyProjects}
            />
        );
        // 15 projects -> Searchable Dropdown in InventoryFilterModal
        expect(invTree.getByText('15 options')).toBeTruthy();
        fireEvent.press(invTree.getByText('Filter projects by name...'));
        fireEvent.changeText(invTree.getAllByPlaceholderText('Filter projects by name...')[0], 'Alpha 12');
        fireEvent.press(invTree.getByText('Project Alpha 12'));
        fireEvent.press(invTree.getByText('Apply Filters (1)'));
        expect(invOnApply).toHaveBeenCalledWith(expect.objectContaining({ project: ['Project Alpha 12'] }));

        const bookOnApply = jest.fn();
        const bookTree = render(
            <BookingFilterModal
                visible
                onClose={jest.fn()}
                filters={DEFAULT_BOOKING_FILTERS}
                sortConfig={DEFAULT_BOOKING_SORT}
                onApply={bookOnApply}
                onReset={jest.fn()}
                projects={manyProjects}
            />
        );
        // 10 sort options (including Unit Sequence) -> horizontal swipe, 15 projects -> dropdown
        expect(bookTree.getByText('10 · Swipe →')).toBeTruthy();
        expect(bookTree.getByText('15 options')).toBeTruthy();
        fireEvent.press(bookTree.getByText('Search project / sector...'));
        fireEvent.press(bookTree.getByText('Project Alpha 15'));
        fireEvent.press(bookTree.getByText('Apply Filters (1)'));
        expect(bookOnApply).toHaveBeenCalledWith(
            expect.objectContaining({ project: ['Project Alpha 15'] }),
            expect.any(Object)
        );
    });
});
