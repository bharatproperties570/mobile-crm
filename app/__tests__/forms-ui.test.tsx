import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import FormHeroHeader from '@/components/form/FormHeroHeader';
import {
    FormCard,
    FormChip,
    FormField,
    FormInput,
    FormSectionHeader,
    FormSelectTrigger,
    FormSelectorModal,
    FormStepBar,
    FormStickyFooter,
} from '@/components/form/FormPrimitives';
import { MultiSearchableDropdown } from '@/components/MultiSearchableDropdown';
import FilterModal from '@/components/FilterModal';
import QuickAddActionModal from '@/components/detail/QuickAddActionModal';
import AddLeadScreen from '../add-lead';
import AddContactScreen from '../add-contact';
import ReviveLeadScreen from '../revive-lead';
import MarketingBroadcastScreen from '../marketing-broadcast';

let mockIsDarkMode = false;
const LIGHT_THEME = {
    background: '#FFFFFF',
    card: '#FFFFFF',
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
    borderStrong: '#CBD5E1',
    inputBg: '#F8FAFC',
    text: '#0F172A',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    textLight: '#94A3B8',
    primary: '#1DB954',
    error: '#EF4444',
};
const BLACK_THEME = {
    background: '#121212',
    card: '#181818',
    cardBg: '#181818',
    border: 'rgba(255,255,255,0.10)',
    borderStrong: 'rgba(255,255,255,0.18)',
    inputBg: '#222222',
    text: '#FFFFFF',
    textPrimary: '#FFFFFF',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    textLight: '#94A3B8',
    primary: '#1DB954',
    error: '#F87171',
};

let mockSearchParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
    useRouter: () => ({
        back: jest.fn(),
        replace: jest.fn(),
        push: jest.fn(),
        canGoBack: () => true,
    }),
    useLocalSearchParams: () => mockSearchParams,
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('expo-contacts', () => ({
    requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
    getContactsAsync: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('expo-haptics', () => ({
    impactAsync: jest.fn(),
    notificationAsync: jest.fn(),
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
    NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
}));

jest.mock('react-native-safe-area-context', () => {
    const ReactLib = require('react');
    const { View } = require('react-native');
    return {
        SafeAreaView: ({ children, ...props }: any) => ReactLib.createElement(View, props, children),
        useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    };
});

jest.mock('@/components/GooglePlacesAutocompleteFixed', () => {
    const ReactLib = require('react');
    const { View } = require('react-native');
    return function MockPlaces() {
        return ReactLib.createElement(View, { testID: 'mock-places' });
    };
});

jest.mock('@/components/DistributionToast', () => ({
    DistributionToast: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
    SPACING: { cardPadding: 16, cardBorderRadius: 16 },
    useTheme: () => ({
        isDarkMode: mockIsDarkMode,
        theme: mockIsDarkMode ? BLACK_THEME : LIGHT_THEME,
    }),
}));

const MOCK_LOOKUPS = [
    { _id: 'l-1', lookup_value: 'Hot' },
    { _id: 'l-2', lookup_value: 'Residential' },
];
const MOCK_USERS_LIST = [{ _id: 'u-1', name: 'Bharat Agent', fullName: 'Bharat Agent' }];
const MOCK_TEAMS_LIST = [{ _id: 't-1', name: 'Chandigarh Sales' }];
const MOCK_PROJECTS_LIST = [{ _id: 'p-1', name: 'Sector 17 Estate' }];
const MOCK_FIND_USER = () => ({ _id: 'u-1', fullName: 'Bharat Agent' });
const MOCK_NOOP = async () => {};

jest.mock('@/context/LookupContext', () => ({
    useLookup: () => ({
        propertyConfig: {},
        getLookupsByType: () => MOCK_LOOKUPS,
        getLookupValue: (_type: string, id: string) => id,
        refreshLookups: MOCK_NOOP,
    }),
}));

jest.mock('@/context/UserContext', () => ({
    useUsers: () => ({
        users: MOCK_USERS_LIST,
        teams: MOCK_TEAMS_LIST,
        loading: false,
        findUser: MOCK_FIND_USER,
        refreshUsers: MOCK_NOOP,
    }),
}));

const safeJson = (val: any): string => {
    const seen = new WeakSet();
    return JSON.stringify(val, (_key, v) => {
        if (typeof v === 'object' && v !== null) {
            if (seen.has(v)) return '[Circular]';
            seen.add(v);
        }
        return v;
    });
};

jest.mock('@/context/ProjectContext', () => ({
    useProjects: () => ({
        projects: MOCK_PROJECTS_LIST,
        getProjects: async () => [],
    }),
}));

jest.mock('@/services/teams.service', () => ({
    getTeams: jest.fn().mockResolvedValue({ data: [] }),
    getTeamMembers: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('@/services/contacts.service', () => ({
    getContactById: jest.fn().mockResolvedValue({ data: null }),
}));

jest.mock('@/services/leads.service', () => ({
    getLeadById: jest.fn().mockResolvedValue({
        data: {
            _id: 'lead-1',
            firstName: 'Aarav',
            lastName: 'Sharma',
            requirement: 'Buy',
        },
    }),
    addLead: jest.fn().mockResolvedValue({ data: { _id: 'lead-new' } }),
    updateLead: jest.fn().mockResolvedValue({ data: { _id: 'lead-1' } }),
    checkDuplicates: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('@/services/deals.service', () => ({
    getDealById: jest.fn().mockResolvedValue({
        data: {
            data: {
                _id: 'deal-1',
                unitNo: '104-A',
                projectName: 'DLF Valley',
                price: 12500000,
                intent: 'Sell',
                unitType: '3 BHK',
                size: '215 Sq Yd',
            },
        },
    }),
}));

jest.mock('@/services/companyGroups.service', () => ({
    getCompanyGroups: jest.fn().mockResolvedValue({
        data: {
            data: [
                { _id: 'grp-1', name: 'Chandigarh Brokers', description: 'Top tier partners', membersCount: 18 },
            ],
        },
    }),
}));

jest.mock('@/services/activities.service', () => ({
    addActivity: jest.fn().mockResolvedValue({ data: { _id: 'act-1' } }),
}));

jest.mock('@/services/offlineQueue.service', () => ({
    createIdempotencyKey: jest.fn(() => 'idem-123'),
}));

jest.mock('@/services/stageEngine.service', () => ({
    updateLeadStage: jest.fn().mockResolvedValue({}),
}));

jest.mock('@/services/field-rules.service', () => ({
    validateWithFieldRules: jest.fn().mockResolvedValue({ valid: true, errors: [] }),
}));

jest.mock('@/services/api.helpers', () => ({
    safeApiCall: jest.fn().mockResolvedValue({ data: [] }),
    safeApiCallSingle: jest.fn(async (fn: any) => {
        const res = await fn();
        return { data: res?.data || res || null, error: null };
    }),
}));

jest.mock('@/services/api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(async (url: string) => {
            if (url.includes('templates')) {
                return { data: { data: [{ _id: 'tpl-1', name: 'New Listing Blast', body: 'Check out {{1}}' }] } };
            }
            if (url.includes('variable-registry')) {
                return { data: { data: { '1': 'customer_name' } } };
            }
            return { data: { data: [] } };
        }),
        post: jest.fn().mockResolvedValue({ data: { success: true } }),
        put: jest.fn().mockResolvedValue({ data: { success: true } }),
    },
}));

describe('Lead Details Unified Form UI & Themes', () => {
    beforeEach(() => {
        mockIsDarkMode = false;
        mockSearchParams = {};
        jest.clearAllMocks();
    });

    it('renders FormHeroHeader and FormPrimitives in both Light and Black themes without Spotify green', () => {
        const lightTree = render(
            <>
                <FormHeroHeader title="Add Lead" subtitle="Step 1 of 4" badgeLabel="NEW" onBack={jest.fn()} />
                <FormStepBar steps={['Basics', 'Req', 'Loc', 'Extra']} currentStep={0} onStepPress={jest.fn()} />
                <FormCard>
                    <FormSectionHeader title="Identity" icon="person-outline" count={2} />
                    <FormField label="Full Name" required>
                        <FormInput value="Rohan" onChangeText={jest.fn()} placeholder="Name" icon="person-outline" />
                    </FormField>
                    <FormChip label="Hot" isSelected onSelect={jest.fn()} />
                    <FormSelectTrigger value="Residential" onPress={jest.fn()} />
                </FormCard>
                <FormStickyFooter primaryLabel="Save Lead" onPrimaryPress={jest.fn()} />
            </>
        );

        expect(lightTree.getByText('Add Lead')).toBeTruthy();
        expect(lightTree.getByText('Identity')).toBeTruthy();
        expect(lightTree.getByText('Save Lead')).toBeTruthy();
        expect(safeJson(lightTree.toJSON())).not.toContain('#1DB954');

        mockIsDarkMode = true;
        const darkTree = render(
            <FormCard>
                <FormSectionHeader title="Dark Theme Section" icon="layers-outline" />
                <FormChip label="Selected" isSelected onSelect={jest.fn()} />
                <FormStickyFooter primaryLabel="Continue" onPrimaryPress={jest.fn()} />
            </FormCard>
        );
        const darkJson = safeJson(darkTree.toJSON());
        expect(darkJson).toContain('#181818');
        expect(darkJson).toContain('#60A5FA');
        expect(darkJson).not.toContain('#1DB954');
    });

    it('renders FormSelectorModal and QuickAddActionModal with Electric Blue action sheet styling', () => {
        const onSelect = jest.fn();
        const selector = render(
            <FormSelectorModal
                visible
                onClose={jest.fn()}
                title="Select Project"
                options={[{ label: 'Sector 17 Plaza', value: 'p-1' }]}
                selectedValue="p-1"
                onSelect={onSelect}
            />
        );
        expect(selector.getByText('Select Project')).toBeTruthy();
        fireEvent.press(selector.getByText('Sector 17 Plaza'));
        expect(onSelect).toHaveBeenCalledWith('p-1');

        const quickModal = render(
            <QuickAddActionModal
                visible
                onClose={jest.fn()}
                title="Quick Actions"
                options={[{ key: 'call', label: 'Call', subtitle: 'Call client', icon: 'call', color: '#2563EB', onPress: jest.fn() }]}
            />
        );
        expect(quickModal.getByText('Quick Actions')).toBeTruthy();
        expect(quickModal.getByText('Call')).toBeTruthy();
    });

    it('renders MultiSearchableDropdown and FilterModal using #2563EB Electric Blue (not #1DB954)', () => {
        const dropdown = render(
            <MultiSearchableDropdown
                visible
                onClose={jest.fn()}
                options={[{ label: 'Corner Plot', value: 'corner' }]}
                selectedValues={['corner']}
                onToggle={jest.fn()}
                placeholder="Select Preferences"
            />
        );
        expect(dropdown.getByText('Select Preferences')).toBeTruthy();
        expect(dropdown.getByText('Done')).toBeTruthy();
        expect(safeJson(dropdown.toJSON())).not.toContain('#1DB954');

        const filterModal = render(
            <FilterModal
                visible
                onClose={jest.fn()}
                onApply={jest.fn()}
                initialFilters={{ category: ['res'] }}
                fields={[
                    { key: 'category', label: 'Category', type: 'select', options: [{ label: 'Residential', value: 'res' }] },
                ]}
            />
        );
        expect(filterModal.getByText('Filters')).toBeTruthy();
        expect(filterModal.getByText('Apply Filters')).toBeTruthy();
        expect(safeJson(filterModal.toJSON())).not.toContain('#1DB954');
    });

    it('renders AddLeadScreen and AddContactScreen with Lead Details Hero Header and Black theme support', async () => {
        mockIsDarkMode = true;
        const leadScreen = render(<AddLeadScreen />);
        await waitFor(() => {
            expect(leadScreen.getByText('Add Lead')).toBeTruthy();
        });
        expect(leadScreen.getByText('Property needs and budget')).toBeTruthy();
        expect(leadScreen.getByText('Continue')).toBeTruthy();
        expect(safeJson(leadScreen.toJSON())).not.toContain('#1DB954');
        leadScreen.unmount();

        const contactScreen = render(<AddContactScreen />);
        await waitFor(() => {
            expect(contactScreen.getByText('Create Contact')).toBeTruthy();
        });
        expect(contactScreen.getByText('Basic Details')).toBeTruthy();
        expect(contactScreen.getByText('Primary identity information')).toBeTruthy();
        expect(safeJson(contactScreen.toJSON())).not.toContain('#1DB954');
        contactScreen.unmount();
    });

    it('renders ReviveLeadScreen and MarketingBroadcastScreen with FormHeroHeader and FormStickyFooter', async () => {
        mockSearchParams = { id: 'lead-1' };
        const reviveScreen = render(<ReviveLeadScreen />);
        await waitFor(() => {
            expect(reviveScreen.getByText('Revive Lead')).toBeTruthy();
        });
        expect(reviveScreen.getByText('Step 1 of 2')).toBeTruthy();
        expect(reviveScreen.getByText('Re-Engagement Notes')).toBeTruthy();
        reviveScreen.unmount();

        mockSearchParams = { dealId: 'deal-1' };
        const broadcastScreen = render(<MarketingBroadcastScreen />);
        await waitFor(() => {
            expect(broadcastScreen.getByText('Broadcast Deal')).toBeTruthy();
        });
        expect(broadcastScreen.getByText('Broker / Company Groups')).toBeTruthy();
        expect(broadcastScreen.getByText('Distribution Channels')).toBeTruthy();
        broadcastScreen.unmount();
    });
});
