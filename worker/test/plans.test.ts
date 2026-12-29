import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { listEvents, takeDown } from '../src/events';
import { abroadCell, photonHits } from '../src/geo-search';
import { createPlan, deletePlan, getPlan, myPlans, PLAN_ID_RE, PLANS_MAX, purgePlans, readPlan, tickGift, tickTodo, TODOS_MAX, GIFTS_MAX, updatePlan, validDate } from '../src/plans';
import { ReportError } from '../src/reports';
import { abroadOf, addFoodShop } from '../src/shops';

/** 景點雷達自己排的規劃（2026-12-23）：用全部的 migration 開一個真的 D1 */
const files = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
let verdict = 'none';
let aiDown = false;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of Object.keys(files).sort()) {
    const all = files[f].replace(/^\s*--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    for (const s of all) await DB.prepare(s).run();
  }
  const AI = {
    run: async () => {
      if (aiDown) throw new Error('down');
      return { response: JSON.stringify({ category: verdict, reason: '' }) };
    },
  };
  env = { DB, AI, AI_MODEL: '@cf/test/model' } as unknown as Env;
}, 60_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  verdict = 'none';
  aiDown = false;
  for (const t of ['sight_plans', 'events', 'posts', 'submissions']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const T0 = Date.UTC(2026, 11, 23, 4) / 1000;
const ME = 'device-me';
const CM = { title: '清邁三天兩夜', days: 3, startDate: '2027-01-15' };
const stop = (id: string, day: number, name: string, more: Record<string, unknown> = {}) => ({ id, day, name, type: 'temple', lat: 18.7885, lng: 98.9822, place: '泰國 清邁', ...more });
const THREE = [stop('aaaa', 1, '帕辛寺', { time: '10:00', what: '拜拜' }), stop('bbbb', 1, '週日夜市', { type: 'street', time: '18:00', what: '逛夜市', note: '帶現金' }), stop('cccc', 2, '雙龍寺', { lat: 18.805, lng: 98.9217 })];
const body = (more: Record<string, unknown> = {}) => ({ ...CM, public: false, stops: THREE, ...more });
const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));
const onRadar = async (now = T0 + 60) => (await listEvents(env, { module: 'sights', now, radiusKm: 20_000, horizonSec: 86400 })).sort((a, b) => a.id - b.id);
type Pl = { title: string; n: number; sid: string; day: number; i: number; days: number; time?: string; what?: string; note?: string };
const planIn = (e: { extra?: unknown }): Pl => (e.extra as { plan: Pl }).plan;

describe('自己排的規劃：檢查欄位', () => {
  const read = (b: unknown) => readPlan(b, (t) => t === 'temple' || t === 'street' || t === 'other');
  it('名稱、每一站的名稱和位置必填，時間、做什麼、備註選填', () => {
    const p = read(body());
    expect(p.stops[0]).toMatchObject({ name: '帕辛寺', day: 1, time: '10:00', what: '拜拜', note: null });
    expect(() => read(body({ title: ' ' }))).toThrow(/取個名稱/);
    expect(() => read(body({ stops: [] }))).toThrow(/至少要加一站/);
    expect(() => read(body({ stops: [stop('aaaa', 1, '')] }))).toThrow(/沒有名稱/);
    expect(() => read(body({ stops: [stop('aaaa', 1, '帕辛寺', { lat: null })] }))).toThrow(/還沒有位置/);
    expect(() => read(body({ stops: [stop('aaaa', 4, '帕辛寺')] }))).toThrow(/第 1～3 天/);
    expect(() => read(body({ stops: [stop('aaaa', 1, '帕辛寺', { time: '25:00' })] }))).toThrow(/時間/);
  });
  it('最多 7 天、一天 10 站；照第幾天排，同一天照送來的順序', () => {
    expect(() => read(body({ days: 8 }))).toThrow(/1～7 天/);
    expect(() => read(body({ stops: Array.from({ length: 11 }, (_, i) => stop(`aaa${i}`, 1, `第${i}站`)) }))).toThrow(/最多 10 站/);
    expect(read(body({ stops: [THREE[2], THREE[1], THREE[0]] })).stops.map((s) => s.name)).toEqual(['週日夜市', '帕辛寺', '雙龍寺']);
  });
  it('重複、奇怪的代碼換新的，認不得的類型是其他，日期要真的有那一天', () => {
    const p = read(body({ stops: [stop('aaaa', 1, 'A'), stop('aaaa', 1, 'B'), stop('<b>', 1, 'C', { type: 'xxx' })] }));
    expect(new Set(p.stops.map((s) => s.id)).size).toBe(3);
    expect(p.stops[2]).toMatchObject({ type: 'other' });
    expect(p.stops[2].id).toMatch(/^[a-z0-9]+$/);
    expect(validDate('2027-02-30')).toBeNull();
    expect(validDate('2027-02-28')).toBe('2027-02-28');
    expect(() => read(body({ startDate: '明天' }))).toThrow(/出發日期/);
  });
});

