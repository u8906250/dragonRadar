import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseTwAddress } from '../src/address';
import type { Env } from '../src/env';
import { locatePlaceForEvent } from '../src/events';
import { searchPlaces } from '../src/geo-search';
import { findStores, matchStore, storeAtAddress, type KnownStore } from '../src/knownStores';

/** 查地點時參考台派雷達的店家（2026-12-31 使用者說的） */
const S = (id: number, title: string, place: string, lat: number, lng: number): KnownStore => ({ id, title, place, lat, lng });
const STORES = [
  S(1, '角公園咖啡', '台北市大同區太原路131號2樓', 25.0521, 121.5163),
  S(2, '吾家咖啡・布丁專門店 Famiii Cafe', '新北市汐止區仁愛路59號', 25.0645, 121.6601),
  S(3, '小日子書店', '台中市西區五權西三街1號', 24.1402, 120.6641),
  S(4, '小日子書店', '台南市中西區開山路3巷48號', 22.9918, 120.2065),
  S(5, 'CUP', '台北市中山區赤峰街1號', 25.0533, 121.5195),
  S(6, '厝邊', '高雄市鹽埕區大仁路2號', 22.6245, 120.2845),
];
const at = (...p: string[]): string | null => {
  const m = matchStore(STORES, ...p);
  return m && `${m.store.id}${m.exact ? '' : '?'}`;
};

describe('地點寫的是哪一家店', () => {
  it('整個地點就是店名；縣市、區、樓層、門口不影響', () => {
    for (const p of ['角公園咖啡', '台北市 角公園咖啡 2樓', '大同區角公園咖啡門口', '臺北市大同區 角公園咖啡', '吾家咖啡']) expect(at(p), p).toMatch(/^\d$/);
    expect(at('CUP')).toBe('5');
    // 兩個字、很普通的店名：有寫縣市才算
    expect([at('厝邊'), at('高雄市 厝邊')]).toEqual([null, '6']);
  });
  it('只是裡面有提到的分開標，地圖查不到才用', () => {
    expect(at('國父紀念館（近角公園咖啡）')).toBe('1?');
    expect(at('大稻埕角公園咖啡')).toBe('1?');
  });
  it('縣市、區、分店對不上、擺攤、分不出是哪一家的不用', () => {
    for (const p of ['台中市 角公園咖啡', '台中大里 角公園咖啡', '信義區 角公園咖啡', '角公園咖啡 高雄店', '市民廣場 角公園咖啡攤位', '角公園', '小日子書店', '咖啡廳', '台北車站']) expect(at(p), p).toBeNull();
    expect(at('台南市 小日子書店')).toBe('4');
    // 原文寫了縣市、查詢用的沒寫
    expect(at('小日子書店', '台中 小日子書店')).toBe('3');
  });
  it('同一個門牌：縣市或區要對得上', () => {
    const find = (a: string): number | undefined => storeAtAddress(STORES, parseTwAddress(a)!, null)?.id;
    expect([find('臺北市大同區太原路131號'), find('汐止區仁愛路59號1樓'), find('台北市大安區仁愛路59號'), find('仁愛路59號'), find('台北市大同區太原路131之2號')]).toEqual([1, 2, undefined, undefined, undefined]);
  });
  it('搜尋：店名的一部分也找得到，近的先', () => {
    expect(findStores(STORES, '小日子', { lat: 23, lng: 120.2 }, 3)).toMatchObject({ exact: null, some: [{ id: 4 }, { id: 3 }] });
    expect(findStores(STORES, 'famiii', null, 3).some.map((s) => s.id)).toEqual([2]);
    // 「咖啡」「台北市」這種不列一排店家
    for (const q of ['咖啡', '台北市', '店']) expect(findStores(STORES, q, null, 3).some, q).toEqual([]);
  });
});

