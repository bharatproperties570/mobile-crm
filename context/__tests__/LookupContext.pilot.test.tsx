import React from 'react';
import crypto from 'crypto';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as CrmCryptoBridge from '../../modules/crm-crypto';
import {
  AUTH_ASYNC_DIRTY_KEY,
  AUTH_ASYNC_TX_KEY,
  AUTH_CACHE_DIRTY_KEY,
  AUTH_CACHE_OWNER_KEY,
  AUTH_CREDENTIAL_TX_KEY,
  AuthProvider,
  useAuth,
} from '../AuthContext';
import { LookupProvider, useLookup } from '../LookupContext';
import api from '@/services/api';
import { storage } from '@/services/storage';
import EncryptedCacheService, {
  ENCRYPTED_CACHE_KEY_PREFIX,
  _resetEncryptedCacheForTests,
  buildSecureDekStorageKey,
} from '@/services/encryptedCache.service';
import { _resetPilotCacheAdapterForTests } from '@/services/encryptedCacheAdapter';

const mockFsFiles = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock-docs/',
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: mockFsFiles.has(uri),
    uri,
  })),
  readAsStringAsync: jest.fn(async (uri: string) => {
    if (!mockFsFiles.has(uri)) throw new Error('ENOENT');
    return mockFsFiles.get(uri)!;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockFsFiles.set(uri, String(content));
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFsFiles.delete(uri);
  }),
}));