describe('不公開的規劃', () => {
  it('只有拿到連結的人看得到：雷達、貼文都沒有，列表只有建立的人看得到', async () => {
    const { plan, note } = await createPlan(env, body(), 'ip', ME, false, T0);
    expect(note).toBeNull();
    expect(plan.id).toMatch(PLAN_ID_RE);
    expect(plan).toMatchObject({ public: false, postId: null, mine: true, startDate: '2027-01-15' });
    expect(await onRadar()).toEqual([]);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM posts').first<{ n: number }>())?.n).toBe(0);
    expect(await myPlans(env, ME)).toMatchObject([{ id: plan.id, stops: 3, names: ['帕辛寺', '週日夜市', '雙龍寺'], public: false }]);
    expect(await myPlans(env, 'other')).toEqual([]);
    expect(await myPlans(env, null)).toEqual([]);
    // 朋友用連結打開：看得到出發日期、不能改
    const seen = await getPlan(env, plan.id, 'friend', false);
    expect(seen).toMatchObject({ mine: false, startDate: '2027-01-15', title: '清邁三天兩夜' });
    expect(JSON.stringify(seen)).not.toContain(ME);
    expect(await status(getPlan(env, 'x'.repeat(16), ME, false))).toBe(404);
  });
  it('只有建立的人和管理者能改、能刪', async () => {
    const { plan } = await createPlan(env, body(), 'ip', ME, false, T0);
    expect(await status(updatePlan(env, plan.id, body(), 'friend', false, T0))).toBe(403);
    expect(await status(updatePlan(env, plan.id, body(), null, false, T0))).toBe(403);
    expect(await status(deletePlan(env, plan.id, 'friend', false))).toBe(403);
    expect(await status(deletePlan(env, plan.id, null, false))).toBe(403);
    expect((await updatePlan(env, plan.id, body({ title: '清邁慢慢走' }), ME, false, T0 + 5)).plan.title).toBe('清邁慢慢走');
    await deletePlan(env, plan.id, ME, false);
    expect(await status(getPlan(env, plan.id, ME, false))).toBe(404);
  });
  it('沒有裝置代碼不收；一個人最多幾個、同一個網路一小時最多幾個', async () => {
    expect(await status(createPlan(env, body(), 'ip', null, false, T0))).toBe(400);
    for (let i = 0; i < 10; i++) await createPlan(env, body(), 'ip', `d${i}`, false, T0);
    expect(await status(createPlan(env, body(), 'ip', 'd99', false, T0))).toBe(429);
    expect(await status(createPlan(env, body(), 'ip', 'd99', false, T0 + 3700))).toBe(200);
    for (let i = 0; i < PLANS_MAX; i++) await createPlan(env, body(), `ip${i}`, ME, false, T0);
    expect(await status(createPlan(env, body(), 'ipx', ME, false, T0))).toBe(429);
  });
});

