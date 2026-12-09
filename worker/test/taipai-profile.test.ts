import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPost, profilePlanBetter, storePlanBetter, type PlanItem } from '../src/events';
import { profileCandidates } from '../src/sources/profile';
import { normalizeTaipai } from '../src/taipai';
import { MODULE_TAGS, postTags, storeFeatureTags } from '../src/extract';

describe('台派雷達參考店家帳號的簡介（v1.768）', () => {
  it('checks the author and every tagged account for stores', () => {
    const text = '推薦 @slowcafe 跟 @islandbooks，都很棒';
    // 活動雷達：沒寫店家、發放的字，不看
    expect(profileCandidates(text, 'someone')).toEqual([]);
    expect(profileCandidates(text, 'someone', 3, true)).toEqual(['someone', 'slowcafe', 'islandbooks']);
  });
  it('keeps which fields came from the bio', () => {
    const r = normalizeTaipai({
      is_event: true,
      taipai: true,
      reason: null,
      tags: [],
      events: [
        { name: '慢工咖啡', type: 'cafe', hours: '11:00-20:00', place_text: '師大路 100 號', place_query: null, from_profile: ['hours', 'taipai', 'bogus'], confidence: 0.8 },
        { name: '島嶼書房', type: 'book', hours: null, place_text: '襄陽路', place_query: null, from_profile: [], confidence: 0.8 },
      ],
    });
    expect(r?.events[0].extra?.from_profile).toEqual(['taipai', 'hours']);
    expect(r?.events[1].extra).not.toHaveProperty('from_profile');
  });
  it('prefers the bio result when it adds opening hours to a store', () => {
    const store = (hours: string | null, lat: number | null = 25.02): PlanItem => ({
      group: 0,
      reason: 'planned',
      plan: { kind: 'store', title: '慢工咖啡', item: null, start_at: 1, end_at: 2, place_text: 'x', place_query: 'x', lat, lng: lat === null ? null : 121.5, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: true, until_open: false, extra: JSON.stringify({ type: 'cafe', hours }) },
    });
    expect(profilePlanBetter([store(null)], [store('11:00-20:00')], true)).toBe(true);
    // 活動不比營業時間；讀了簡介反而查不到地點的不用
    expect(profilePlanBetter([store(null)], [store('11:00-20:00')])).toBe(false);
    expect(profilePlanBetter([store(null)], [store('11:00-20:00', null)], true)).toBe(false);
    expect(profilePlanBetter([store('10:00-18:00')], [store('11:00-20:00')], true)).toBe(false);
  });
  it('prefers the bio result when it shows the store is taipai (v1.771)', () => {
    const store = (lat: number | null = 25.02, hours: string | null = null): PlanItem => ({
      group: 0,
      reason: 'planned',
      plan: { kind: 'store', title: '慢工咖啡', item: null, start_at: 1, end_at: 2, place_text: 'x', place_query: 'x', lat, lng: lat === null ? null : 121.5, confidence: 1, all_day: false, spot: false, approx_area: null, end_open: true, until_open: false, extra: JSON.stringify({ type: 'cafe', hours }) },
    });
    const unsure = (items: PlanItem[]) => ({ items, early: 'not_taipai' });
    const sure = (items: PlanItem[]) => ({ items, early: null });
    expect(storePlanBetter(unsure([store()]), sure([store()]))).toBe(true);
    // 讀了簡介反而看不出是台派、或查不到地點了：不用
    expect(storePlanBetter(sure([store()]), unsure([store(25.02, '11:00-20:00')]))).toBe(false);
    expect(storePlanBetter(unsure([store()]), sure([store(null)]))).toBe(false);
    // 一樣看不出是台派：補上營業時間的比較好
    expect(storePlanBetter(unsure([store()]), unsure([store(25.02, '11:00-20:00')]))).toBe(true);
    // 本來說不是店家，讀了簡介看得出店家（還是看不出是台派）
    expect(storePlanBetter({ items: [], early: 'not_event' }, unsure([store()]))).toBe(true);
    expect(storePlanBetter(unsure([store()]), { items: [], early: 'not_event' })).toBe(false);
  });
});

