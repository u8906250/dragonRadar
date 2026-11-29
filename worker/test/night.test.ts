import { describe, expect, it } from 'vitest';
import { cleanVenues, importNightShops, nightPostId, nightPostText } from '../src/night';

describe('市民之夜直播派對地點', () => {
  it('留下有名稱、座標的地點，型別不認得的當觀看點', () => {
    const v = cleanVenues({
      venues: [
        { id: 'v-1', type: 'shop', name: '角公園咖啡', area: '大同', address: '台北市大同區太原路131號2樓', note: '', capacity: '35人', lat: 25.053105, lng: 121.516094 },
        { id: 'v-2', type: 'office', name: '某某服務處', area: '中山', address: '臺北市中山區長春路107號', note: '', capacity: '', lat: '25.05', lng: '121.53' },
        { id: 'v-3', type: 'party', name: '沒寫型別', lat: 25.04, lng: 121.5, capacity: 50 },
        { id: 'v-1', type: 'shop', name: '重複的', lat: 25, lng: 121.5 },
        { id: 'v-4', type: 'shop', name: '', lat: 25, lng: 121.5 },
        { id: 'v-5', type: 'shop', name: '座標錯的', lat: 0, lng: 0 },
        null,
      ],
    });
    expect(v.map((x) => [x.id, x.type])).toEqual([
      ['v-1', 'shop'],
      ['v-2', 'office'],
      ['v-3', 'shop'],
    ]);
    expect(v[0]).toMatchObject({ name: '角公園咖啡', area: '大同', capacity: '35人', lat: 25.053105 });
    expect(v[1].lat).toBe(25.05);
    expect(v[2].capacity).toBe('50');
  });
  it('格式不對回傳空的', () => {
    expect(cleanVenues(null)).toEqual([]);
    expect(cleanVenues({ venues: 'x' })).toEqual([]);
    expect(cleanVenues([])).toEqual([]);
  });
});

describe('市民之夜的店家放到台派雷達', () => {
  const venues = [
    { id: 'v-1', type: 'shop', name: '角公園咖啡', area: '大同', address: '台北市大同區太原路131號2樓', note: '', capacity: '35人', lat: 25.053105, lng: 121.516094 },
    { id: 'v-2', type: 'office', name: '某某服務處', area: '中山', address: '臺北市中山區長春路107號', note: '', capacity: '', lat: 25.05, lng: 121.53 },
    { id: 'v-3', type: 'shop', name: '小酒館', area: '大安', address: '台北市大安區某路1號', note: '', capacity: '20', lat: 25.03, lng: 121.54 },
    { id: 'v-4', type: 'shop', name: '跳過的店', area: '信義', address: '台北市信義區某路2號', note: '', capacity: '', lat: 25.03, lng: 121.56 },
    { id: 'v-5', type: 'shop', name: '放過了', area: '中正', address: '台北市中正區某路3號', note: '', capacity: '', lat: 25.04, lng: 121.51 },
  ];
  const env = {
    DB: {
      prepare: (q: string) => ({
        bind: (...b: unknown[]) => ({
          async first() {
            if (/FROM settings/.test(q)) return { value: JSON.stringify(venues), updated_at: 1795780000 };
            if (/FROM events e WHERE e.post_id/.test(q)) return b[0] === nightPostId('v-5') ? { id: 99 } : null;
            return null;
          },
        }),
      }),
    },
  } as never;
  const isType = (v: unknown): v is string => typeof v === 'string' && ['cafe', 'bar', 'other'].includes(v);

  it('只放店家，照給的類型，跳過、放過的、已經有的另外列', async () => {
    const inserted: Array<[string, string]> = [];
    const r = await importNightShops(env, { types: { 'v-1': 'cafe', 'v-3': 'bar' }, skip: ['v-4'] }, 1795800000, {
      isType,
      findSame: async () => null,
      insert: async (postId, v, type) => {
        inserted.push([postId, type]);
        return v.id === 'v-3' ? { eventId: null, dupOf: 7 } : { eventId: 11, dupOf: null };
      },
    });
    expect(r.results.map((x) => [x.id, x.result])).toEqual([
      ['v-1', 'added'],
      ['v-3', 'duplicate'],
      ['v-4', 'skipped'],
      ['v-5', 'exists'],
    ]);
    expect(inserted).toEqual([
      ['night-v-1.taipai', 'cafe'],
      ['night-v-3.taipai', 'bar'],
    ]);
  });
  it('dry 不寫入，只看雷達上有沒有同一家；類型不對的不放', async () => {
    let wrote = false;
    const r = await importNightShops(env, { dry: true, types: { 'v-1': 'cafe', 'v-3': 'nope' } }, 1795800000, {
      isType,
      findSame: async (title) => (title === '跳過的店' ? 5 : null),
      insert: async () => {
        wrote = true;
        return { eventId: 1, dupOf: null };
      },
    });
    expect(wrote).toBe(false);
    expect(r.results.map((x) => [x.id, x.result, x.dupOf])).toEqual([
      ['v-1', 'added', undefined],
      ['v-3', 'bad_type', undefined],
      ['v-4', 'duplicate', 5],
      ['v-5', 'exists', undefined],
    ]);
  });
  it('貼文內容寫來源和可容納人數', () => {
    expect(nightPostText(cleanVenues({ venues })[0])).toBe('角公園咖啡：2026/11/27 市民之夜（選前之夜）直播派對的店家觀看點，可容納 35人。地址：台北市大同區太原路131號2樓。資料：選前之夜直播派對地圖（洋流好店）');
  });
});
