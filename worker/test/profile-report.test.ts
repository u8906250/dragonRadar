import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPost } from '../src/events';
import { normalizeFoodShop } from '../src/food';
import { normalizePetProfile } from '../src/pets';
import { storeTypesOf } from '../src/stores';
import { storeExtra } from '../src/taipai';
import { parseEditItems, previewResult, PROFILE_MODULES, profilePostId, profilePostText, profileUsernameOf, REPORT_POST_ID_RE } from '../src/reports';
import { fetchProfilePage, parseThreadsProfileUrl } from '../src/sources/profile';

describe('Threads 個人頁的連結（2026-11-30）', () => {
  it('只認個人頁，貼文、其他分頁不算', () => {
    expect(parseThreadsProfileUrl('https://www.threads.com/@SlowCafe')).toBe('slowcafe');
    expect(parseThreadsProfileUrl('https://www.threads.net/@lu.guo_cafe/?igshid=abc')).toBe('lu.guo_cafe');
    expect(parseThreadsProfileUrl('  https://threads.com/@slowcafe/  ')).toBe('slowcafe');
    expect(parseThreadsProfileUrl('https://www.threads.com/@slowcafe/post/DAbc123xyz')).toBeNull();
    expect(parseThreadsProfileUrl('https://www.threads.com/@slowcafe/replies')).toBeNull();
    expect(parseThreadsProfileUrl('https://www.instagram.com/slowcafe')).toBeNull();
  });
  it('貼文 id 每個雷達各一筆，帳號的「.」換成「-」換得回來', () => {
    const id = profilePostId('Lu.Guo_Cafe', 'taipai');
    expect(id).toBe('prof-lu-guo_cafe.taipai');
    expect(REPORT_POST_ID_RE.test(id)).toBe(true);
    expect(profileUsernameOf(id)).toBe('lu.guo_cafe');
    expect(profilePostId('slowcafe', 'food')).toBe('prof-slowcafe.food');
  });
  it('存成回報的內容：開頭標明是個人頁，接名稱和簡介', () => {
    expect(profilePostText({ username: 'slowcafe', name: '慢工咖啡', bio: '台派咖啡｜師大路 100 號' })).toBe(
      '【Threads 個人頁】@slowcafe（回報的人貼的是這個帳號的個人頁，沒有貼文）\n名稱：慢工咖啡\n簡介：台派咖啡｜師大路 100 號',
    );
    expect(profilePostText({ username: 'slowcafe', name: null, bio: null })).toContain('名稱：slowcafe\n簡介：（沒有簡介）');
  });
});