describe('公開的規劃', () => {
  it('每一站都上雷達、照順序編號；看不到出發日期，也看不到連結的 id', async () => {
    const { plan } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    const evs = await onRadar();
    expect(evs.map((e) => e.title)).toEqual(['帕辛寺', '週日夜市', '雙龍寺']);
    expect(evs.map(planIn)).toMatchObject([
      { title: '清邁三天兩夜', n: 1, day: 1, i: 1, days: 3, time: '10:00', what: '拜拜' },
      { n: 2, day: 1, i: 2, note: '帶現金' },
      { n: 3, day: 2, i: 1 },
    ]);
    expect(evs[0]).toMatchObject({ kind: 'store', lat: 18.7885 });
    expect(evs[0].post.id).toBe(plan.postId);
    const shown = JSON.stringify(evs);
    expect(shown).not.toContain('2027-01-15');
    expect(shown).not.toContain(plan.id);
    expect(shown).not.toContain(ME);
    // 公開的代碼不能拿來看規劃（有出發日期）
    expect(await status(getPlan(env, plan.postId!.slice(5), 'friend', false))).toBe(404);
    expect((await getPlan(env, plan.postId!.slice(5), 'boss', true)).title).toBe('清邁三天兩夜');
  });
  it('改名稱、換順序還是同一筆（分享的連結不會斷），拿掉的站下架、新的站加上', async () => {
    const { plan } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    const before = await onRadar();
    await updatePlan(env, plan.id, body({ public: true, stops: [{ ...THREE[2], day: 1 }, { ...THREE[0], name: '帕辛寺（早上）', day: 2 }, stop('dddd', 3, '寧曼路')] }), ME, false, T0 + 60);
    const after = await onRadar(T0 + 120);
    const at = (n: number) => after.find((e) => planIn(e).n === n)!;
    expect(after).toHaveLength(3);
    expect(at(1)).toMatchObject({ id: before[2].id, title: '雙龍寺' });
    expect(at(2)).toMatchObject({ id: before[0].id, title: '帕辛寺（早上）' });
    expect(at(3).title).toBe('寧曼路');
  });
  it('關掉公開、刪掉規劃：公開過的那份從資料庫刪掉，不是只有藏起來；連結還看得到，可以再公開', async () => {
    const { plan } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    const left = async () => JSON.stringify([(await env.DB.prepare('SELECT * FROM events').all()).results, (await env.DB.prepare('SELECT * FROM posts').all()).results]);
    expect(await left()).toContain('帶現金');
    const ids = (await onRadar()).map((e) => e.id);
    expect((await updatePlan(env, plan.id, body(), ME, false, T0 + 60)).plan).toMatchObject({ public: false, postId: null });
    expect(await onRadar(T0 + 90)).toEqual([]);
    expect(await left()).not.toMatch(/帶現金|清邁|雙龍寺/);
    expect((await getPlan(env, plan.id, 'friend', false)).stops).toHaveLength(3);
    await updatePlan(env, plan.id, body({ public: true }), ME, false, T0 + 120);
    const again = (await onRadar(T0 + 150)).map((e) => e.id);
    expect(again).toHaveLength(3);
    // 編號不重用：以前分享的連結不會打開別的東西
    expect(Math.min(...again)).toBeGreaterThan(Math.max(...ids));
    await deletePlan(env, plan.id, ME, false);
    expect(await left()).toBe('[[],[]]');
  });
  it('管理者下架過的站不會因為再存一次又放回去；整個下架就不能再公開', async () => {
    const { plan } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    const [first] = await onRadar();
    await takeDown(env, first.id, 'event', 'admin', T0 + 10);
    const r = await updatePlan(env, plan.id, body({ public: true }), ME, false, T0 + 60);
    expect(r.note).toMatch(/1 站被下架過/);
    expect((await onRadar(T0 + 90)).map((e) => e.title)).toEqual(['週日夜市', '雙龍寺']);
    await takeDown(env, (await onRadar(T0 + 90))[0].id, 'post', 'admin', T0 + 100);
    const again = await updatePlan(env, plan.id, body({ public: true }), ME, false, T0 + 120);
    expect(again.plan.public).toBe(false);
    expect(again.note).toMatch(/不能再公開/);
    expect(await onRadar(T0 + 150)).toEqual([]);
  });
  it('文字沒通過檢查：規劃照樣存好，但不公開；檢查連不上時雷達上留著上一版', async () => {
    verdict = 'privacy';
    const { plan, note } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    expect(plan.public).toBe(false);
    expect(note).toMatch(/沒有公開/);
    expect(await onRadar()).toEqual([]);
    verdict = 'none';
    await updatePlan(env, plan.id, body({ public: true }), ME, false, T0 + 60);
    aiDown = true;
    const r = await updatePlan(env, plan.id, body({ public: true, title: '新名稱' }), ME, false, T0 + 120);
    expect(r.plan).toMatchObject({ public: true, title: '新名稱' });
    expect(r.note).toMatch(/雷達上還是改之前的/);
    expect(planIn((await onRadar(T0 + 150))[0]).title).toBe('清邁三天兩夜');
    // 文字沒變（只換順序以外的，例如時間）不用再檢查
    aiDown = true;
    const same = await createPlan(env, body(), 'ip2', ME, false, T0);
    expect(same.note).toBeNull();
  });
  it('管理者從雷達那則改：不動出發日期', async () => {
    const { plan } = await createPlan(env, body({ public: true }), 'ip', ME, false, T0);
    await updatePlan(env, plan.postId!.slice(5), body({ public: true, startDate: null, title: '清邁行程' }), 'boss', true, T0 + 60);
    expect(await getPlan(env, plan.id, ME, false)).toMatchObject({ title: '清邁行程', startDate: '2027-01-15' });
  });
  it('排程：一年沒改的刪掉，IP 雜湊 30 天清掉', async () => {
    const { plan } = await createPlan(env, body(), 'ip', ME, false, T0);
    await purgePlans(env, T0 + 40 * 86400, T0 + 10 * 86400);
    expect((await env.DB.prepare('SELECT ip_hash FROM sight_plans').first<{ ip_hash: string | null }>())?.ip_hash).toBeNull();
    expect(await purgePlans(env, T0 + 366 * 86400, T0)).toBe(1);
    expect(await status(getPlan(env, plan.id, ME, false))).toBe(404);
  });
});

