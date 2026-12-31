import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { clearRuntimeAuthFallback, storage } from '../storage';

describe('storage SecureStore deduplication & timeout fallback', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    (Platform as any).OS = 'android';
    clearRuntimeAuthFallback();
  });

  it('deduplicates concurrent reads for authToken into a single SecureStore call', async () => {
    let resolveRead!: (v: string | null) => void;
    const spy = jest.spyOn(SecureStore, 'getItemAsync').mockImplementation(
      () =>
        new Promise((res) => {
          resolveRead = res;
        })
    );

    const p1 = storage.getItem('authToken');
    const p2 = storage.getItem('authToken');
    const p3 = storage.getItem('authToken');
    expect(spy).toHaveBeenCalledTimes(1);

    resolveRead('jwt-concurrent-123');
    await expect(Promise.all([p1, p2, p3])).resolves.toEqual([
      'jwt-concurrent-123',
      'jwt-concurrent-123',
      'jwt-concurrent-123',
    ]);
  });

  it('returns runtime fallback only when SecureStore read times out, and respects explicit delete', async () => {
    await storage.setItem('authToken', 'jwt-live-abc');

    jest.useFakeTimers();
    jest.spyOn(SecureStore, 'getItemAsync').mockImplementation(() => new Promise(() => {}));

    const timedOutRead = storage.getItem('authToken');
    jest.advanceTimersByTime(8100);
    await expect(timedOutRead).resolves.toBe('jwt-live-abc');

    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(null);
    await expect(storage.getItem('authToken')).resolves.toBeNull();
  });
});