describe('讀帳號頁分得出帳號不見了', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('404 是不見了，讀不到、看不懂是暫時失敗', async () => {
    const page = '<meta property="og:title" content="慢工咖啡 (@slowcafe) • Threads, Say more"><meta property="og:description" content="1,234 Followers • 台派咖啡">';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(page, { status: 200 })));
    expect(await fetchProfilePage('slowcafe')).toEqual({ status: 'ok', profile: { username: 'slowcafe', name: '慢工咖啡', bio: '台派咖啡' } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await fetchProfilePage('slowcafe')).toEqual({ status: 'gone' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect(await fetchProfilePage('slowcafe')).toEqual({ status: 'error' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>請登入</html>', { status: 200 })));
    expect(await fetchProfilePage('slowcafe')).toEqual({ status: 'error' });
  });
});

describe('美食品味的個人頁判斷是不是吃的店家', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('只收一家，不是店家的不收', () => {
    const e = (name: string) => ({ name, type: 'dessert', hours: '週二至週日 12:00–19:00', place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', confidence: 0.9 });
    const r = normalizeFoodShop({ is_event: true, reason: null, tags: ['甜點'], events: [e('甜甜圈小店'), e('別家')] });
    expect(r?.events).toHaveLength(1);
    expect(r?.events[0]).toMatchObject({ kind: 'store', title: '甜甜圈小店', extra: { type: 'dessert', hours: '週二至週日 12:00–19:00' } });
    expect(normalizeFoodShop({ is_event: false, reason: '是美食部落客', tags: [], events: [e('x')] })).toMatchObject({ is_event: false, reason: '是美食部落客', events: [] });
  });
  it('用美食店家的判讀說明，排成店家（不去讀別的帳號）', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('photon')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5288, 25.0251] }, properties: { type: 'house', street: '師大路', housenumber: '100', city: '臺北市', district: '大安區' } }] });
      return Response.json({ elements: [] });
    });
    vi.stubGlobal('fetch', fetch);
    const run = vi.fn(async () => ({ response: { is_event: true, reason: null, tags: ['甜點'], events: [{ name: '甜甜圈小店', type: 'dessert', hours: '週二至週日 12:00-19:00', place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', confidence: 0.9 }] } }));
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const text = profilePostText({ username: 'donutshop', name: '甜甜圈小店', bio: '手作甜甜圈｜週二至週日 12:00-19:00｜師大路 100 號' });
    const post = { id: 'prof-donutshop.food', module: 'food', text, posted_at: 1_800_000_000, source: 'profile', username: 'donutshop', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(r.early).toBeNull();
    expect(r.items[0].plan).toMatchObject({ kind: 'store', title: '甜甜圈小店' });
    expect(JSON.parse(r.items[0].plan!.extra!)).toMatchObject({ type: 'dessert' });
    const system = (run.mock.calls[0] as unknown as [string, { messages: Array<{ role: string; content: string }> }])[1].messages.find((m) => m.role === 'system')?.content ?? '';
    expect(system).toContain('美食品味');
    expect(system).toContain('truck（餐車）');
    expect(fetch.mock.calls.some(([u]) => String(u).includes('threads.com'))).toBe(false);
  }, 60_000);
  it('重新判讀店家時，回報的人改過的關鍵字、類型、位置照樣用（manual_fixes）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ type: 'FeatureCollection', features: [] })));
    const run = vi.fn(async () => ({ response: { is_event: true, reason: null, tags: ['甜點'], events: [{ name: '甜甜圈小店', type: 'dessert', hours: null, place_text: '師大路 100 號', place_query: '台北市大安區師大路 100 號', confidence: 0.9 }] } }));
    const fixes = [
      { kind: 'tags', place_key: '師大路100號', at_key: 0, lat: null, lng: null, place_text: null, start_at: null, end_at: null, topic: null, tags: '["甜點","寵物友善"]' },
      { kind: 'topic', place_key: '師大路100號', at_key: 0, lat: null, lng: null, place_text: null, start_at: null, end_at: null, topic: 'coffee', tags: null },
      { kind: 'place', place_key: '師大路100號', at_key: 0, lat: 25.0251, lng: 121.5288, place_text: null, start_at: null, end_at: null, topic: null, tags: null },
    ];
    const stmt = (q: string): Record<string, unknown> => ({ bind: () => stmt(q), first: async () => null, all: async () => ({ results: /FROM manual_fixes/.test(q) ? fixes : [] }), run: async () => ({ meta: { changes: 0 } }) });
    const env = { DB: { prepare: (q: string) => stmt(q), batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const post = { id: 'prof-donutshop.food', module: 'food', text: profilePostText({ username: 'donutshop', name: '甜甜圈小店', bio: '手作甜甜圈｜師大路 100 號' }), posted_at: 1_800_000_000, source: 'profile', username: 'donutshop', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(r.items[0].plan).toMatchObject({ kind: 'store', lat: 25.0251, lng: 121.5288 });
    expect(JSON.parse(r.items[0].plan!.extra!)).toMatchObject({ type: 'coffee', tags: ['甜點', '寵物友善'] });
  }, 60_000);
  it('補充資料照店家的欄位讀（美食品味的個人頁也是）', () => {
    const items = parseEditItems([{ title: '甜甜圈小店', place: '師大路 100 號', hours: '12:00-19:00', storeType: 'dessert' }], 'food', true);
    expect(items[0]).toMatchObject({ title: '甜甜圈小店', storeType: 'dessert', hours: '12:00-19:00', endAt: null });
    expect(() => parseEditItems([{ title: '甜甜圈小店', place: '師大路 100 號' }], 'food')).toThrow(/請填哪天幾點開始/);
  });
  it('補充資料的營業時間貼得下 Google 地圖複製的一整週（2026-11-30）', () => {
    const week = ['一', '二', '三', '四', '五', '六'].map((d) => `星期${d}\uE14D\n上午11:30 – 下午2:30\n下午4:30 – 晚上9:30`).join('\n') + '\n星期日\uE14D\n休息';
    expect([...week].length).toBeGreaterThan(100);
    const [it] = parseEditItems([{ title: '國王的大肉排', place: '復興南路一段 1 號', hours: week, storeType: 'restaurant' }], 'food', true);
    expect(it.hours).toBe(week.replace(/\s+/g, ' '));
    expect(storeExtra('restaurant', it.hours ?? null, storeTypesOf('food'))).toMatchObject({ hours: '週一至週六 11:30–14:30、16:30–21:30，週日公休' });
    expect([...(parseEditItems([{ title: 'x', place: '復興南路一段 1 號', hours: '好'.repeat(600) }], 'taipai')[0].hours ?? '')]).toHaveLength(500);
  });
});

describe('寵物友善的個人頁只判斷店家（2026-12-09）', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = (name: string) => ({ name, type: 'cafe', sub: null, hours: '週三至週一 11:00–19:00', place_text: '民生東路五段 100 號', place_query: '台北市松山區民生東路五段 100 號', confidence: 0.9 });
  const raw = { is_event: true, reason: null, tags: ['寵物友善', '咖啡'], stores: [store('毛毛咖啡'), store('別家')], events: [{ topic: '聚會', title: '毛毛咖啡柯基聚會', start_at: '2026-12-20T14:00:00+08:00', end_at: null, place_text: '店裡', place_query: null, confidence: 0.8 }], jobs: [], notices: [] };

  it('只留一家店，沒有店家的不收', () => {
    expect(PROFILE_MODULES).toContain('dog');
    const r = normalizePetProfile(raw);
    expect(r?.events).toHaveLength(1);
    expect(r?.events[0]).toMatchObject({ kind: 'store', title: '毛毛咖啡', extra: { type: 'cafe' } });
    expect(normalizePetProfile({ ...raw, stores: [] })).toMatchObject({ is_event: false, reason: '不是寵物友善店家', events: [] });
    expect(normalizePetProfile({ ...raw, is_event: false, reason: '沒寫歡迎寵物' })).toMatchObject({ is_event: false, reason: '沒寫歡迎寵物', events: [] });
  });
  it('用寵物友善的判讀說明（有個人頁那一條），排成店家', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.5636, 25.0597] }, properties: { type: 'house', street: '民生東路五段', housenumber: '100', city: '臺北市', district: '松山區' } }] })));
    const run = vi.fn(async () => ({ response: raw }));
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run }, AI_MODEL: 'm' } as never;
    const text = profilePostText({ username: 'maomaocafe', name: '毛毛咖啡', bio: '寵物友善咖啡廳｜毛孩可落地｜民生東路五段 100 號' });
    const post = { id: 'prof-maomaocafe.dog', module: 'dog', text, posted_at: 1_800_000_000, source: 'profile', username: 'maomaocafe', supplement: null } as never;
    const r = await planPost(env, post, 1_800_000_100);
    expect(r.early).toBeNull();
    expect(r.items).toHaveLength(1);
    expect(r.items[0].plan).toMatchObject({ kind: 'store', title: '毛毛咖啡' });
    const system = (run.mock.calls[0] as unknown as [string, { messages: Array<{ role: string; content: string }> }])[1].messages.find((m) => m.role === 'system')?.content ?? '';
    expect(system).toContain('寵物友善雷達');
    expect(system).toContain('【Threads 個人頁】');
  }, 60_000);
});

