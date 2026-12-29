const mockSecureStore = new Map();

jest.mock(
  '@react-native-async-storage/async-storage',
  () => require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 1,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
  ALWAYS: 3,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 4,
  ALWAYS_THIS_DEVICE_ONLY: 5,
  WHEN_UNLOCKED: 6,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
  getItemAsync: jest.fn(async (key) => (mockSecureStore.has(key) ? mockSecureStore.get(key) : null)),
  setItemAsync: jest.fn(async (key, val) => {
    mockSecureStore.set(key, String(val));
  }),
  deleteItemAsync: jest.fn(async (key) => {
    mockSecureStore.delete(key);
  }),
}));

jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    CryptoDigestAlgorithm: {
      SHA256: 'SHA-256',
      SHA512: 'SHA-512',
    },
    CryptoEncoding: {
      HEX: 'hex',
      BASE64: 'base64',
    },
    getRandomValues: jest.fn((arr) => {
      const buf = nodeCrypto.randomBytes(arr.byteLength);
      new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).set(buf);
      return arr;
    }),
    getRandomBytes: jest.fn((count) => new Uint8Array(nodeCrypto.randomBytes(count))),
    getRandomBytesAsync: jest.fn(async (count) => new Uint8Array(nodeCrypto.randomBytes(count))),
    digestStringAsync: jest.fn(async (algorithm, data, options) => {
      const alg = String(algorithm || 'SHA-256').toLowerCase().replace('-', '');
      const enc = options?.encoding === 'base64' ? 'base64' : 'hex';
      return nodeCrypto.createHash(alg).update(String(data), 'utf8').digest(enc);
    }),
    randomUUID: jest.fn(() => nodeCrypto.randomUUID()),
  };
});

jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: 'standalone',
    expoConfig: {
      extra: {
        eas: {
          projectId: 'test-eas-project-id',
        },
      },
    },
  },
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'notif-id-1'),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => {}),
  setNotificationChannelAsync: jest.fn(async () => {}),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[test]' })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { HIGH: 4 },
}));

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
}));

jest.mock('expo-av', () => ({
  Audio: {
    setAudioModeAsync: jest.fn(async () => {}),
    Sound: {
      createAsync: jest.fn(async () => ({
        sound: {
          playAsync: jest.fn(async () => {}),
          replayAsync: jest.fn(async () => {}),
          unloadAsync: jest.fn(async () => {}),
        },
      })),
    },
  },
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => true),
}));

if (typeof global.__DEV__ === 'undefined') {
  global.__DEV__ = true;
}

jest.mock('@shopify/flash-list', () => {
  const { FlatList } = require('react-native');
  return {
    FlashList: FlatList,
    AnimatedFlashList: FlatList,
  };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
}));

jest.mock('react-native-reanimated', () => {
  const { View, Text } = require('react-native');
  const AnimatedView = (props) => require('react').createElement(View, props, props.children);
  const AnimatedText = (props) => require('react').createElement(Text, props, props.children);
  return {
    __esModule: true,
    default: {
      View: AnimatedView,
      Text: AnimatedText,
      createAnimatedComponent: (Comp) => Comp,
    },
    View: AnimatedView,
    Text: AnimatedText,
    useSharedValue: (init) => ({ value: init }),
    useAnimatedStyle: (fn) => {
      try {
        return fn();
      } catch {
        return {};
      }
    },
    useReducedMotion: () => false,
    withTiming: (toValue, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return toValue;
    },
    withSpring: (toValue, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return toValue;
    },
    withSequence: (...vals) => vals[vals.length - 1],
    withDelay: (_delay, val) => val,
    cancelAnimation: jest.fn(),
    Easing: {
      out: (fn) => fn,
      inOut: (fn) => fn,
      cubic: (t) => t,
      linear: (t) => t,
    },
  };
});
