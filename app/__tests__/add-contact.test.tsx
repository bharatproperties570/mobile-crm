import React from 'react';
import { TextInput } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { FormInput } from '@/components/form/FormPrimitives';
import AddContactScreen from '../add-contact';

jest.mock('expo-router', () => ({
    useRouter: () => ({
        back: jest.fn(),
        replace: jest.fn(),
        push: jest.fn(),
        canGoBack: () => true,
    }),
    useLocalSearchParams: () => ({}),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

jest.mock('expo-contacts', () => ({
    requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
    presentContactPickerAsync: jest.fn().mockResolvedValue(null),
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
    SPACING: { cardPadding: 16, cardBorderRadius: 16, field: 16, inputHeight: 52 },
    useTheme: () => ({
        isDarkMode: false,
        theme: {
            background: '#F8FAFC',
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
            primary: '#2563EB',
            error: '#EF4444',
        },
    }),
}));

jest.mock('@/context/LookupContext', () => ({
    useLookup: () => ({
        getLookupsByType: jest.fn(() => []),
        leadMasterFields: { genders: ['Male', 'Female'], maritalStatuses: ['Single', 'Married'] },
        refreshLookups: jest.fn().mockResolvedValue(undefined),
        loading: false,
    }),
}));

jest.mock('@/context/UserContext', () => ({
    useUsers: () => ({
        users: [],
        refreshUsers: jest.fn(),
        loading: false,
    }),
}));

jest.mock('@/services/teams.service', () => ({
    getTeams: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('@/services/field-rules.service', () => ({
    validateWithFieldRules: jest.fn().mockResolvedValue({ isValid: true, errors: {} }),
}));

jest.mock('@/services/api.helpers', () => ({
    safeApiCall: jest.fn().mockResolvedValue({ data: [] }),
    safeApiCallSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
}));

jest.mock('@/services/api', () => ({
    __esModule: true,
    default: {
        get: jest.fn().mockResolvedValue({ data: { data: [] } }),
        post: jest.fn().mockResolvedValue({ data: { success: true } }),
        put: jest.fn().mockResolvedValue({ data: { success: true } }),
    },
}));

describe('FormInput & AddContactScreen Non-Overlapping Labels', () => {
    it('hides FormInput placeholder while floating label rests inside an empty unfocused field, and shows it on focus', () => {
        const tree = render(
            <FormInput value="" label="Company Name" placeholder="e.g. Bharat Properties" onChangeText={jest.fn()} />
        );

        expect(tree.queryByPlaceholderText('e.g. Bharat Properties')).toBeNull();
        const input = tree.UNSAFE_getByType(TextInput);
        fireEvent(input, 'focus');
        expect(tree.getByPlaceholderText('e.g. Bharat Properties')).toBeTruthy();
    });

    it('renders AddContactScreen fields with external FormField labels and non-overlapping placeholders', async () => {
        const screen = render(<AddContactScreen />);

        await waitFor(() => expect(screen.getByText('Create Contact')).toBeTruthy(), { timeout: 5000 });

        expect(screen.getByText('Last Name')).toBeTruthy();
        expect(screen.getByText("Father's Name")).toBeTruthy();
        expect(screen.getByText('Notes')).toBeTruthy();
        expect(screen.getByText('House No')).toBeTruthy();
        expect(screen.getByText('Street')).toBeTruthy();
        expect(screen.getByText('Company')).toBeTruthy();
        expect(screen.getByText('DOB')).toBeTruthy();
        expect(screen.getByText('Anniversary')).toBeTruthy();

        expect(screen.getByPlaceholderText('e.g. Doe')).toBeTruthy();
        expect(screen.getByPlaceholderText("Enter father's name")).toBeTruthy();
        expect(screen.getByPlaceholderText('Personal profile notes...')).toBeTruthy();
        expect(screen.getByPlaceholderText('e.g. Bharat Properties')).toBeTruthy();
        expect(screen.getAllByPlaceholderText('YYYY-MM-DD')).toHaveLength(2);
    }, 15000);
});
