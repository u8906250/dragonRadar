import { beforeEach, describe, expect, it, vi } from 'vitest';

// 定位、寫入雷達、回報次數上限用假的（不連網路、不用 D1）
const located = { point: { lat: 25.0418, lng: 121.5437 } as { lat: number; lng: number } | null, approxArea: null as string | null };
const calls: { inserted: unknown[]; posts: unknown[]; dupOf: number | null } = { inserted: [], posts: [], dupOf: null };
vi.mock('../src/events', () => ({
  locateOrCity: vi.fn(async () => located),
  findSameStore: vi.fn(async () => calls.dupOf),
  storePost: vi.fn(async (_env: unknown, p: unknown) => {
    calls.posts.push(p);
    return true;
  }),
  insertPlanned: vi.fn(async (_env: unknown, _id: string, p: unknown) => {
    calls.inserted.push(p);
    return { event: { id: 99 }, reason: 'active' };
  }),
}));
vi.mock('../src/reports', async (orig) => ({ ...(await orig<typeof import('../src/reports')>()), checkSubmitLimits: vi.fn(async () => undefined) }));

const { addFoodShop, cleanShopLink, readShopInput, shopLinkSite, shopPostText } = await import('../src/shops');
const { ReportError, REPORT_POST_ID_RE } = await import('../src/reports');
const { storeTypesOf, storeTypeName } = await import('../src/stores');

/** 假的 D1：記下寫入 */
function fakeEnv(): { env: never; writes: Array<{ q: string; b: unknown[] }> } {
  const writes: Array<{ q: string; b: unknown[] }> = [];
  const stmt = (q: string, b: unknown[] = []): Record<string, unknown> => ({
    q,
    b,
    bind: (...x: unknown[]) => stmt(q, x),
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => {
      writes.push({ q, b });
      return { meta: { changes: 1 } };
    },
  });
  const batch = async (list: Array<{ q: string; b: unknown[] }>) => {
    for (const s of list) writes.push({ q: s.q, b: s.b });
    return list.map(() => ({ meta: { changes: 1 } }));
  };
  return { env: { DB: { prepare: (q: string) => stmt(q), batch } } as never, writes };
}

const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));

describe('美食品味手動新增店家的連結', () => {
  it('只收 Instagram、Facebook、Threads，拿掉追蹤參數、補 https', () => {
    expect(cleanShopLink('https://www.instagram.com/kingsteak/?igsh=abc123&utm_source=qr')).toBe('https://www.instagram.com/kingsteak/');
    expect(cleanShopLink('instagram.com/p/C1x2y3')).toBe('https://instagram.com/p/C1x2y3');
    expect(cleanShopLink('https://www.facebook.com/profile.php?id=1000123&mibextid=ZbWKwL')).toBe('https://www.facebook.com/profile.php?id=1000123');
    expect(cleanShopLink('http://www.threads.com/@kingsteak/post/DAbc?xmt=1#x')).toBe('https://www.threads.com/@kingsteak/post/DAbc');
    expect(cleanShopLink('  ')).toBeNull();
    expect(cleanShopLink(undefined)).toBeNull();
    expect(() => cleanShopLink('https://maps.app.goo.gl/abc')).toThrow(/Instagram、Facebook 或 Threads/);
    expect(() => cleanShopLink('https://instagram.com.evil.tw/x')).toThrow(ReportError);
    expect(shopLinkSite('https://m.facebook.com/kingsteak')).toBe('Facebook');
    expect(shopLinkSite('https://threads.net/@a')).toBe('Threads');
  });
});

