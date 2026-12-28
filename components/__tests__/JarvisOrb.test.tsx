import React from 'react';
import { PanResponder, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { JARVIS_ORB_POS_KEY, JarvisOrb, clampOrbOffset } from '../jarvis/JarvisOrb';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 20, left: 0, right: 0 }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: { background: '#0F172A', text: '#FFFFFF', card: '#1E293B', border: '#334155' },
  }),
}));

jest.mock('@/services/jarvis.service', () => ({
  __esModule: true,
  default: {
    sendCommand: jest.fn(),
    speak: jest.fn(),
    stopSpeaking: jest.fn(),
    getDailyBriefing: jest.fn(),
    getProactiveSuggestions: jest.fn(),
    getTeamPerformance: jest.fn(),
  },
}));

describe('JarvisOrb Draggable Floating Icon', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('clamps orb drag offsets strictly inside visible safe-area bounds', () => {
    // Screen 400x800, top inset 24, bottom inset 20
    const clampedTopLeft = clampOrbOffset(-5000, -5000, 400, 800, 24, 20);
    expect(clampedTopLeft.x).toBe(-(400 - 58 - 20 - 10));
    expect(clampedTopLeft.y).toBe(-(800 - 58 - 84 - 24 - 10));

    const clampedBottomRight = clampOrbOffset(5000, 5000, 400, 800, 24, 20);
    expect(clampedBottomRight.x).toBe(10);
    expect(clampedBottomRight.y).toBe(64);
  });

  it('restores saved position from AsyncStorage and opens modal on tap', async () => {
    await AsyncStorage.setItem(JARVIS_ORB_POS_KEY, JSON.stringify({ x: -120, y: -200 }));
    const { getByLabelText, getByTestId, getByText } = render(<JarvisOrb />);

    await waitFor(() => {
      const container = getByTestId('jarvis-floating-orb');
      const flat = StyleSheet.flatten(container.props.style);
      expect(flat.transform).toEqual([{ translateX: -120 }, { translateY: -200 }]);
    });

    fireEvent.press(getByLabelText('Jarvis AI Assistant'));
    expect(getByText(/JARVIS \/\/ MOBILE HUD/)).toBeTruthy();
  });

  it('activates pan responder when dragged past threshold and persists clamped offset', async () => {
    let capturedConfig: any = null;
    const origCreate = PanResponder.create;
    const spy = jest.spyOn(PanResponder, 'create').mockImplementation((cfg: any) => {
      capturedConfig = cfg;
      return origCreate(cfg);
    });

    try {
      render(<JarvisOrb />);
      expect(capturedConfig).toBeTruthy();

      expect(capturedConfig.onMoveShouldSetPanResponder({}, { dx: 2, dy: 2 })).toBe(false);
      expect(capturedConfig.onMoveShouldSetPanResponder({}, { dx: -80, dy: -150 })).toBe(true);

      await act(async () => {
        capturedConfig.onPanResponderGrant({}, {});
        capturedConfig.onPanResponderMove({}, { dx: -80, dy: -150 });
        capturedConfig.onPanResponderRelease({}, { dx: -80, dy: -150 });
      });

      const saved = await AsyncStorage.getItem(JARVIS_ORB_POS_KEY);
      expect(saved).toBeTruthy();
      expect(JSON.parse(saved!)).toEqual({ x: -80, y: -150 });
    } finally {
      spy.mockRestore();
    }
  });
});