/** 假的 D1：店家照 STORES，其他都查不到；geo_search_counts 的次數是 1 */
function fakeEnv(): Env {
  const DB = {
    prepare: (sql: string) => {
      const st = {
        bind: () => st,
        first: async () => null,
        all: async () => ({ results: /p\.module = 'taipai'/.test(sql) ? STORES : [] }),
        run: async () => ({ meta: { changes: 1 } }),
      };
      return st;
    },
    batch: async (list: unknown[]) => list.map(() => ({ results: [{ n: 1 }] })),
  };
  return { DB, NOMINATIM_USER_AGENT: 'test' } as unknown as Env;
}
/** 地圖什麼都查不到，除了 known 裡的名字（Photon、Nominatim 都回同一個） */
function maps(known: Record<string, [number, number]> = {}): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (u: string | URL) => {
    const url = new URL(String(u));
    const q = url.searchParams.get('q') ?? '';
    asked.push(q);
    const hit = Object.entries(known).find(([k]) => q.includes(k));
    if (url.hostname.includes('photon')) return Response.json({ features: hit ? [{ geometry: { coordinates: [hit[1][1], hit[1][0]] }, properties: { type: 'house', osm_key: 'tourism', osm_value: 'attraction', name: hit[0], city: '臺北市' } }] : [] });
    return Response.json(hit ? [{ lat: String(hit[1][0]), lon: String(hit[1][1]), name: hit[0], display_name: `${hit[0]}, 臺北市, 臺灣`, category: 'tourism', type: 'attraction', address: { city: '臺北市' } }] : []);
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

describe('活動的定位', () => {
  const locate = (env: Env, q: string, stores = true) => locatePlaceForEvent(env, q, q, Date.now() + 8000, null, stores);
  it('地點就是台派雷達上的店：直接用那家店的位置，不用問地圖', async () => {
    const asked = maps({ 角公園咖啡: [24, 120.5] });
    expect(await locate(fakeEnv(), '角公園咖啡')).toMatchObject({ point: { lat: 25.0521, lng: 121.5163, displayName: '角公園咖啡' }, approxArea: null });
    expect(asked).toEqual([]);
  });
  it('只是裡面有提到店名：地圖查得到的先用地圖的', async () => {
    maps({ 國父紀念館: [25.04, 121.56] });
    expect((await locate(fakeEnv(), '國父紀念館（近角公園咖啡）')).point).toMatchObject({ lat: 25.04 });
  });
  it('地圖上沒有那個門牌：用同一個門牌的店家', async () => {
    maps();
    expect(await locate(fakeEnv(), '台北市大同區太原路131號')).toMatchObject({ point: { lat: 25.0521 }, approxArea: null });
  }, 20_000);
  it('其他雷達（店家自己）照舊只查地圖', async () => {
    maps();
    expect((await locate(fakeEnv(), '角公園咖啡', false)).point).toBeNull();
  }, 20_000);
});

describe('雷達上的搜尋', () => {
  const search = (q: string, lat = 25.05, lng = 121.52) => searchPlaces(fakeEnv(), q, lat, lng, 'ip', 1_798_600_000);
  it('打店名：店家排最前面，地圖上同名的接著', async () => {
    maps({ 角公園咖啡: [24, 120.5] });
    expect(await search('角公園咖啡')).toMatchObject([{ name: '角公園咖啡', area: '臺北市大同區', kind: '台派店家', lat: 25.0521, km: 0.3 }, { lat: 24 }]);
  });
  it('打店名的一部分：地圖查到的先，店家接在後面', async () => {
    maps({ 角公園: [25.03, 121.5] });
    expect((await search('角公園')).map((h) => h.kind)).toEqual(['', '台派店家'].map((k, i) => (i ? k : expect.any(String))));
  });
  it('地圖只查到名字不像的：店名裡有那幾個字的先', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ features: [{ geometry: { coordinates: [120.68, 24.14] }, properties: { type: 'house', osm_key: 'amenity', osm_value: 'school', name: '日新國小', city: '臺中市' } }] }));
    expect((await search('小日子')).map((h) => h.name)).toEqual(['小日子書店', '小日子書店', '日新國小']);
  });
  it('地圖連不上：有店家就列店家，沒有才說連不上', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    expect((await search('角公園咖啡')).map((h) => h.name)).toEqual(['角公園咖啡']);
    await expect(search('不存在的地方')).rejects.toMatchObject({ status: 503 });
  }, 20_000);
});