describe('planPost reads the store account bio', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
  const BIO = '<meta property="og:title" content="慢工咖啡 (@slowcafe) • Threads, Say more"><meta property="og:description" content="1,234 Followers • 台派咖啡｜週二至週日 11:00-20:00｜台北市大安區師大路 100 號">';
  /** 假的 AI：有帳號簡介時，營業時間和台派從簡介讀 */
  const ai = {
    run: vi.fn(async (_m: string, opts: { messages: Array<{ content: string }> }) => {
      // 判讀說明本身也寫了「【帳號簡介】」，要看簡介的內容
      const bio = opts.messages.some((x) => x.content.includes('台派咖啡｜'));
      const store = { name: '慢工咖啡', type: 'cafe', hours: bio ? '週二至週日 11:00-20:00' : null, place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', from_profile: bio ? ['taipai', 'hours'] : [], confidence: 0.8 };
      return { response: { is_event: true, taipai: true, reason: null, tags: ['咖啡'], events: [store] } };
    }),
  };
  it('fills the hours from the bio and remembers where they came from', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('https://www.threads.com/@slowcafe')) return new Response(BIO, { status: 200 });
        if (url.includes('nominatim')) return Response.json([{ lat: '25.0251', lon: '121.5288', display_name: '慢工咖啡, 100, 師大路, 大安區, 臺北市, 10647, 臺灣', class: 'amenity', type: 'cafe', category: 'amenity', importance: 0.3, address: { city: '臺北市', suburb: '大安區', road: '師大路', house_number: '100' } }]);
        if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5288, 25.0251] }, properties: { type: 'house', name: '慢工咖啡', street: '師大路', housenumber: '100', city: '臺北市', district: '大安區', country: '臺灣', countrycode: 'TW' } }] });
        return Response.json({ elements: [] });
      }),
    );
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: ai, AI_MODEL: 'm' } as never;
    const post = { id: 'link-x', module: 'taipai', text: '推一家台派咖啡 @slowcafe，在師大路 100 號', posted_at: 1_800_000_000, source: 'link', username: 'someone', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    const it = r.items[0];
    expect(it.plan?.lat).not.toBeNull();
    expect(it.profileHint).toBe('@slowcafe');
    expect(JSON.parse(it.plan!.extra!)).toMatchObject({ hours: '週二至週日 11:00-20:00', from_profile: ['taipai', 'hours'], profile_from: '@slowcafe' });
    // 判讀的時候帶了簡介
    expect(ai.run.mock.calls.some(([, o]) => (o as { messages: Array<{ content: string }> }).messages.some((x) => x.content.includes('台派咖啡｜週二至週日')))).toBe(true);
  }, 60_000);
  it('does not look at accounts when the post already has the hours', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5288, 25.0251] }, properties: { type: 'house', street: '師大路', housenumber: '100', city: '臺北市', district: '大安區' } }] });
      return Response.json({ elements: [] });
    });
    vi.stubGlobal('fetch', fetch);
    const run = vi.fn(async () => ({ response: { is_event: true, taipai: true, reason: null, tags: [], events: [{ name: '慢工咖啡', type: 'cafe', hours: '11:00-20:00', place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', from_profile: ['hours'], confidence: 0.8 }] } }));
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const post = { id: 'link-y', module: 'taipai', text: '台派咖啡 @slowcafe 師大路 100 號，11:00-20:00', posted_at: 1_800_000_000, source: 'link', username: 'someone', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(run).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.some(([u]) => String(u).includes('threads.com'))).toBe(false);
    // 沒給簡介，判讀說「從簡介讀的」不算
    expect(JSON.parse(r.items[0].plan!.extra!)).not.toHaveProperty('from_profile');
  }, 60_000);

  it('reads the author bio when the store post only says 本店 and the AI is unsure (2026-12-09)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('https://www.threads.com/@saladshop')) return new Response('<meta property="og:title" content="Namo (@saladshop) • Threads, Say more"><meta property="og:description" content="321 Followers • 青葉輕食沙拉\n台中市西屯區某某街 23 號">', { status: 200 });
        if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [120.64, 24.17] }, properties: { type: 'house', street: '某某街', housenumber: '23', city: '臺中市', district: '西屯區' } }] });
        return Response.json({ elements: [] });
      }),
    );
    // 假的 AI：沒簡介只知道是「本店」、信心很低；有簡介讀出店名、地址
    const run = vi.fn(async (_m: string, opts: { messages: Array<{ content: string }> }) => {
      const bio = opts.messages.some((x) => x.content.includes('青葉輕食沙拉'));
      const store = bio
        ? { name: '青葉輕食沙拉', type: 'eat', hours: null, place_text: '台中市西屯區某某街 23 號', place_query: '台中市西屯區某某街 23 號', from_profile: ['name', 'place'], confidence: 0.8 }
        : { name: '本店', type: 'other', hours: null, place_text: null, place_query: null, from_profile: [], confidence: 0.3 };
      return { response: { is_event: true, taipai: true, reason: null, taipai_by: '台派表態', tags: [], events: [store] } };
    });
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const post = { id: 'link-w', module: 'taipai', text: '12/7～12/11 供本店顧客消費索取（天佑台灣 水晶貼），請主動索取', posted_at: 1_800_000_000, source: 'link', username: 'saladshop', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(run).toHaveBeenCalledTimes(2);
    expect(r.items[0].plan?.title).toBe('青葉輕食沙拉');
    expect(r.items[0].plan?.lat).not.toBeNull();
    expect(r.items[0].profileHint).toBe('@saladshop');
  }, 60_000);

  /** 地圖查詢、帳號頁：bio 是帳號簡介（null 是讀不到帳號） */
  const stubFetch = (bio: string | null) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('https://www.threads.com/@slowcafe')) return bio ? new Response(bio, { status: 200 }) : new Response('', { status: 404 });
        if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5288, 25.0251] }, properties: { type: 'house', street: '師大路', housenumber: '100', city: '臺北市', district: '大安區' } }] });
        return Response.json({ elements: [] });
      }),
    );
  /** 假的 AI：貼文沒寫台派；簡介寫了「台派咖啡」才算 */
  const unsureAi = () => ({
    run: vi.fn(async (_m: string, opts: { messages: Array<{ content: string }> }) => {
      const bio = opts.messages.some((x) => x.content.includes('台派咖啡｜'));
      const store = { name: '慢工咖啡', type: 'cafe', hours: '11:00-20:00', place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', from_profile: bio ? ['taipai'] : [], confidence: 0.8 };
      return { response: { is_event: true, taipai: bio, reason: bio ? null : '沒寫這家店是台派', tags: ['咖啡'], events: [store] } };
    }),
  });
  const plainPost = { id: 'link-z', module: 'taipai', text: '慢工咖啡 @slowcafe 師大路 100 號，11:00-20:00，手沖很好喝', posted_at: 1_800_000_000, source: 'link', username: 'someone', supplement: null } as never;
  it('reads the bio when the post does not say the store is taipai (v1.771)', async () => {
    stubFetch(BIO);
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: unsureAi(), AI_MODEL: 'm' } as never;
    const r = await planPost(env, plainPost, 1_800_000_100);
    expect(r.early).toBeNull();
    expect(r.items[0].profileHint).toBe('@slowcafe');
    expect(JSON.parse(r.items[0].plan!.extra!)).toMatchObject({ from_profile: ['taipai'], profile_from: '@slowcafe' });
  }, 60_000);
  it('keeps the store for the admin to judge when nothing shows it is taipai (v1.771)', async () => {
    stubFetch(null);
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: unsureAi(), AI_MODEL: 'm' } as never;
    const r = await planPost(env, plainPost, 1_800_000_100);
    expect(r).toMatchObject({ early: 'not_taipai', note: '沒寫這家店是台派' });
    expect(r.items[0].plan).toMatchObject({ kind: 'store', title: '慢工咖啡', lat: 25.0251 });
  }, 60_000);
});

