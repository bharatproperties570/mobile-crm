import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storage } from '@/services/storage';
import {
  BIOMETRIC_PREF_KEY,
  authenticateWithBiometrics,
  clearBiometricPreference,
  getBiometricCapability,
  getBiometricPreference,
  setBiometricPreference,
  subscribeBiometricPreference,
} from '../biometricAuth.service';

const mockHasHardware = jest.fn();
const mockIsEnrolled = jest.fn();
const mockSupportedTypes = jest.fn();
const mockAuthenticate = jest.fn();

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2 },
  hasHardwareAsync: (...args: any[]) => mockHasHardware(...args),
  isEnrolledAsync: (...args: any[]) => mockIsEnrolled(...args),
  supportedAuthenticationTypesAsync: (...args: any[]) => mockSupportedTypes(...args),
  authenticateAsync: (...args: any[]) => mockAuthenticate(...args),
}));

jest.mock('@/services/storage', () => {
  const store = new Map<string, string>();
  return {
    storage: {
      getItem: jest.fn(async (k: string) => store.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        store.set(k, v);
      }),
      deleteItem: jest.fn(async (k: string) => {
        store.delete(k);
      }),
      _reset: () => store.clear(),
    },
  };
});

describe('biometricAuth.service', () => {
  const origOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    (storage as any)._reset();
    await AsyncStorage.clear();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: origOs, configurable: true });
  });

  it('detects Fingerprint capability cleanly on enrolled Android hardware', async () => {
    mockHasHardware.mockResolvedValue(true);
    mockIsEnrolled.mockResolvedValue(true);
    mockSupportedTypes.mockResolvedValue([1]);

    const cap = await getBiometricCapability();
    expect(cap).toEqual({
      supported: true,
      hardwareAvailable: true,
      enrolled: true,
      label: 'Fingerprint',
      reason: undefined,
    });
  });

  it('reports unsupported cleanly when biometrics are not enrolled', async () => {
    mockHasHardware.mockResolvedValue(true);
    mockIsEnrolled.mockResolvedValue(false);
    mockSupportedTypes.mockResolvedValue([1]);

    const cap = await getBiometricCapability();
    expect(cap.supported).toBe(false);
    expect(cap.hardwareAvailable).toBe(true);
    expect(cap.enrolled).toBe(false);
    expect(cap.reason).toMatch(/not enrolled|enrolled/i);
  });

  it('authenticates via expo-local-authentication and handles user cancellation safely', async () => {
    mockAuthenticate.mockResolvedValueOnce({ success: true });
    expect(await authenticateWithBiometrics('Unlock CRM')).toEqual({ success: true });

    mockAuthenticate.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    const cancelled = await authenticateWithBiometrics('Unlock CRM');
    expect(cancelled.success).toBe(false);
    expect(cancelled.error).toMatch(/cancel/i);
  });

  it('persists preference, notifies subscribers, and clears on logout cleanup', async () => {
    const events: boolean[] = [];
    const unsub = subscribeBiometricPreference((val) => events.push(val));

    expect(await getBiometricPreference()).toBe(false);
    await setBiometricPreference(true);
    expect(await getBiometricPreference()).toBe(true);
    expect(await AsyncStorage.getItem(BIOMETRIC_PREF_KEY)).toBe('true');

    await clearBiometricPreference();
    expect(await getBiometricPreference()).toBe(false);
    expect(events).toEqual([true, false]);
    unsub();
  });
});
