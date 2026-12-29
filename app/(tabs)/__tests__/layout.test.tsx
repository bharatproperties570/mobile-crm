import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { CustomTabBar, TABS_CONFIG } from '../_layout';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-router', () => ({
  Tabs: Object.assign(({ children }: any) => children, {
    Screen: () => null,
  }),
}));

jest.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canAccessTab: () => true }),
}));

jest.mock('@/components/jarvis/JarvisOrb', () => ({
  JarvisOrb: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockUseTheme = jest.fn(() => ({
  isDarkMode: false,
  theme: {
    background: '#F8FAFC',
    card: '#FFFFFF',
    border: '#E2E8F0',
    text: '#0F172A',
    textLight: '#64748B',
    primary: '#2563EB',
  },
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => mockUseTheme(),
}));

describe('CustomTabBar (Main Bottom Menu)', () => {
  const routes = TABS_CONFIG.map((t, i) => ({ key: `${t.name}-${i}`, name: t.name }));
  const descriptors = Object.fromEntries(
    routes.map((r) => [r.key, { options: {} }])
  );

  it('renders all tabs in Light theme and navigates on tab press', () => {
    const navigate = jest.fn();
    const emit = jest.fn(() => ({ defaultPrevented: false }));

    const { getByText, getByRole } = render(
      <CustomTabBar
        state={{ index: 0, routes }}
        descriptors={descriptors}
        navigation={{ navigate, emit }}
      />
    );

    expect(getByText('Home')).toBeTruthy();
    expect(getByText('Leads')).toBeTruthy();
    expect(getByText('Activities')).toBeTruthy();
    expect(getByText('Inbox')).toBeTruthy();
    expect(getByText('Contacts')).toBeTruthy();

    fireEvent.press(getByRole('tab', { name: 'Leads' }));
    expect(emit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'leads-2',
      canPreventDefault: true,
    });
    expect(navigate).toHaveBeenCalledWith('leads');
  });

  it('orders Home -> Activities -> Leads -> Deals -> Contacts -> Company -> Inventory -> Bookings -> Inbox without standalone accounts or rental-field tabs', () => {
    const tabNames = TABS_CONFIG.map((t) => t.name);
    expect(tabNames).not.toContain('rental-field');
    expect(tabNames).not.toContain('accounts');

    const unsortedRoutes = [...routes].reverse();
    const { getAllByRole } = render(
      <CustomTabBar
        state={{ index: 0, routes: unsortedRoutes }}
        descriptors={descriptors}
        navigation={{ navigate: jest.fn(), emit: jest.fn(() => ({ defaultPrevented: false })) }}
      />
    );

    const tabs = getAllByRole('tab');
    const labels = tabs.map((t: any) => t.props.accessibilityLabel);
    expect(labels.slice(0, 9)).toEqual([
      'Home',
      'Activities',
      'Leads',
      'Deals',
      'Contacts',
      'Company',
      'Inventory',
      'Bookings',
      'Inbox',
    ]);
  });

  it('renders cleanly in Black/Dark theme (#121212)', () => {
    mockUseTheme.mockReturnValue({
      isDarkMode: true,
      theme: {
        background: '#121212',
        card: '#181818',
        border: 'rgba(255,255,255,0.10)',
        text: '#FFFFFF',
        textLight: '#94A3B8',
        primary: '#60A5FA',
      },
    });

    const { getByText } = render(
      <CustomTabBar
        state={{ index: 5, routes }}
        descriptors={descriptors}
        navigation={{ navigate: jest.fn(), emit: jest.fn(() => ({ defaultPrevented: false })) }}
      />
    );

    expect(getByText('Activities')).toBeTruthy();
    expect(getByText('Inbox')).toBeTruthy();
  });
});