jest.mock('react-native-call-log', () => ({
  __esModule: true,
  default: { load: jest.fn(async () => []) },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useSegments: () => ['(tabs)'],
  useRootNavigationState: () => ({ key: 'root-key' }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
  set401Callback: jest.fn(),
}));

function createNativeBridgeMock(): CrmCryptoBridge.NativeCrmCryptoModule {
  return {
    encryptAes256Gcm: jest.fn(async (keyB64, ivB64, ptB64, aadB64) => {
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const pt = Buffer.from(ptB64, 'base64');
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      if (aadB64) cipher.setAAD(Buffer.from(aadB64, 'base64'));
      const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
      const tag = cipher.getAuthTag();
      return { ciphertextBase64: ct.toString('base64'), tagBase64: tag.toString('base64') };
    }),
    decryptAes256Gcm: jest.fn(async (keyB64, ivB64, ctB64, tagB64, aadB64) => {
      const key = Buffer.from(keyB64, 'base64');
      const iv = Buffer.from(ivB64, 'base64');
      const ct = Buffer.from(ctB64, 'base64');
      const tag = Buffer.from(tagB64, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      if (aadB64) decipher.setAAD(Buffer.from(aadB64, 'base64'));
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      return pt.toString('base64');
    }),
  };
}

function mockLookupApiResponses(opts: {
  cityLabel: string;
  configTitle?: string;
  delayLookupsMs?: number;
  deferredLookups?: Promise<any>;
}) {
  (api.get as jest.Mock).mockImplementation(async (url: string) => {
    if (url === '/auth/me') {
      return { data: { success: true, user: { _id: 'user-a', name: 'Agent A' } } };
    }
    if (url === '/lookups') {
      if (opts.deferredLookups) {
        return opts.deferredLookups;
      }
      if (opts.delayLookupsMs) {
        await new Promise((r) => setTimeout(r, opts.delayLookupsMs));
      }
      return {
        data: {
          status: 'success',
          data: [
            { _id: 'l-city-1', lookup_type: 'City', lookup_value: opts.cityLabel },
          ],
        },
      };
    }
    if (url === '/system-settings/propertyConfig') {
      return { data: { data: { value: { formTitle: opts.configTitle || 'Property Config' } } } };
    }
    if (url === '/system-settings/masterFields') {
      return { data: { data: { value: { version: opts.cityLabel } } } };
    }
    if (url === '/system-settings/leadMasterFields') {
      return { data: { data: { value: { stageSet: opts.cityLabel } } } };
    }
    if (url === '/system-settings/dealMasterFields') {
      return { data: { data: { value: { dealStageSet: opts.cityLabel } } } };
    }
    return { data: { success: false } };
  });
}

describe('LookupContext Encrypted Cache Pilot Integration (M16-R2.28 WP5)', () => {
  let bridgeSpy: jest.SpyInstance;

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthProvider>
      <LookupProvider>{children}</LookupProvider>
    </AuthProvider>
  );

  beforeEach(async () => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockReset();
    (api.post as jest.Mock).mockReset();
    _resetPilotCacheAdapterForTests();
    _resetEncryptedCacheForTests();
    mockFsFiles.clear();
    await AsyncStorage.clear();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    await storage.deleteItem('authToken');
    await storage.deleteItem('refreshToken');
    await storage.deleteItem('userData');
    await storage.deleteItem(AUTH_CACHE_DIRTY_KEY);
    await storage.deleteItem(AUTH_CACHE_OWNER_KEY);
    await storage.deleteItem(AUTH_CREDENTIAL_TX_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_DIRTY_KEY);
    await AsyncStorage.removeItem(AUTH_ASYNC_TX_KEY);
    await storage.deleteItem(buildSecureDekStorageKey('user-a'));
    await storage.deleteItem(buildSecureDekStorageKey('user-b'));
    bridgeSpy = jest
      .spyOn(CrmCryptoBridge, 'getNativeCrmCryptoModule')
      .mockReturnValue(createNativeBridgeMock());
  });

  afterEach(() => {
    bridgeSpy.mockRestore();
  });

  it('handles login first cache write, warm encrypted cache read on restart, and zero plaintext storage', async () => {
    mockLookupApiResponses({ cityLabel: 'Gurugram Secret' });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const session1 = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(session1.result.current.auth.loading).toBe(false));

    await act(async () => {
      await session1.result.current.auth.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });

    await waitFor(() =>
      expect(session1.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Gurugram Secret')
    );
    expect(session1.result.current.lookup.propertyConfig).toEqual({ formTitle: 'Property Config' });
    expect(session1.result.current.lookup.masterFields).toEqual({ version: 'Gurugram Secret' });

    // Verify encrypted keys exist and NO legacy plaintext @cache_* keys exist
    const allKeys = await AsyncStorage.getAllKeys();
    expect(allKeys.some((k) => k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`))).toBe(true);
    expect(allKeys.some((k) => k.startsWith('@cache_'))).toBe(false);
    for (const key of allKeys) {
      const raw = await AsyncStorage.getItem(key);
      expect(raw || '').not.toContain('Gurugram Secret');
    }

    session1.unmount();

    // Cold restart with deferred API fetch -> warm encrypted cache renders immediately before API resolves
    let resolveDelayedLookups!: (v: any) => void;
    const delayedLookupsPromise = new Promise((res) => {
      resolveDelayedLookups = res;
    });

    (api.get as jest.Mock).mockImplementation(async (url: string) => {
      if (url === '/auth/me') {
        return { data: { success: true, user: { _id: 'user-a', name: 'Agent A' } } };
      }
      if (url === '/lookups') {
        return delayedLookupsPromise;
      }
      return { data: { data: { value: { updated: true } } } };
    });

    const session2 = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() =>
      expect(session2.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Gurugram Secret')
    );
    expect(session2.result.current.lookup.loading).toBe(false);

    // Resolve API refresh -> updates to fresh API data
    await act(async () => {
      resolveDelayedLookups({
        data: { status: 'success', data: [{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Noida Refreshed' }] },
      });
    });

    await waitFor(() =>
      expect(session2.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Noida Refreshed')
    );
    session2.unmount();
  });

  it('refreshes expired encrypted cache cleanly without falling back to stale plaintext', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockLookupApiResponses({ cityLabel: 'Initial City' });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const session1 = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(session1.result.current.auth.loading).toBe(false));

    await act(async () => {
      await session1.result.current.auth.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });
    await waitFor(() =>
      expect(session1.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Initial City')
    );

    // Force every encrypted value envelope to appear expired
    const allKeys = await AsyncStorage.getAllKeys();
    for (const k of allKeys) {
      if (k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`)) {
        const raw = await AsyncStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          parsed.exp = Date.now() - 10_000;
          await AsyncStorage.setItem(k, JSON.stringify(parsed));
        }
      }
    }

    // Plant stale legacy plaintext to prove expired path refuses plaintext fallback
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Stale Legacy City' }]));

    mockLookupApiResponses({ cityLabel: 'Fresh Post-Expiry City' });
    await act(async () => {
      await session1.result.current.lookup.refreshLookups();
    });

    await waitFor(() =>
      expect(session1.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Fresh Post-Expiry City')
    );
    warnSpy.mockRestore();
    session1.unmount();
  });

  it('survives encryption/storage failure cleanly without losing UI data or deleting unmigrated legacy cache', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const legacy = [{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Legacy Unmigrated' }];
    // Seed existing pre-upgrade signed-in session (cold restart via checkAuth) + legacy cache
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify(legacy));

    bridgeSpy.mockReturnValue(null);
    mockLookupApiResponses({ cityLabel: 'Live API City' });

    const session = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(session.result.current.auth.isAuthenticated).toBe(true));

    await waitFor(() =>
      expect(session.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Live API City')
    );
    // Legacy key was NOT deleted when encryption failed during migration/write
    expect(await AsyncStorage.getItem('@cache_lookups')).toBe(JSON.stringify(legacy));
    warnSpy.mockRestore();
    session.unmount();
  });

  it('isolates accounts across logout, same-account re-login, account switch, and stale in-flight responses', async () => {
    mockLookupApiResponses({ cityLabel: 'User A City' });
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true } });

    const session = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(session.result.current.auth.loading).toBe(false));

    // 1. User A logs in
    await act(async () => {
      await session.result.current.auth.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });
    await waitFor(() =>
      expect(session.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('User A City')
    );

    // 2. Logout clears in-memory lookup state immediately and wipes encrypted cache + DEK
    await act(async () => {
      const res = await session.result.current.auth.logout(true);
      expect(res.success).toBe(true);
    });
    expect(session.result.current.lookup.lookups).toEqual([]);
    expect(session.result.current.lookup.propertyConfig).toBeNull();
    expect(session.result.current.lookup.masterFields).toBeNull();
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeNull();

    // 3. Same-account re-login uses fresh DEK + API data and ignores any injected plaintext
    await AsyncStorage.setItem('@cache_lookups', JSON.stringify([{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Poison Plaintext' }]));
    mockLookupApiResponses({ cityLabel: 'User A Re-login City' });
    await act(async () => {
      await session.result.current.auth.login('jwt-a2', 'ref-a2', { _id: 'user-a', name: 'Agent A' });
    });
    await waitFor(() =>
      expect(session.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('User A Re-login City')
    );

    // 4. Stale in-flight API fetch from User A cannot overwrite User B during account switch
    let resolveStaleUserAFetch!: (v: any) => void;
    const stalePromise = new Promise((res) => {
      resolveStaleUserAFetch = res;
    });
    (api.get as jest.Mock).mockImplementation(async (url: string) => {
      if (url === '/lookups') return stalePromise;
      return { data: { data: { value: { tag: 'stale-A' } } } };
    });

    // Kick off User A refresh that hangs in-flight
    act(() => {
      void session.result.current.lookup.refreshLookups();
    });

    // Switch directly from User A to User B while User A's API request is still pending
    mockLookupApiResponses({ cityLabel: 'User B Only City' });
    await act(async () => {
      await session.result.current.auth.login('jwt-b', 'ref-b', { _id: 'user-b', name: 'Agent B' });
    });

    await waitFor(() =>
      expect(session.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('User B Only City')
    );

    // Now resolve the stale User A API request — must be ignored cleanly
    await act(async () => {
      resolveStaleUserAFetch({
        data: { status: 'success', data: [{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Leaked Stale A' }] },
      });
    });

    expect(session.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('User B Only City');
    const cachedB = await EncryptedCacheService.getJson<any[]>('pilot.lookups.catalog.v1', {
      userId: 'user-b',
      sessionGeneration: session.result.current.auth.sessionGeneration,
    });
    expect(cachedB?.[0]?.lookup_value).toBe('User B Only City');
    session.unmount();
  });

  it('recovers cleanly from missing DEK and corrupted ciphertext without failing UI or serving stale plaintext', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockLookupApiResponses({ cityLabel: 'Initial Valid' });

    const session1 = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(session1.result.current.auth.loading).toBe(false));

    await act(async () => {
      await session1.result.current.auth.login('jwt-a', 'ref-a', { _id: 'user-a', name: 'Agent A' });
    });
    await waitFor(() =>
      expect(session1.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Initial Valid')
    );

    // Case A: Corrupt all encrypted envelopes for User A
    const keysBeforeCorrupt = await AsyncStorage.getAllKeys();
    for (const k of keysBeforeCorrupt) {
      if (k.startsWith(`${ENCRYPTED_CACHE_KEY_PREFIX}u_user-a_`)) {
        const raw = await AsyncStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          parsed.ct = 'AAAA'; // tampered ciphertext (AUTH_TAG_FAILED / size mismatch)
          await AsyncStorage.setItem(k, JSON.stringify(parsed));
        }
      }
    }

    mockLookupApiResponses({ cityLabel: 'Recovered After Tamper' });
    await act(async () => {
      await session1.result.current.lookup.refreshLookups();
    });
    await waitFor(() =>
      expect(session1.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Recovered After Tamper')
    );
    session1.unmount();

    // Case B: Missing DEK across restart -> activateSession purges old ciphertext, mints fresh DEK, fetches fresh from API
    await storage.deleteItem(buildSecureDekStorageKey('user-a'));
    mockLookupApiResponses({ cityLabel: 'Fresh After Missing DEK' });

    const session2 = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() =>
      expect(session2.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Fresh After Missing DEK')
    );
    expect(await storage.getItem(buildSecureDekStorageKey('user-a'))).toBeTruthy();

    warnSpy.mockRestore();
    session2.unmount();
  });

  it('migrates legacy cache on same-user cold restart ONLY when durable ownership matches, and rejects unowned legacy upgrade (M16-R2.28.1 WP4)', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // Case A: Same-user cold restart WITH valid AUTH_CACHE_OWNER_KEY === 'user-a'
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await storage.setItem(AUTH_CACHE_OWNER_KEY, 'user-a');
    await AsyncStorage.setItem(
      '@cache_lookups',
      JSON.stringify([{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Owned Legacy City' }])
    );

    let resolveApiA!: (v: any) => void;
    const delayedApiA = new Promise((res) => {
      resolveApiA = res;
    });
    mockLookupApiResponses({ cityLabel: 'Live A', deferredLookups: delayedApiA });

    const ownedSession = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() =>
      expect(ownedSession.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Owned Legacy City')
    );
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    await act(async () => {
      resolveApiA({
        data: { status: 'success', data: [{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Fresh API A' }] },
      });
    });
    await waitFor(() =>
      expect(ownedSession.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Fresh API A')
    );
    ownedSession.unmount();

    // Reset runtime & storage for Case B: Missing AUTH_CACHE_OWNER_KEY (unproven legacy ownership)
    _resetPilotCacheAdapterForTests();
    _resetEncryptedCacheForTests();
    await AsyncStorage.clear();
    await storage.deleteItem(AUTH_CACHE_OWNER_KEY);
    await storage.deleteItem(buildSecureDekStorageKey('user-a'));
    await storage.setItem('authToken', 'jwt-a');
    await storage.setItem('refreshToken', 'ref-a');
    await storage.setItem('userData', JSON.stringify({ _id: 'user-a', name: 'Agent A' }));
    await AsyncStorage.setItem(
      '@cache_lookups',
      JSON.stringify([{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Unowned Legacy City' }])
    );

    let resolveApiB!: (v: any) => void;
    const delayedApiB = new Promise((res) => {
      resolveApiB = res;
    });
    mockLookupApiResponses({ cityLabel: 'Live B', deferredLookups: delayedApiB });

    const unownedSession = renderHook(() => ({ auth: useAuth(), lookup: useLookup() }), { wrapper });
    await waitFor(() => expect(unownedSession.result.current.auth.isAuthenticated).toBe(true));

    // Wait a tick for LookupContext cache read attempt to finish while /lookups API is still pending
    await new Promise((r) => setTimeout(r, 30));
    expect(unownedSession.result.current.lookup.lookups).toEqual([]);
    expect(unownedSession.result.current.lookup.getLookupValue('City', 'l-city-1')).not.toBe('Unowned Legacy City');

    // Resolve API refresh -> UI loads fresh API data cleanly and overwrites/clears stale plaintext
    await act(async () => {
      resolveApiB({
        data: { status: 'success', data: [{ _id: 'l-city-1', lookup_type: 'City', lookup_value: 'Verified Live API City' }] },
      });
    });
    await waitFor(() =>
      expect(unownedSession.result.current.lookup.getLookupValue('City', 'l-city-1')).toBe('Verified Live API City')
    );
    expect(await AsyncStorage.getItem('@cache_lookups')).toBeNull();

    warnSpy.mockRestore();
    unownedSession.unmount();
  });
});
