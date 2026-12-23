import { afterEach, describe, expect, it, vi } from 'vitest';
import { locatePlaceForEvent, moduleSpec, planEdited } from '../src/events';
import { ABROAD_RULE, storeAbroad } from '../src/extract';
import { cleanQuery, searchPlaces, worldHit } from '../src/geo-search';
import { cleanWorldAddress, countryOfPlace, foreignAddress } from '../src/geocode';

/** 使用者給的（Google 地圖中文版複製的樣子） */
const PARIS = '8 Rue des Filles du Calvaire, 75003 Paris, 法國';
/** Nominatim 2026-12-19 真的回的 */
const HOUSE = {
  lat: '48.8623386',
  lon: '2.3654236',
  category: 'place',
  type: 'house',
  addresstype: 'place',
  display_name: '8, Rue des Filles du Calvaire, Quartier des Enfants-Rouges, 3rd Arrondissement, Paris, Ile-de-France, Metropolitan France, 75003, France',
  address: { 'ISO3166-2-lvl4': 'FR-IDF' },
};

/** 假的 D1：什麼都查不到；geo-search 的次數是 1 */
const fakeEnv = (): never => {
  const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
  return { DB: { prepare: () => stmt, batch: async () => [{ results: [{ n: 1 }] }, { results: [{ n: 1 }] }] }, NOMINATIM_USER_AGENT: 'test' } as never;
};
/** 假的 Nominatim：只有在法國查、查的是那個門牌才有 */
function mockNominatim(): URL[] {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u);
    asked.push(url);
    const ok = url.hostname === 'nominatim.openstreetmap.org' && url.searchParams.get('countrycodes') === 'fr' && url.searchParams.get('q') === '8 Rue des Filles du Calvaire, 75003 Paris';
    return new Response(JSON.stringify(url.hostname.includes('photon') ? { features: [] } : ok ? [HOUSE] : []));
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

describe('國外的地址（2026-12-19 使用者說要判讀得出巴黎的地址）', () => {
  it('knows the country from the name at the end, or a French postcode before a big city', () => {
    expect(foreignAddress(PARIS)).toBe('FR');
    expect(foreignAddress(null, '8 rue des Filles du Calvaire, 75003 Paris')).toBe('FR');
    expect(countryOfPlace('8 rue des Filles du Calvaire 75003 PARIS')).toBe('FR');
    expect(foreignAddress('10050 S De Anza Blvd, Cupertino, CA 95014')).toBe('US');
    expect(cleanWorldAddress(PARIS)).toBe('8 Rue des Filles du Calvaire, 75003 Paris');
  });
  it('does not take Taiwanese shops and addresses for foreign ones', () => {
    for (const t of ['Little Japan', 'Taste of Thailand', '台北市大安區復興南路一段 100 號', '台北市大安區 Paris 咖啡, 法國', 'Paris Café 75 號', '法國麵包, 永康街 8 號', '75003 Parisian', 'Paris', '', null]) expect(foreignAddress(t), String(t)).toBeNull();
    // 美國德州的巴黎
    expect(foreignAddress('100 Main St, Paris, TX 75460')).toBe('US');
  });
  it('locates a store there without being told the country, only asking for France', async () => {
    const asked = mockNominatim();
    const r = await locatePlaceForEvent(fakeEnv(), '8 Rue des Filles du Calvaire Paris', PARIS, Date.now() + 5000);
    expect(r).toMatchObject({ point: { lat: 48.8623386, lng: 2.3654236 }, approxArea: null, country: 'FR', region: 'FR-IDF' });
    expect(asked.every((u) => u.searchParams.get('countrycodes') === 'fr')).toBe(true);
  }, 15_000);
  it('puts a Paris shop on the radar with its own time zone (hours are local)', async () => {
    mockNominatim();
    const post = { id: 'link-x', module: 'taipai', text: 'x', posted_at: 1_797_000_000, source: 'link' } as never;
    const act = { title: '巴黎小店', startAt: 0, endAt: null, place: PARIS, lat: null, lng: null, storeType: 'cafe', hours: '每天 10:00-18:00' };
    const [it] = await planEdited(fakeEnv(), post, [act as never], [], 1_797_000_000);
    expect(it.plan).toMatchObject({ kind: 'store', lat: 48.8623386, lng: 2.3654236, approx_area: null, tz: 'Europe/Paris', country: 'FR', place_text: PARIS });
    // 自己在雷達上標位置的：時區照地址
    const [pinned] = await planEdited(fakeEnv(), post, [{ ...act, lat: 48.86, lng: 2.36 } as never], [], 1_797_000_000);
    expect(pinned.plan).toMatchObject({ lat: 48.86, tz: 'Europe/Paris' });
    const [tw] = await planEdited(fakeEnv(), post, [{ ...act, place: '永康街', lat: 25.03, lng: 121.53 } as never], [], 1_797_000_000);
    expect(tw.plan).toMatchObject({ tz: null, country: null });
    expect(storeAbroad({}, '10050 S De Anza Blvd, Cupertino, CA 95014').tz).toBe('America/Los_Angeles');
  }, 15_000);
  it('finds it from the search box, in one query', async () => {
    const asked = mockNominatim();
    expect(await searchPlaces(fakeEnv(), PARIS, 25, 121.5, 'ip', 1_797_000_000)).toEqual([{ name: '8 Rue des Filles du Calvaire', area: '75003 Paris, 法國', kind: '門牌', lat: 48.8623386, lng: 2.3654236, km: 0.3 }]);
    expect(asked).toHaveLength(1);
    // 國外的完整地址不會被切掉最後的國名
    const long = `Musée national des arts asiatiques Guimet, ${PARIS}`;
    expect(cleanQuery(long)).toBe(long);
  });
  it('says so when only the street or the city was found', () => {
    const at = { lat: 48.86, lng: 2.36 };
    expect(worldHit(PARIS, 'FR', { ...at, displayName: 'Rue des Filles du Calvaire, Paris, France', approxArea: null })).toMatchObject({ name: 'Rue des Filles du Calvaire', kind: '路' });
    expect(worldHit(PARIS, 'FR', { ...at, displayName: 'Paris, Ile-de-France, France', approxArea: 'Paris, Ile-de-France' })).toMatchObject({ name: 'Paris, Ile-de-France', area: '法國', kind: '地名', km: 10 });
  });
});