describe('台派雷達的個人頁沒寫地址、不確定是哪一家（2026-12-20，以前回空白的預覽）', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('讀到的店名、類型、標籤留給補充資料的表單，地點空著；結果說缺什麼，不是空白的請確認', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    const response = { is_event: true, taipai: false, reason: '沒寫這家店是台派', taipai_by: null, taipai_hints: [], tags: ['麵包', '烘焙'], events: [{ name: 'Amy.Wang', type: 'cafe', sub: null, hours: null, from_profile: ['name'], place_text: null, place_query: null, confidence: 0.4 }] };
    const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) };
    const env = { DB: { prepare: () => stmt, batch: async () => [] }, AI: { run: vi.fn(async () => ({ response })) }, AI_MODEL: 'm' } as never;
    const post = { id: 'prof-amy.taipai', module: 'taipai', text: profilePostText({ username: 'amy', name: 'Amy.Wang', bio: 'Petite Boulangerie\n某間麵包店主' }), posted_at: 1_800_000_000, source: 'profile', username: 'amy', supplement: null, permalink: 'https://www.threads.com/@amy' } as never;
    const plan = await planPost(env, post, 1_800_000_100);
    expect(plan.early).toBe('not_taipai');
    expect(plan.items[0]).toMatchObject({ plan: null, reason: 'low_confidence', draft: { title: 'Amy.Wang', place: '' } });
    const r = await previewResult(env, post, plan as never, false, 1_800_000_100);
    expect(r).toMatchObject({ outcome: 'not_listed', why: { reason: 'low_confidence' }, events: [] });
    expect(r.preview).toBeUndefined();
    expect(r.edit).toEqual([expect.objectContaining({ title: 'Amy.Wang', place: '', storeType: 'cafe', tags: ['麵包', '烘焙'] })]);
  }, 60_000);
});
