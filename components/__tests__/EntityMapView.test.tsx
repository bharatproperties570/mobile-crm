import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import DealsMapView from '../DealsMapView';
import InventoryMapView from '../InventoryMapView';
import { getMapBottomDeckOffset } from '../EntityMapView';

let mockBottomInset = 0;
let mockAndroidMapsKey: string | undefined = 'test-key';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: mockBottomInset, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return {
        android: mockAndroidMapsKey
          ? { config: { googleMaps: { apiKey: mockAndroidMapsKey } } }
          : {},
      };
    },
  },
}));

const mockInjectJavaScript = jest.fn();
jest.mock('react-native-webview', () => {
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    WebView: ReactLib.forwardRef((props: any, ref: any) => {
      ReactLib.useImperativeHandle(ref, () => ({ injectJavaScript: mockInjectJavaScript }));
      return ReactLib.createElement(View, props);
    }),
  };
});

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
    mockAndroidMapsKey = 'test-key';
    mockInjectJavaScript.mockClear();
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

  it('renders interactive OpenStreetMap Leaflet WebView on Android when Google Maps SDK key is absent, handles pin messages & offline fallback', () => {
    const { Platform } = require('react-native');
    const originalOs = Platform.OS;
    Platform.OS = 'android';
    mockAndroidMapsKey = undefined;

    try {
      const onOpenDeal = jest.fn();
      const { getByTestId, getByText, queryByTestId } = render(
        <DealsMapView
          deals={[
            {
              _id: 'd1',
              unitNo: '849',
              projectName: 'Godrej Parkland Estate',
              price: 8225000,
              stage: 'Open',
              intent: 'Sell',
              latitude: 29.99038,
              longitude: 76.88658,
            },
            {
              _id: 'd2',
              unitNo: 'E 31',
              projectName: 'Green Homes',
              price: 10000000,
              stage: 'Negotiation',
              intent: 'Sell',
              latitude: 29.95307,
              longitude: 76.87893,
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

      const webView = getByTestId('entity-leaflet-webview');
      expect(webView.props.source.html).toContain('unpkg.com/leaflet');
      expect(webView.props.source.html).toContain('Godrej Parkland Estate');
      expect(getByTestId('entity-map-bottom-deck')).toBeTruthy();

      // Tapping map pin sends ENTITY_MAP_SELECT via ReactNativeWebView bridge
      fireEvent(webView, 'message', {
        nativeEvent: { data: JSON.stringify({ type: 'ENTITY_MAP_SELECT', id: 'd2' }) },
      });
      expect(getByText('2/2')).toBeTruthy();

      // Tapping first bottom strip chip focuses Leaflet marker via injectJavaScript
      fireEvent.press(getByText(/849/));
      expect(mockInjectJavaScript).toHaveBeenCalledWith(expect.stringContaining('__focusEntityMarker'));

      // Offline tile failure falls back cleanly to coordinate cards
      fireEvent(webView, 'message', {
        nativeEvent: { data: JSON.stringify({ type: 'ENTITY_MAP_ERROR' }) },
      });
      expect(queryByTestId('entity-leaflet-webview')).toBeNull();
      expect(getByText(/Map tiles unavailable right now/)).toBeTruthy();
    } finally {
      Platform.OS = originalOs;
    }
  });
});
