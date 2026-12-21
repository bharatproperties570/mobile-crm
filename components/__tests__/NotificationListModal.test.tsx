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

jest.mock('@/context/NotificationContext', () => ({
  useNotifications: () => ({
    notifications: [
      {
        _id: 'n-1',
        type: 'lead',
        title: 'New Lead Assigned',
        message: 'Asha Sharma requested callback',
        isRead: false,
        createdAt: new Date().toISOString(),
        metadata: { entityType: 'Lead', entityId: 'lead-77' },
      },
    ],
    unreadCount: 1,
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
    expect(getByText('1')).toBeTruthy();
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
});
