import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    DAY_THEME_SCHEDULE,
    DEFAULT_THEME_PALETTE_ID,
    THEME_PALETTES,
    ThemeProvider,
    getPaletteIdForDayIndex,
    useTheme,
} from '../ThemeContext';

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

function Probe() {
    const {
        paletteId,
        manualPaletteId,
        customColor,
        activePalette,
        dayAutoThemeEnabled,
        setDayAutoThemeEnabled,
        setPalette,
        setCustomColor,
        resetToDefaultTheme,
        theme,
    } = useTheme();

    return (
        <>
            <Text testID="effective-id">{paletteId}</Text>
            <Text testID="manual-id">{manualPaletteId}</Text>
            <Text testID="custom-color">{customColor}</Text>
            <Text testID="palette-name">{activePalette.name}</Text>
            <Text testID="hero-bg">{theme.heroBg}</Text>
            <Text testID="primary-hex">{theme.primary}</Text>
            <Text testID="auto-flag">{String(dayAutoThemeEnabled)}</Text>
            <TouchableOpacity testID="enable-auto" onPress={() => setDayAutoThemeEnabled(true)} />
            <TouchableOpacity testID="disable-auto" onPress={() => setDayAutoThemeEnabled(false)} />
            <TouchableOpacity testID="pick-violet" onPress={() => setPalette('violet')} />
            <TouchableOpacity testID="pick-custom" onPress={() => setCustomColor('#e11d48')} />
            <TouchableOpacity testID="reset-default" onPress={() => resetToDefaultTheme()} />
        </>
    );
}

describe('ThemeContext — Default + 7 Day Colors & Auto-Day Schedule', () => {
    beforeEach(async () => {
        for (const k of Object.keys(mockStore)) delete mockStore[k];
        await AsyncStorage.clear();
        jest.clearAllMocks();
    });

    it('preserves original Default palette and provides all 7 requested colors', () => {
        expect(DEFAULT_THEME_PALETTE_ID).toBe('default');
        const ids = THEME_PALETTES.map((p) => p.id);
        expect(ids).toEqual([
            'default',
            'gold',
            'grey',
            'violet',
            'green',
            'yellow',
            'white-pink',
            'blue',
        ]);
        const def = THEME_PALETTES[0];
        expect(def.heroBg).toBe('#0B1E3D');
        expect(def.primary).toBe('#2563EB');
    });

    it('maps Monday-Sunday to Grey, Violet, Green, Yellow, White/Pink, Blue, Gold', () => {
        expect(getPaletteIdForDayIndex(1)).toBe('grey');       // Monday
        expect(getPaletteIdForDayIndex(2)).toBe('violet');     // Tuesday
        expect(getPaletteIdForDayIndex(3)).toBe('green');      // Wednesday
        expect(getPaletteIdForDayIndex(4)).toBe('yellow');     // Thursday
        expect(getPaletteIdForDayIndex(5)).toBe('white-pink'); // Friday
        expect(getPaletteIdForDayIndex(6)).toBe('blue');       // Saturday
        expect(getPaletteIdForDayIndex(0)).toBe('gold');       // Sunday
        expect(DAY_THEME_SCHEDULE).toHaveLength(7);
    });

    it('activates Day-Wise Auto Theme, applies today color, restores manual default on disable, and disables auto when picking manually', async () => {
        const expectedTodayPalette = getPaletteIdForDayIndex(new Date().getDay());
        const { getByTestId } = render(
            <ThemeProvider>
                <Probe />
            </ThemeProvider>
        );

        await waitFor(() => {
            expect(getByTestId('effective-id').props.children).toBe('default');
            expect(getByTestId('hero-bg').props.children).toBe('#0B1E3D');
            expect(getByTestId('auto-flag').props.children).toBe('false');
        });

        await act(async () => {
            fireEvent.press(getByTestId('enable-auto'));
        });

        await waitFor(async () => {
            expect(getByTestId('auto-flag').props.children).toBe('true');
            expect(getByTestId('effective-id').props.children).toBe(expectedTodayPalette);
            expect(getByTestId('manual-id').props.children).toBe('default');
            expect(await AsyncStorage.getItem('themeDayAutoEnabled')).toBe('true');
        });

        await act(async () => {
            fireEvent.press(getByTestId('disable-auto'));
        });

        await waitFor(async () => {
            expect(getByTestId('auto-flag').props.children).toBe('false');
            expect(getByTestId('effective-id').props.children).toBe('default');
            expect(await AsyncStorage.getItem('themeDayAutoEnabled')).toBe('false');
        });

        await act(async () => {
            fireEvent.press(getByTestId('enable-auto'));
        });
        await act(async () => {
            fireEvent.press(getByTestId('pick-violet'));
        });

        await waitFor(async () => {
            expect(getByTestId('auto-flag').props.children).toBe('false');
            expect(getByTestId('effective-id').props.children).toBe('violet');
            expect(getByTestId('manual-id').props.children).toBe('violet');
            expect(await AsyncStorage.getItem('themePaletteId')).toBe('violet');
        });
    });

    it('supports custom color creation and resets cleanly to default when 7-day auto theme is turned off or reset', async () => {
        const expectedTodayPalette = getPaletteIdForDayIndex(new Date().getDay());
        const { getByTestId } = render(
            <ThemeProvider>
                <Probe />
            </ThemeProvider>
        );

        await waitFor(() => {
            expect(getByTestId('effective-id').props.children).toBe('default');
        });

        await act(async () => {
            fireEvent.press(getByTestId('pick-custom'));
        });

        await waitFor(async () => {
            expect(getByTestId('effective-id').props.children).toBe('custom');
            expect(getByTestId('custom-color').props.children).toBe('#E11D48');
            expect(getByTestId('primary-hex').props.children).toBe('#E11D48');
            expect(await AsyncStorage.getItem('themeCustomColor')).toBe('#E11D48');
            expect(await AsyncStorage.getItem('themePaletteId')).toBe('custom');
        });

        await act(async () => {
            fireEvent.press(getByTestId('enable-auto'));
        });

        await waitFor(() => {
            expect(getByTestId('auto-flag').props.children).toBe('true');
            expect(getByTestId('effective-id').props.children).toBe(expectedTodayPalette);
        });

        // Turning 7-day auto theme OFF restores our Default color
        await act(async () => {
            fireEvent.press(getByTestId('disable-auto'));
        });

        await waitFor(async () => {
            expect(getByTestId('auto-flag').props.children).toBe('false');
            expect(getByTestId('effective-id').props.children).toBe('default');
            expect(getByTestId('hero-bg').props.children).toBe('#0B1E3D');
            expect(getByTestId('primary-hex').props.children).toBe('#2563EB');
            expect(await AsyncStorage.getItem('themePaletteId')).toBe('default');
        });

        await act(async () => {
            fireEvent.press(getByTestId('pick-custom'));
        });
        await act(async () => {
            fireEvent.press(getByTestId('reset-default'));
        });

        await waitFor(() => {
            expect(getByTestId('effective-id').props.children).toBe('default');
            expect(getByTestId('hero-bg').props.children).toBe('#0B1E3D');
        });
    });
});
