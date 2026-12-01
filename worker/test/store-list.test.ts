import { describe, expect, it } from 'vitest';
import { cleanListStores, importListStores, listPermalink, listPostId, listPostText, MAX_LIST_STORES, type ListImportDeps, type ListStore } from '../src/storeList';

describe('台派店家名單放到台派雷達', () => {
  it('只收有代碼、店名、地址的，帳號只能是英數字', () => {
    const s = cleanListStores({
      stores: [
        { key: 'cafe.a', name: ' 咖啡 A ', handle: 'cafe.a', address: '台北市大安區某路1號', type: 'cafe', hours: '每天 10:00–18:00', hoursFrom: 'Google 地圖' },
        { key: 'cafe.a', name: '重複的', address: '台北市大安區某路2號' },
        { key: 'x y', name: '代碼不對', address: '台北市' },
        { key: 'b', name: '', address: '台北市大安區某路3號' },
        { key: 'c', name: '沒地址', address: '' },
        { key: 'd', name: '帳號不對', handle: '<script>', address: '台北市大安區某路4號' },
        { key: 'e', name: '沒類型', address: '台北市大安區某路5號' },
        null,
      ],
    });
    expect(s.map((x) => x.key)).toEqual(['cafe.a', 'e']);
    expect(s[0]).toMatchObject({ name: '咖啡 A', handle: 'cafe.a', hours: '每天 10:00–18:00', hoursFrom: 'Google 地圖' });
    expect(s[1]).toMatchObject({ handle: null, type: 'other', hours: null, hoursFrom: null });
    expect(cleanListStores({ stores: Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, name: 'n', address: 'a' })) })).toHaveLength(MAX_LIST_STORES);
    expect(cleanListStores(null)).toEqual([]);
  });
  it('原文連到 Threads 個人頁，貼文寫地址是網路查的', () => {
    const s: ListStore = { key: 'shop.x-2', name: '某店', handle: 'shop.x', address: '台北市中正區某路1號', type: 'cafe', hours: null, hoursFrom: null };
    expect(listPostId(s.key)).toBe('list-shop.x-2.taipai');
    expect(listPermalink(s)).toBe('https://www.threads.com/@shop.x');
    expect(listPermalink({ ...s, handle: null })).toBeNull();
    expect(listPostText(s)).toContain('網路搜尋查到的');
  });

  const deps = (over: Partial<ListImportDeps> = {}): ListImportDeps & { inserted: string[] } => {
    const inserted: string[] = [];
    return {
      inserted,
      isType: (v: unknown): v is string => typeof v === 'string' && ['cafe', 'other'].includes(v),
      existing: async (postId) => (postId === listPostId('had') ? 7 : null),
      locate: async (address) =>
        address.includes('找不到') ? { point: null, approxArea: null } : { point: { lat: 25.03, lng: 121.5, displayName: address }, approxArea: address.includes('某路') ? null : '台北市大安區' },
      findSame: async (title) => (title === '同一家' ? 42 : null),
      insert: async (postId) => {
        inserted.push(postId);
        return { eventId: 100 + inserted.length, dupOf: null };
      },
      ...over,
    };
  };
  const stores = [
    { key: 'a', name: '新的店', address: '台北市大安區某路1號', type: 'cafe' },
    { key: 'b', name: '只查到區', address: '台北市大安區', type: 'cafe' },
    { key: 'had', name: '放過了', address: '台北市大安區某路2號', type: 'cafe' },
    { key: 'c', name: '同一家', address: '台北市大安區某路3號', type: 'cafe' },
    { key: 'd', name: '地址查不到', address: '找不到的地方', type: 'cafe' },
    { key: 'e', name: '類型不對', address: '台北市大安區某路4號', type: 'zzz' },
  ];

  it('放新的、只查到區的標約略位置，放過的、同一家、查不到、類型不對另外列', async () => {
    const d = deps();
    const r = await importListStores({ stores }, d);
    expect(r.results.map((x) => [x.key, x.result])).toEqual([
      ['a', 'added'],
      ['b', 'added'],
      ['had', 'exists'],
      ['c', 'duplicate'],
      ['d', 'not_found'],
      ['e', 'bad_type'],
    ]);
    expect(r.results[0]).toMatchObject({ eventId: 101, approxArea: null });
    expect(r.results[1]).toMatchObject({ approxArea: '台北市大安區' });
    expect(r.results[3].dupOf).toBe(42);
    expect(d.inserted).toEqual(['list-a.taipai', 'list-b.taipai']);
  });
  it('dry 只回報、不寫入', async () => {
    const d = deps();
    const r = await importListStores({ stores, dry: true }, d);
    expect(r.results.filter((x) => x.result === 'added').map((x) => x.key)).toEqual(['a', 'b']);
    expect(r.results[0].eventId).toBeUndefined();
    expect(d.inserted).toEqual([]);
  });
});
