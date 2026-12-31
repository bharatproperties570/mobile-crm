import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native', () => {
  const ReactLib = require('react');
  const Platform = {
    OS: 'ios',
    Version: '18.0',
    select: (objs: any) => objs?.ios ?? objs?.default,
  };
  return {
    Platform,
    NativeModules: {},
    TurboModuleRegistry: {
      get: jest.fn(),
      getEnforcing: jest.fn(() => ({})),
    },
    View: (props: any) => ReactLib.createElement('View', props, props.children),
    Text: (props: any) => ReactLib.createElement('Text', props, props.children),
    Modal: (props: any) => (props.visible ? ReactLib.createElement('Modal', props, props.children) : null),
    TouchableOpacity: (props: any) => ReactLib.createElement('TouchableOpacity', props, props.children),
    Pressable: (props: any) => ReactLib.createElement('Pressable', props, props.children),
    ActivityIndicator: () => null,
    FlatList: ({ data, renderItem, keyExtractor, ListEmptyComponent }: any) =>
      Array.isArray(data) && data.length > 0
        ? ReactLib.createElement(
            'FlatList',
            null,
            data.map((item: any, index: number) =>
              ReactLib.createElement(
                ReactLib.Fragment,
                { key: String(keyExtractor ? keyExtractor(item, index) : item?._id || index) },
                renderItem({ item, index })
              )
            )
          )
        : ListEmptyComponent || null,
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (s: any) => s,
    },
  };
});

import { NotificationListModal } from '../NotificationListModal';

const mockPush = jest.fn();
const mockMarkAsRead = jest.fn();
const mockMarkAllAsRead = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    isDarkMode: false,
    theme: {
      card: '#ffffff',
      border: '#e5e7eb',
      text: '#111827',
      textMuted: '#6b7280',
      textSecondary: '#4b5563',
      textLight: '#9ca3af',
      primary: '#2563eb',
      background: '#f9fafb',
    },
  }),
}));

const mockSampleNotifications = [
  {
    _id: 'n-1',
    type: 'lead',
    title: 'New Lead Assigned',
    message: 'Asha Sharma requested callback',
    isRead: false,
    createdAt: new Date().toISOString(),
    metadata: { entityType: 'Lead', entityId: 'lead-77' },
  },
  {
    _id: 'n-match',
    type: 'inventoryMatch',
    title: '88% Match · Anil Kumar',
    message: 'Anil Kumar (9876543210) ↔ #SELL-104 · Unit 17 · Sector 30 (₹85L)',
    link: '/leads/lead-anil?tab=match',
    isRead: false,
    createdAt: new Date().toISOString(),
    metadata: {
      entityType: 'Deal',
      entityId: 'deal-104',
      leadId: 'lead-anil',
      leadName: 'Anil Kumar',
      leadMobile: '9876543210',
      dealId: 'deal-104',
      dealCode: 'SELL-104',
      unitNo: '17',
      projectName: 'Sector 30',
      priceText: '₹85L',
      matchPercent: 88,
      categoryTag: 'match',
    },
  },
];

jest.mock('@/context/NotificationContext', () => ({
  useNotifications: () => ({
    notifications: mockSampleNotifications,
    unreadCount: 2,
    loading: false,
    markAsRead: mockMarkAsRead,
    markAllAsRead: mockMarkAllAsRead,
  }),
}));

describe('NotificationListModal UI & Deep-Link Navigation (M10/M14)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders unread count, marks all as read, and navigates on notification tap', () => {
    const onClose = jest.fn();
    const { getByText } = render(
      <NotificationListModal visible={true} onClose={onClose} />
    );

    expect(getByText('Intelligence Center')).toBeTruthy();
    expect(getByText('2')).toBeTruthy();
    expect(getByText('New Lead Assigned')).toBeTruthy();

    fireEvent.press(getByText('Clear All'));
    expect(mockMarkAllAsRead).toHaveBeenCalledTimes(1);

    fireEvent.press(getByText('New Lead Assigned'));
    expect(mockMarkAsRead).toHaveBeenCalledWith('n-1');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/lead-detail',
      params: { id: 'lead-77' },
    });
  });

  it('displays Match %, lead mobile pill, deal/unit pill, and routes cleanly when tapped', () => {
    const onClose = jest.fn();
    const { getByText, queryByText } = render(
      <NotificationListModal visible={true} onClose={onClose} />
    );

    expect(getByText('88% Match')).toBeTruthy();
    expect(getByText('Anil Kumar · 9876543210')).toBeTruthy();
    expect(getByText('#SELL-104 · Unit 17 · Sector 30 · ₹85L')).toBeTruthy();

    // Filter to Matches only
    fireEvent.press(getByText(/Matches/));
    expect(queryByText('New Lead Assigned')).toBeNull();
    expect(getByText('88% Match · Anil Kumar')).toBeTruthy();

    // Tapping Lead context chip navigates directly to lead-detail
    fireEvent.press(getByText('Anil Kumar · 9876543210'));
    expect(mockMarkAsRead).toHaveBeenCalledWith('n-match');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/lead-detail',
      params: { id: 'lead-anil' },
    });
  });

  it('displays Unit number & Block chip when dealCode is absent (legacy scheduled_match)', () => {
    const legacyHydrated = {
      _id: 'n-unit-1823',
      type: 'scheduled_match',
      title: '60% Match · Anil Kumar',
      message: 'Anil Kumar (9220705960) ↔ Unit 1823-Third Block · Sector 4 Kurukshetra (₹2.65Cr)',
      isRead: false,
      createdAt: new Date().toISOString(),
      metadata: {
        leadId: 'lead-anil',
        leadName: 'Anil Kumar',
        leadMobile: '9220705960',
        dealId: 'deal-1823',
        unitNo: '1823',
        block: 'Third Block',
        projectName: 'Sector 4 Kurukshetra',
        priceText: '₹2.65Cr',
        matchPercent: 60,
        categoryTag: 'match',
      },
    };
    mockSampleNotifications.push(legacyHydrated as any);
    try {
      const { getByText } = render(
        <NotificationListModal visible={true} onClose={jest.fn()} />
      );
      expect(getByText('Unit 1823 (Third Block) · Sector 4 Kurukshetra · ₹2.65Cr')).toBeTruthy();
    } finally {
      mockSampleNotifications.pop();
    }
  });
});
