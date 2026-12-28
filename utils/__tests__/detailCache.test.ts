import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearDetailCacheForTests,
  getDetailMemoryCache,
  getSeededDetailEntity,
  isDetailCacheFresh,
  makeDetailStorageKey,
  readDetailSnapshot,
  seedDetailEntity,
  writeDetailSnapshot,
} from '../detailCache';

describe('detailCache', () => {
  beforeEach(async () => {
    clearDetailCacheForTests();
    await AsyncStorage.clear();
  });

  it('hydrates seeded list entity synchronously in O(1)', () => {
    seedDetailEntity('deal', 'deal-1', { _id: 'deal-1', unitNo: 'A-101', projectName: 'Skyline' });
    const seeded = getSeededDetailEntity<any>('deal', 'deal-1');
    expect(seeded).toEqual({ _id: 'deal-1', unitNo: 'A-101', projectName: 'Skyline' });
  });

  it('persists snapshots to memory LRU and AsyncStorage and rehydrates cold memory from disk', async () => {
    const snapshot = { lead: { _id: 'lead-1', firstName: 'Aarav' }, activities: [{ _id: 'act-1' }] };
    await writeDetailSnapshot('lead', 'lead-1', snapshot);

    const hot = getDetailMemoryCache<typeof snapshot>('lead', 'lead-1');
    expect(hot?.data).toEqual(snapshot);
    expect(isDetailCacheFresh(hot?.updatedAt)).toBe(true);

    // Clear RAM and verify AsyncStorage fallback warms RAM again
    clearDetailCacheForTests();
    const rawDisk = await AsyncStorage.getItem(makeDetailStorageKey('lead', 'lead-1'));
    expect(rawDisk).toBeTruthy();

    const fromDisk = await readDetailSnapshot<typeof snapshot>('lead', 'lead-1');
    expect(fromDisk).toEqual(snapshot);
    expect(getDetailMemoryCache<typeof snapshot>('lead', 'lead-1')?.data).toEqual(snapshot);
  });

  it('evicts oldest entries beyond LRU capacity', () => {
    for (let i = 0; i < 65; i += 1) {
      seedDetailEntity('contact', `c-${i}`, { _id: `c-${i}` });
    }
    expect(getSeededDetailEntity('contact', 'c-0')).toBeNull();
    expect(getSeededDetailEntity('contact', 'c-64')).toEqual({ _id: 'c-64' });
  });
});
