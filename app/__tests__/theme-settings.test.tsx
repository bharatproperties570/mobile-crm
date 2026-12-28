import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/context/ThemeContext';
import ThemeSettingsScreen from '../theme-settings';

const mockStore: Record<string, string> = {};

jest.mock('@/services/storage', () => ({
    storage: {
        getItem: jest.fn(async (k: string) => (k in mockStore ? mockStore[k] : null)),
        setItem: jest.fn(async (k: string, v: string) => {
            mockStore[k] = v;
        }),
        deleteItem: jest.fn(async (k: string) => {
            delete mockStore[k];
        }),
    },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
    __esModule: true,
    default: {
        getItem: jest.fn(async (k: string) => (k in mockStore ? mockStore[k] : null)),
        setItem: jest.fn(async (k: string, v: string) => {
            mockStore[k] = v;
        }),
        removeItem: jest.fn(async (k: string) => {
            delete mockStore[k];
        }),
        multiGet: jest.fn(async (keys: string[]) => keys.map((k) => [k, k in mockStore ? mockStore[k] : null])),
    },
}));

jest.mock('expo-router', () => ({
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    useNavigation: () => ({ canGoBack: () => true }),
}));

jest.mock('@expo/vector-icons', () => ({
    Ionicons: 'Ionicons',
}));

describe('ThemeSettingsScreen — Consolidated Theme Hub & Custom Color Picker', () => {
    beforeEach(() => {
        for (const k of Object.keys(mockStore)) delete mockStore[k];
        jest.clearAllMocks();
    });

    it('renders Dark Mode, 7-Day Auto Theme without 7-day color pills, and interactive Color Picker', async () => {
        const { getByText, getByLabelText, queryByText } = render(
            <ThemeProvider>
                <ThemeSettingsScreen />
            </ThemeProvider>
        );

        await waitFor(() => {
            expect(getByText('Dark Mode')).toBeTruthy();
            expect(getByText('7-Day Auto Theme')).toBeTruthy();
            expect(getByText('App Theme Color')).toBeTruthy();
        });

        // 7-day color pills must NOT be rendered in UI
        expect(queryByText(/Mon:/)).toBeNull();
        expect(queryByText(/Tue:/)).toBeNull();
        expect(queryByText(/Sun:/)).toBeNull();

        // Toggle 7-Day Auto Theme ON and OFF
        const autoSwitch = getByLabelText('Toggle day-wise auto theme');
        fireEvent(autoSwitch, 'valueChange', true);
        await waitFor(() => {
            expect(mockStore.themeDayAutoEnabled).toBe('true');
        });

        fireEvent(autoSwitch, 'valueChange', false);
        await waitFor(() => {
            expect(mockStore.themeDayAutoEnabled).toBe('false');
            expect(mockStore.themePaletteId).toBe('default');
        });

        // Enter custom hex color and apply
        const hexInput = getByLabelText('Custom hex color input');
        fireEvent.changeText(hexInput, '#0ea5e9');
        fireEvent.press(getByLabelText('Apply custom theme color'));

        await waitFor(() => {
            expect(mockStore.themeCustomColor).toBe('#0EA5E9');
            expect(mockStore.themePaletteId).toBe('custom');
        });

        // Reset back to default
        fireEvent.press(getByLabelText('Reset theme to default color'));
        await waitFor(() => {
            expect(mockStore.themePaletteId).toBe('default');
        });
    });
});