describe('判讀說明寫清楚國外的也收（2026-12-20 Claude 把巴黎的店判成不收）', () => {
  it('每個店家、景點雷達的說明都有這一條', () => {
    for (const m of ['taipai', 'books', 'food', 'sights', 'dog'] as const) expect(moduleSpec(m).system, m).toContain(ABROAD_RULE);
  });
});

describe('畫面在國外時查店名（2026-12-23 景點雷達排清邁的規劃）', () => {
  /** Nominatim 2026-12-23 真的回的 */
  const KHAO_SOI = { lat: '18.79533', lon: '98.98329', name: 'Khao Soi Khun Yai', category: 'amenity', type: 'restaurant', address: { country_code: 'th', city: 'Chiang Mai City Municipality', county: 'Mueang Chiang Mai District' } };
  /** photon、nominatim：回什麼；丟錯誤是連不上 */
  function mockBoth(photon: () => Response, nominatim: (u: URL) => Response): URL[] {
    const asked: URL[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      const url = new URL(u);
      asked.push(url);
      return url.hostname.startsWith('photon') ? photon() : nominatim(url);
    });
    return asked;
  }
  /** 記有沒有存進快取 */
  function envSaving(): { env: never; saved: string[] } {
    const saved: string[] = [];
    const DB = {
      prepare: (sql: string) => {
        const st = { bind: () => st, first: async () => null, run: async () => (sql.startsWith('INSERT INTO geo_search ') && saved.push(sql), {}) };
        return st;
      },
      batch: async () => [{ results: [{ n: 1 }] }, { results: [{ n: 1 }] }],
    };
    return { env: { DB, NOMINATIM_USER_AGENT: 'test' } as never, saved };
  }
  afterEach(() => vi.unstubAllGlobals());

  it('Photon 連不上：改用 Nominatim 只找那附近，寫英文名稱和國名', async () => {
    const asked = mockBoth(() => new Response('', { status: 429 }), () => Response.json([KHAO_SOI]));
    const { env, saved } = envSaving();
    expect(await searchPlaces(env, 'Khao Soi Khun Yai', 18.79, 98.98, 'ip', 1_798_000_000)).toEqual([
      { name: 'Khao Soi Khun Yai', area: '泰國 Chiang Mai', kind: '餐廳', lat: 18.79533, lng: 98.98329, km: 0.3 },
    ]);
    expect(asked).toHaveLength(2);
    expect(asked[1].searchParams.get('bounded')).toBe('1');
    expect(asked[1].searchParams.get('countrycodes')).toBeNull();
    expect(asked[1].searchParams.get('accept-language')).toBe('en');
    const [w, n, e, s] = asked[1].searchParams.get('viewbox')!.split(',').map(Number);
    expect(w < 98.98 && e > 98.98 && s < 18.79 && n > 18.79).toBe(true);
    expect(saved).toHaveLength(1);
  });
  it('那附近兩個都連不上：說暫時連不上，不把「沒有」存起來', async () => {
    mockBoth(() => new Response('', { status: 429 }), (u) => (u.searchParams.has('viewbox') ? new Response('', { status: 503 }) : Response.json([])));
    const { env, saved } = envSaving();
    await expect(searchPlaces(env, 'Graph Cafe', 18.79, 98.98, 'ip', 1_798_000_000)).rejects.toMatchObject({ status: 503 });
    expect(saved).toHaveLength(0);
  }, 15_000);
});