describe('待辦清單（2026-12-24）', () => {
  const todos = [{ id: 'todo1', text: ' 預訂  ChangChill ', due: '2027-01-05', done: false }, { id: 'todo2', text: '填 TDAC', due: null, done: false }, { id: 'todo3', text: '  ' }];
  it('整理：空白的拿掉、日期要真的有；太多、太長不收', async () => {
    const { plan } = await createPlan(env, body({ todos }), 'ip', ME, false, T0);
    expect(plan.todos).toEqual([{ id: 'todo1', text: '預訂 ChangChill', due: '2027-01-05', done: false }, { id: 'todo2', text: '填 TDAC', due: null, done: false }]);
    expect(await status(createPlan(env, body({ todos: Array.from({ length: TODOS_MAX + 1 }, () => ({ text: 'x' })) }), 'ip', ME, false, T0))).toBe(400);
    expect(await status(createPlan(env, body({ todos: [{ text: 'x'.repeat(81) }] }), 'ip', ME, false, T0))).toBe(400);
  });
  it('沒有送（還沒更新的網頁）：留著原本的；送空的才是清掉', async () => {
    const { plan } = await createPlan(env, body({ todos }), 'ip', ME, false, T0);
    expect((await updatePlan(env, plan.id, body(), ME, false, T0)).plan.todos).toHaveLength(2);
    expect((await updatePlan(env, plan.id, body({ todos: [] }), ME, false, T0)).plan.todos).toEqual([]);
    expect((await createPlan(env, body(), 'ip', ME, false, T0)).plan.todos).toEqual([]);
  });
  it('看的時候打勾：只有建立的人和管理者；只動那一件', async () => {
    const { plan } = await createPlan(env, body({ todos }), 'ip', ME, false, T0);
    expect((await tickTodo(env, plan.id, { id: 'todo2', done: true }, ME, false)).todos.map((t) => t.done)).toEqual([false, true]);
    expect((await getPlan(env, plan.id, null, false)).todos.map((t) => t.done)).toEqual([false, true]);
    expect(await status(tickTodo(env, plan.id, { id: 'todo1', done: true }, 'other', false))).toBe(403);
    expect(await status(tickTodo(env, plan.id, { id: 'todo1', done: true }, null, false))).toBe(403);
    expect(await status(tickTodo(env, plan.id, { id: 'nope', done: true }, ME, false))).toBe(404);
    await Promise.all(['todo1', 'todo2'].map((id) => tickTodo(env, plan.id, { id, done: id === 'todo1' }, ME, false)));
    expect((await getPlan(env, plan.id, ME, false)).todos.map((t) => t.done)).toEqual([true, false]);
  });
  it('公開的看不到待辦', async () => {
    await createPlan(env, body({ public: true, todos }), 'ip', ME, false, T0);
    expect(JSON.stringify(await onRadar())).not.toMatch(/ChangChill|TDAC/);
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM posts').all()).results)).not.toMatch(/ChangChill|TDAC/);
  });
});

