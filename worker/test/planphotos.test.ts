import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { listEvents } from '../src/events';
import { addPlanPhoto, planPhoto, PHOTOS_PER_DAY, purgePlanPhotos } from '../src/planPhotos';
import { createPlan, deletePlan, getPlan, publicText, updatePlan } from '../src/plans';
import { ReportError } from '../src/reports';

/** 規劃每一站的照片、怎麼去（2026-12-23） */
const files = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'], r2Buckets: ['PHOTOS'] });
let env: Env;
let seen = 'none';
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of Object.keys(files).sort()) for (const s of files[f].replace(/^\s*--.*$/gm, '').split(';').map((x) => x.trim()).filter(Boolean)) await DB.prepare(s).run();
  const AI = { run: async (_m: string, q: unknown) => (seen === 'down' ? Promise.reject(new Error('down')) : { response: JSON.stringify({ category: JSON.stringify(q).includes('image_url') ? seen : 'none', reason: '' }) }) };
  env = { DB, AI, AI_MODEL: '@cf/test/model', BOTTLE_PHOTOS: await mf.getR2Bucket('PHOTOS') } as unknown as Env;
}, 60_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  seen = 'none';
  for (const t of ['sight_plans', 'plan_photos', 'events', 'posts']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const T0 = Date.UTC(2026, 11, 23, 4) / 1000;
/** 最小的 JPEG：拍攝地點（APP1）、一段掃描 */
const JPEG = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe1, 0, 6, 71, 80, 83, 33, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9))}`;
const up = async (device = 'me', category = 'none') => {
  seen = category;
  return (await addPlanPhoto(env, { photo: JPEG }, 'ip', device, false, T0)).id;
};
const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));
const code = async (id: string) => {
  const r = await planPhoto(env, id);
  await r.arrayBuffer();
  return r.status;
};
const body = (photos: string[][], more: Record<string, unknown> = {}) => ({
  title: '清邁一日', days: 1, public: false,
  stops: photos.map((p, i) => ({ id: `stop${i}`, day: 1, name: `第${i}站`, type: 'temple', lat: 18.78, lng: 98.98 + i / 100, place: '泰國 清邁', photos: p })),
  ...more,
});
const save = async (b: unknown, device = 'me') => (await createPlan(env, b, 'ip', device, false, T0)).plan;
const onRadar = async () => (await listEvents(env, { module: 'sights', now: T0 + 60, radiusKm: 20_000, horizonSec: 86400 })).map((e) => (e.extra as { plan: { photos?: string[] } }).plan.photos ?? []);

describe('規劃的照片', () => {
  it('上傳後拿掉拍攝地點，存進規劃、拿到連結的人看得到', async () => {
    const id = await up();
    const r = await planPhoto(env, id);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(new TextDecoder('latin1').decode(await r.arrayBuffer())).not.toContain('GPS');
    const plan = await save(body([[id], []]));
    expect((await getPlan(env, plan.id, 'friend', false)).stops.map((s) => s.photos)).toEqual([[id], []]);
  });
  it('一站最多 3 張、不重複；同一張可以放在好幾站（飯店），奇怪的代碼不收', async () => {
    const ids = [await up(), await up(), await up(), await up()];
    expect(await status(save(body([ids])))).toBe(400);
    const plan = await save(body([[ids[0], ids[0], '../x'], [ids[0], ids[1]]]));
    expect(plan.stops.map((s) => s.photos)).toEqual([[ids[0]], [ids[0], ids[1]]]);
    // 從一站拿掉，另一站還在用：照片留著
    await updatePlan(env, plan.id, body([[], [ids[0]]]), 'me', false, T0);
    expect([await code(ids[0]), await code(ids[1])]).toEqual([200, 404]);
  });
  it('照片來源：只有管理者能寫、要是維基共享資源的頁面；看規劃、公開的都帶著', async () => {
    const credit = { text: 'Ann／CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:A.jpg' };
    const put = async (c: unknown, admin: boolean) => (await addPlanPhoto(env, { photo: JPEG, credit: c }, 'ip', 'me', admin, T0)).id;
    const [a, b] = [await put(credit, true), await put(credit, false)];
    // 不合格的要說，不能默默沒標作者
    expect(await status(put({ ...credit, url: 'https://x.example/File:A.jpg' }, true))).toBe(400);
    const plan = await save(body([[a, b]], { public: true }));
    expect(plan.credits).toEqual({ [a]: credit });
    expect((await getPlan(env, plan.id, 'friend', false)).credits).toEqual({ [a]: credit });
    const [e] = await listEvents(env, { module: 'sights', now: T0 + 60, radiusKm: 20_000, horizonSec: 86400 });
    const p = (e.extra as { plan: { photos: string[]; credits: Record<string, unknown> } }).plan;
    expect(p.credits).toEqual({ [p.photos[0]]: credit });
  });
  it('色情暴力的不收，AI 連不上請人稍後再放', async () => {
    expect(await status(up('me', 'sexual'))).toBe(422);
    expect(await status(up('me', 'down'))).toBe(503);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM plan_photos').first()).toEqual({ n: 0 });
  });
  it('別人的照片、別的規劃的照片不能拿來用', async () => {
    const id = await up('other');
    expect((await save(body([[id]]))).stops[0].photos).toEqual([]);
    await save(body([[id]]), 'other');
    expect((await save(body([[id]]), 'other')).stops[0].photos).toEqual([]);
  });
  it('公開：雷達上用另一個代碼；看得到個資的不顯示；關掉公開就打不開，連結的還在', async () => {
    const [ok, ticket] = [await up(), await up('me', 'privacy')];
    seen = 'none';
    const made = await createPlan(env, body([[ok, ticket]], { public: true }), 'ip', 'me', false, T0);
    expect(made.note).toMatch(/1 張照片看得到個資/);
    const [[pub, ...rest]] = await onRadar();
    expect(rest).toEqual([]);
    expect(pub).not.toBe(ok);
    expect(await code(pub)).toBe(200);
    const off = await updatePlan(env, made.plan.id, body([[ok, ticket]]), 'me', false, T0 + 60);
    expect(off.plan.stops[0].photos).toEqual([ok, ticket]);
    expect([await code(pub), await code(ok), await code(ticket)]).toEqual([404, 200, 200]);
  });
  it('拿掉的、刪掉規劃的照片馬上刪；沒存進規劃的 30 天後刪', async () => {
    const [a, b, loose] = [await up(), await up(), await up()];
    const plan = await save(body([[a, b]]));
    await updatePlan(env, plan.id, body([[b]]), 'me', false, T0 + 60);
    expect([await code(a), await code(b)]).toEqual([404, 200]);
    await deletePlan(env, plan.id, 'me', false);
    expect(await code(b)).toBe(404);
    expect(await purgePlanPhotos(env, T0 + 29 * 86400, 0)).toBe(0);
    expect(await code(loose)).toBe(200);
    expect(await purgePlanPhotos(env, T0 + 31 * 86400, 0)).toBe(1);
    expect(await code(loose)).toBe(404);
  });
  it('一天放太多張會擋；以前存的規劃（沒有照片、怎麼去）照樣打得開', async () => {
    const plan = await save(body([[]]));
    await env.DB.prepare('UPDATE sight_plans SET stops = ? WHERE id = ?').bind(JSON.stringify([{ id: 'aaaa', day: 1, name: 'A', type: 'temple', lat: 1, lng: 2, place: '', time: null, what: null, note: null }]), plan.id).run();
    expect((await getPlan(env, plan.id, 'me', false)).stops[0]).toMatchObject({ photos: [], by: null, stay: null });
    await env.DB.batch(Array.from({ length: PHOTOS_PER_DAY }, (_, i) => env.DB.prepare("INSERT INTO plan_photos (id, pub_id, device_id, category, created_at) VALUES (?, ?, 'me', 'none', ?)").bind(`x${i}`, `y${i}`, T0)));
    expect(await status(up())).toBe(429);
  });
  it('整個行程的備註：存得起來，公開時只放在第一站、也會檢查，太長不收', async () => {
    const made = await createPlan(env, body([[], []], { public: true, note: '換泰銖\n買網卡 ' }), 'ip', 'me', false, T0);
    expect(made.plan.note).toBe('換泰銖\n買網卡');
    const about = (await listEvents(env, { module: 'sights', now: T0 + 60, radiusKm: 20_000, horizonSec: 86400 })).sort((a, b) => a.id - b.id).map((e) => (e.extra as { plan: { about?: string } }).plan.about);
    expect(about).toEqual(['換泰銖\n買網卡', undefined]);
    expect(publicText({ title: 'T', note: '換泰銖', dayNotes: [null, '穿長褲'], stops: [] })).toBe('T\n換泰銖\n第 2 天：穿長褲');
    expect((await updatePlan(env, made.plan.id, body([[]], { note: ' ' }), 'me', false, T0 + 60)).plan.note).toBeNull();
    expect(await status(save(body([[]], { note: '字'.repeat(501) })))).toBe(400);
  });
  it('每天的備註：照天數存，公開時放在那天的第一站，太長不收', async () => {
    const b = body([[], [], []], { days: 2, public: true, dayNotes: ['穿長褲 ', '', '沒有第 3 天'] });
    b.stops[2].day = 2;
    const made = await createPlan(env, b, 'ip', 'me', false, T0);
    expect(made.plan.dayNotes).toEqual(['穿長褲', null]);
    const notes = async () => (await listEvents(env, { module: 'sights', now: T0 + 60, radiusKm: 20_000, horizonSec: 86400 })).sort((x, y) => x.id - y.id).map((e) => (e.extra as { plan: { dayNote?: string } }).plan.dayNote);
    expect(await notes()).toEqual(['穿長褲', undefined, undefined]);
    const next = await updatePlan(env, made.plan.id, { ...b, dayNotes: [null, '早點起床'] }, 'me', false, T0 + 60);
    expect(next.plan.dayNotes).toEqual([null, '早點起床']);
    expect(await notes()).toEqual([undefined, undefined, '早點起床']);
    // 沒送（舊的網頁）就是沒寫
    expect((await save(body([[]]))).dayNotes).toEqual([null]);
    expect(await status(save(body([[]], { dayNotes: ['字'.repeat(301)] })))).toBe(400);
  });
  it('停留多久：幾分鐘，奇怪的不收，公開時一起寫', async () => {
    const b = body([[], []], { public: true });
    Object.assign(b.stops[0], { stay: 90 });
    expect((await save(b)).stops.map((s) => s.stay)).toEqual([90, null]);
    const stays = (await listEvents(env, { module: 'sights', now: T0 + 60, radiusKm: 20_000, horizonSec: 86400 })).sort((x, y) => x.id - y.id).map((e) => (e.extra as { plan: { stay?: number } }).plan.stay);
    expect(stays).toEqual([90, undefined]);
    for (const stay of [0, 1.5, 5000, 'x']) {
      Object.assign(b.stops[0], { stay });
      expect(await status(save(b))).toBe(400);
    }
  });
  it('從上一站怎麼來：手動選的才記，沒選過的是 null', async () => {
    const b = body([[], [], [], []]);
    Object.assign(b.stops[1], { by: 'walk' });
    Object.assign(b.stops[2], { by: 'plane' });
    Object.assign(b.stops[3], { by: 'car' });
    expect((await save(b)).stops.map((s) => s.by)).toEqual([null, 'walk', null, 'car']);
  });
});
