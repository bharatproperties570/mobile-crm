import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import DealsMapView from '../DealsMapView';
import InventoryMapView from '../InventoryMapView';
import { getMapBottomDeckOffset } from '../EntityMapView';

let mockBottomInset = 0;

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: mockBottomInset, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { android: { config: { googleMaps: { apiKey: 'test-key' } } } } },
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('@/components/MapComponent', () => {
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    MapView: ({ children, style }: any) => ReactLib.createElement(View, { style }, children),
    Marker: ({ children }: any) => ReactLib.createElement(View, null, children),
  };
});

const lightTheme = {
  background: '#F8FAFC',
  card: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
};

describe('DealsMapView & InventoryMapView Bottom Deck Clearance', () => {
  beforeEach(() => {
    mockBottomInset = 0;
  });

  it('computes floating deck clearance above CustomTabBar (66px + bottomOffset + 12px gap)', () => {
    expect(getMapBottomDeckOffset(0)).toBe(90);
    expect(getMapBottomDeckOffset(12)).toBe(90);
    expect(getMapBottomDeckOffset(34)).toBe(112);
  });

  it('positions DealsMapView bottom preview card cleanly above main menu', () => {
    const onOpenDeal = jest.fn();
    const { getByTestId, getByText } = render(
      <DealsMapView
        deals={[
          {
            _id: 'd1',
            unitNo: 'D-101',
            projectName: 'Skyline Sector 29',
            price: 15000000,
            stage: 'Quote',
            intent: 'Sell',
            latitude: 29.9695,
            longitude: 76.8783,
          },
          {
            _id: 'd2',
            unitNo: 'D-102',
            projectName: 'Alpha City',
            price: 20000000,
            stage: 'Open',
            intent: 'Rent',
            latitude: 29.975,
            longitude: 76.882,
          },
        ]}
        theme={lightTheme}
        isDark={false}
        accentColor="#2563EB"
        resolveLabel={(v) => String(v || '')}
        onOpenDeal={onOpenDeal}
        onSwitchToList={jest.fn()}
      />
    );

    const deck = getByTestId('entity-map-bottom-deck');
    const flat = StyleSheet.flatten(deck.props.style);
    expect(flat.bottom).toBe(90);
    expect(getByText('1/2')).toBeTruthy();

    fireEvent.press(getByText('Open'));
    expect(onOpenDeal).toHaveBeenCalledWith(expect.objectContaining({ _id: 'd1' }), expect.any(Object));
  });

  it('positions InventoryMapView bottom preview card above safe-area bottom menu on notched devices', () => {
    mockBottomInset = 34;
    const onOpenInventory = jest.fn();
    const { getByTestId, getByText } = render(
      <InventoryMapView
        items={[
          {
            _id: 'inv-1',
            unitNumber: 'A-204',
            projectName: 'Emerald Greens',
            status: 'Available',
            latitude: 29.9695,
            longitude: 76.8783,
          },
        ]}
        theme={lightTheme}
        isDark={false}
        accentColor="#2563EB"
        getLookupValue={(_t, v) => String(v || '')}
        onOpenInventory={onOpenInventory}
        onSwitchToList={jest.fn()}
      />
    );

    const deck = getByTestId('entity-map-bottom-deck');
    const flat = StyleSheet.flatten(deck.props.style);
    expect(flat.bottom).toBe(112);

    fireEvent.press(getByText('Open'));
    expect(onOpenInventory).toHaveBeenCalledWith(expect.objectContaining({ _id: 'inv-1' }), expect.any(Object));
  });
});