describe('伴手禮清單（2026-12-29）', () => {
  const gifts = [
    { id: 'gift1', text: ' 布朗尼  酥脆 ', place: ' Big C ', note: '65 泰銖 https://www.threads.com/@a/post/b', done: false },
    { id: 'gift2', text: '咖啡豆', place: '', note: null, done: true },
    { id: 'gift3', text: ' ' },
  ];
  it('整理、存起來、讀得回來；太多、太長、沒寫買什麼的不收', async () => {
    const { plan } = await createPlan(env, body({ gifts }), 'ip', ME, false, T0);
    const want = [{ id: 'gift1', text: '布朗尼 酥脆', place: 'Big C', note: '65 泰銖 https://www.threads.com/@a/post/b', done: false }, { id: 'gift2', text: '咖啡豆', place: null, note: null, done: true }];
    expect(plan.gifts).toEqual(want);
    expect((await getPlan(env, plan.id, null, false)).gifts).toEqual(want);
    for (const bad of [Array.from({ length: GIFTS_MAX + 1 }, () => ({ text: 'x' })), [{ text: 'x'.repeat(61) }], [{ text: 'x', place: 'x'.repeat(101) }], [{ text: 'x', note: 'x'.repeat(201) }], [{ text: '', place: 'Big C' }]])
      expect(await status(createPlan(env, body({ gifts: bad }), 'ip', ME, false, T0))).toBe(400);
  });
  it('沒有送留著原本的、送空的清掉；跟待辦清單互不影響', async () => {
    const { plan } = await createPlan(env, body({ gifts, todos: [{ id: 'todo1', text: '換錢' }] }), 'ip', ME, false, T0);
    expect((await updatePlan(env, plan.id, body(), ME, false, T0)).plan.gifts).toHaveLength(2);
    const r = (await updatePlan(env, plan.id, body({ gifts: [] }), ME, false, T0)).plan;
    expect([r.gifts, r.todos.length]).toEqual([[], 1]);
    expect((await createPlan(env, body(), 'ip', ME, false, T0)).plan.gifts).toEqual([]);
  });
  it('買了打勾：只有建立的人和管理者、只動那一樣；公開的看不到', async () => {
    const { plan } = await createPlan(env, body({ public: true, gifts, todos: [{ id: 'gift1', text: '換錢' }] }), 'ip', ME, false, T0);
    expect((await tickGift(env, plan.id, { id: 'gift1', done: true }, ME, false)).gifts.map((g) => g.done)).toEqual([true, true]);
    const now = await getPlan(env, plan.id, ME, false);
    expect([now.gifts[0].done, now.todos[0].done]).toEqual([true, false]);
    expect(await status(tickGift(env, plan.id, { id: 'gift1', done: false }, 'other', false))).toBe(403);
    expect(await status(tickGift(env, plan.id, { id: 'nope', done: true }, ME, false))).toBe(404);
    expect(JSON.stringify(await onRadar())).not.toMatch(/布朗尼|Big C/);
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM posts').all()).results)).not.toMatch(/布朗尼|Big C/);
  });
});

describe('景點雷達手動新增一個景點', () => {
  it('在雷達上點好位置的不用查地點，直接上雷達', async () => {
    const r = await addFoodShop(env, { name: '帕辛寺', type: 'temple', place: '泰國 清邁', lat: 18.7885, lng: 98.9822 }, 'ip', ME, false, T0, 'sights');
    const [e] = await onRadar();
    expect(e).toMatchObject({ id: r.eventId, title: '帕辛寺', placeText: '泰國 清邁', lat: 18.7885 });
    expect(await status(addFoodShop(env, { name: '帕辛寺', type: 'temple', lat: 18.7886, lng: 98.9822 }, 'ip', ME, false, T0, 'sights'))).toBe(409);
    expect(await status(addFoodShop(env, { name: '', type: 'temple', lat: 18.7, lng: 98.9 }, 'ip', ME, false, T0, 'sights'))).toBe(400);
  });
  it('「泰國 清邁」看得出是泰國、當地時區', () => {
    expect(abroadOf('泰國 清邁')).toEqual({ country: 'TH', tz: 'Asia/Bangkok' });
    expect(abroadOf('臺北市大安區')).toEqual({ country: null, tz: null });
  });
});

describe('畫面在國外時查附近', () => {
  it('認得出在不在台灣；國外的寫國名和城市', () => {
    expect(abroadCell({ lat: 19, lng: 99 })).toBe(true);
    expect(abroadCell({ lat: 25, lng: 121.5 })).toBe(false);
    expect(abroadCell({ lat: 24.5, lng: 118.5 })).toBe(false);
    expect(abroadCell(null)).toBe(false);
    const hits = photonHits([{ geometry: { coordinates: [98.99, 18.79] }, properties: { type: 'house', osm_key: 'amenity', osm_value: 'cafe', name: 'Ristr8to', city: 'Chiang Mai', countrycode: 'TH' } }], true);
    expect(hits[0]).toMatchObject({ name: 'Ristr8to', area: '泰國 Chiang Mai', kind: '咖啡店' });
  });
});