describe('台派雷達的標籤只放店家的特色（2026-12-01）', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('drops taipai words, election words and raw hashtags, keeps 市民之夜', async () => {
    expect(storeFeatureTags(['咖啡', '投票', '選前之夜', '台派老闆', '民主', '市民之夜', '司康'], ['民主', '台'], MODULE_TAGS.taipai)).toEqual(['咖啡', '市民之夜', '司康']);
    expect(postTags([], '好吃 #大罷免 #司康', [], false)).toEqual([]);
    expect(postTags([], '好吃 #大罷免 #司康', [])).toEqual(['大罷免', '司康']);
  });
  it('planPost: tags of a taipai store are store features only', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5288, 25.0251] }, properties: { type: 'house', street: '師大路', housenumber: '100', city: '臺北市', district: '大安區' } }] });
        return Response.json({ elements: [] });
      }),
    );
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    // 台派用詞清單裡有「顧台灣」（候選）
    const words = { ...stmt, bind: () => words, all: async () => ({ results: [{ word: '顧台灣' }] }) };
    const prepare = (sql: string) => (sql === 'SELECT word FROM taipai_words' ? words : stmt);
    const run = vi.fn(async () => ({
      response: { is_event: true, taipai: true, reason: null, taipai_by: '飄帶', taipai_hints: [], tags: ['司康', '投票', '飄帶', '顧台灣', '寵物友善'], events: [{ name: '慢工咖啡', type: 'cafe', hours: '11:00-20:00', place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', confidence: 0.8 }] },
    }));
    const env = { DB: { prepare, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const post = { id: 'link-tags', module: 'taipai', text: '慢工咖啡（師大路 100 號）店裡有飄帶，市民之夜也有參加，歡迎來吃司康 #大罷免 #回家投票 #咖啡廳', posted_at: 1_800_000_000, source: 'link', username: 'slowcafe', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(JSON.parse(r.items[0].plan!.extra!).tags).toEqual(['咖啡', '市民之夜', '司康', '寵物友善']);
  }, 60_000);
});