describe('美食品味手動新增店家的欄位', () => {
  const env = fakeEnv().env;
  it('名稱、地點必填，類型沒選是其他，營業時間整理成好讀的說明', async () => {
    const s = await readShopInput(env, { name: ' 國王的 大肉排 ', place: '台北市大安區復興南路一段 1 號', hours: '星期一\n11:30–14:30\n16:30–21:30\n星期日\n休息' });
    expect(s).toEqual({ type: 'other', name: '國王的 大肉排', place: '台北市大安區復興南路一段 1 號', hours: '週一 11:30–14:30、16:30–21:30，週二至週日公休', link: null, tags: [] });
    expect((await readShopInput(env, { type: 'snack', name: '阿城鵝肉', place: '吉林路 105 號', hours: '' })).hours).toBeNull();
  });
  it('關鍵字拿掉 #、符號，不重複，太短太長的不要，最多 8 個', async () => {
    const s = await readShopInput(env, { name: '阿城鵝肉', place: '吉林路 105 號', tags: ['#甜點', '輕食', '輕食', '早午餐!', 'x', '一二三四五六七八九十十一', '123', '寵物友善', '老店', '平價', '外帶', '宵夜', '素食'] });
    expect(s.tags).toEqual(['甜點', '輕食', '早午餐', '寵物友善', '老店', '平價', '外帶', '宵夜']);
    expect((await readShopInput(env, { name: '阿城鵝肉', place: '吉林路 105 號', tags: '甜點' })).tags).toEqual([]);
  });
  it('缺名稱、地點，類型不對，營業時間看不懂都不收', async () => {
    expect(await status(readShopInput(env, { name: '', place: '吉林路 105 號' }))).toBe(400);
    expect(await status(readShopInput(env, { name: '阿城鵝肉', place: '吉' }))).toBe(400);
    expect(await status(readShopInput(env, { name: '阿城鵝肉', place: '吉林路 105 號', type: 'beauty' }))).toBe(400);
    expect(await status(readShopInput(env, { name: '阿城鵝肉', place: '吉林路 105 號', hours: '賣完就收' }))).toBe(400);
    expect(await status(readShopInput(env, { name: 'x'.repeat(41), place: '吉林路 105 號' }))).toBe(400);
  });
  it('美食品味有自己的店家類型，名稱查得到', () => {
    expect(Object.keys(storeTypesOf('food'))).toEqual(['restaurant', 'snack', 'coffee', 'dessert', 'brunch', 'drink', 'bar', 'truck', 'other']);
    expect(storeTypeName('dessert')).toBe('甜點');
    expect(storeTypeName('drink')).toBe('飲料');
  });
  it('貼文內容寫填了什麼', () => {
    expect(shopPostText({ type: 'restaurant', name: '國王的大肉排', place: '復興南路一段 1 號', hours: null, link: 'https://www.instagram.com/kingsteak/', tags: ['牛排', '聚餐'] })).toBe(
      '國王的大肉排（餐廳）\n地點：復興南路一段 1 號\n營業時間：沒寫\n關鍵字：#牛排 #聚餐\n連結：https://www.instagram.com/kingsteak/\n（網友在美食雷達手動新增）',
    );
  });
  it('「我的回報」、刪除認得手動新增的貼文 id', () => {
    expect(REPORT_POST_ID_RE.test('shop-a1b2c3d4')).toBe(true);
  });
});

describe('美食品味手動新增店家', () => {
  beforeEach(() => {
    calls.inserted = [];
    calls.posts = [];
    calls.dupOf = null;
    located.point = { lat: 25.0418, lng: 121.5437 };
    located.approxArea = null;
  });
  it('定位後放上雷達，記成這個裝置回報的', async () => {
    const { env, writes } = fakeEnv();
    const r = await addFoodShop(env, { type: 'restaurant', name: '國王的大肉排', place: '台北市大安區復興南路一段 1 號', hours: '週一至週六 11:30–14:30、16:30–21:30，週日公休', link: 'https://www.instagram.com/kingsteak/?igsh=x', tags: ['牛排', '#聚餐'] }, 'ip', 'dev1', false, 1000);
    expect(r).toMatchObject({ ok: true, eventId: 99, title: '國王的大肉排', hours: '週一至週六 11:30–14:30、16:30–21:30，週日公休', approxArea: null });
    expect(r.postId).toMatch(/^shop-[0-9a-z]{8}$/);
    expect(calls.posts[0]).toMatchObject({ id: r.postId, source: 'shop', module: 'food', permalink: 'https://www.instagram.com/kingsteak/' });
    const ev = calls.inserted[0] as { kind: string; title: string; lat: number; end_at: number; extra: string };
    expect(ev).toMatchObject({ kind: 'store', title: '國王的大肉排', lat: 25.0418 });
    expect(ev.end_at).toBeGreaterThan(1000 + 300 * 86400);
    const extra = JSON.parse(ev.extra);
    expect(extra.type).toBe('restaurant');
    expect(extra.open).toHaveLength(12);
    expect(extra.tags).toEqual(['牛排', '聚餐']);
    expect(writes.some((w) => /INSERT INTO submissions/.test(w.q) && w.b.includes('dev1'))).toBe(true);
    expect(writes.some((w) => /confirm_state = 'confirmed'/.test(w.q))).toBe(true);
  });
  it('附近已經有同名的店、查不到地點、沒有裝置代碼都不放', async () => {
    calls.dupOf = 5;
    expect(await status(addFoodShop(fakeEnv().env, { name: '國王的大肉排', place: '復興南路一段 1 號' }, 'ip', 'dev1', false, 1000))).toBe(409);
    calls.dupOf = null;
    located.point = null;
    expect(await status(addFoodShop(fakeEnv().env, { name: '國王的大肉排', place: '火星基地' }, 'ip', 'dev1', false, 1000))).toBe(400);
    expect(await status(addFoodShop(fakeEnv().env, { name: '國王的大肉排', place: '復興南路一段 1 號' }, 'ip', null, false, 1000))).toBe(400);
    expect(calls.inserted).toHaveLength(0);
  });
  it('只查到縣市的放在縣市中心、標約略位置', async () => {
    located.approxArea = '台北市';
    const r = await addFoodShop(fakeEnv().env, { name: '神秘小店', place: '台北市' }, 'ip', 'dev1', false, 1000);
    expect(r.approxArea).toBe('台北市');
    expect(calls.inserted[0]).toMatchObject({ approx_area: '台北市' });
  });
});
