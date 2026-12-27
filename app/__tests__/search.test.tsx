import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SearchScreen from '../search';
import { globalSearch } from '@/services/search.service';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true,
  }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      background: '#F8FAFC',
      card: '#FFFFFF',
      border: '#E2E8F0',
      text: '#0F172A',
      textMuted: '#64748B',
    },
  }),
}));

jest.mock('@/services/search.service', () => ({
  globalSearch: jest.fn(),
}));

describe('SearchScreen (Unified Global Search)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('calls single hardened /search endpoint with AbortController, renders entity tabs, and persists recent searches', async () => {
    (globalSearch as jest.Mock).mockImplementation(async ({ q, type }: any) => ({
      success: true,
      leads:
        type === 'all' || type === 'lead'
          ? [{ _id: 'lead-1', firstName: 'Aarav', lastName: 'Mehta', mobile: '9988776655', location: 'Sector 29' }]
          : [],
      contacts: [],
      deals:
        type === 'all' || type === 'deal'
          ? [{ _id: 'deal-1', unitNo: 'E-31', projectName: 'Green Homes', block: 'Block E', price: 15000000 }]
          : [],
      inventory: [],
      projects: [],
      companies: [],
      counts: { all: 2, lead: 1, contact: 0, deal: 1, inventory: 0, project: 0, company: 0 },
    }));

    const { getByPlaceholderText, getByText, queryByText } = render(<SearchScreen />);

    // Quick command & zero-state visible initially
    expect(getByText('Add New Lead')).toBeTruthy();

    const input = getByPlaceholderText('Search leads, contacts, deals, units...');
    fireEvent.changeText(input, 'Sector 29');

    await waitFor(
      () =>
        expect(globalSearch).toHaveBeenCalledWith(
          { q: 'Sector 29', limit: 8, type: 'all' },
          expect.objectContaining({ signal: expect.any(Object) })
        ),
      { timeout: 3000 }
    );

    await waitFor(() => expect(getByText('Aarav Mehta')).toBeTruthy(), { timeout: 2000 });
    expect(getByText('E-31 • Green Homes')).toBeTruthy();

    // Switch entity tab to Deals
    fireEvent.press(getByText(/Deals/));
    await waitFor(
      () =>
        expect(globalSearch).toHaveBeenCalledWith(
          { q: 'Sector 29', limit: 8, type: 'deal' },
          expect.objectContaining({ signal: expect.any(Object) })
        ),
      { timeout: 3000 }
    );
    await waitFor(() => expect(queryByText('Aarav Mehta')).toBeNull(), { timeout: 2000 });
    expect(getByText('E-31 • Green Homes')).toBeTruthy();

    // Selecting a result navigates and records recent search
    fireEvent.press(getByText('E-31 • Green Homes'));
    expect(mockPush).toHaveBeenCalledWith('/deal-detail?id=deal-1');

    const stored = await AsyncStorage.getItem('@cache_global_recent_searches_anon_v1');
    expect(stored).toContain('Sector 29');
    expect(await AsyncStorage.getItem('@crm_global_recent_searches_v1')).toBeNull();
  });
});
