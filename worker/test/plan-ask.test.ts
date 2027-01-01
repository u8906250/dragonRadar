import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { ASK_MONTH_CAP, ASK_PER_DAY, askPlan, pastLines, type PlanAsk, planLines, readAnswer } from '../src/planAsk';
import { readPlan } from '../src/plans';
import { ReportError } from '../src/reports';

/** 規劃的「問 AI」（2026-12-28）：Claude 換成假的，順幣、每月額度用真的 D1 */
const files = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const f of Object.keys(files).sort()) {
    const all = files[f].replace(/^\s*--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
    for (const s of all) await DB.prepare(s).run();
  }
  env = { DB } as unknown as Env;
}, 60_000);
afterAll(() => mf.dispose());

const NOW = Date.UTC(2026, 11, 28, 4) / 1000;
const ME = 'device-me';
const MINE = { dev: ME, admin: false };
/** 沒帶裝置代碼的管理工具 */
const BOSS = { dev: null, admin: true };
const stop = (id: string, day: number, name: string, more: Record<string, unknown> = {}) => ({ id, day, name, type: 'temple', lat: 18.7885, lng: 98.9822, place: '泰國 清邁', time: null, stay: null, what: null, note: null, by: null, photos: [], ...more });
const PLAN = {
  title: '清邁兩天',
  days: 2,
  startDate: '2027-01-03',
  note: '帶現金',
  dayNotes: ['早點睡', null],
  todos: [{ id: 'todo1', text: '訂大象', due: '2026-12-31', done: true }],
  stops: [stop('aaaa', 1, '帕辛寺', { time: '10:00', stay: 60, note: '穿長褲\n脫鞋' }), stop('bbbb', 1, '夜市', { type: 'street', time: '18:00', what: '吃晚餐' }), stop('cccc', 2, '按摩', { type: 'other', time: '15:30' })],
};
const none = { time: '', stay: 0, what: '', note: '' };
const reply = (v: unknown, stop_reason = 'end_turn'): PlanAsk => async () => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }], stop_reason, usage: { input_tokens: 5000, output_tokens: 2000 } }) as never;
const GOOD = reply({ answer: '第二天可以晚一點。', items: [{ why: '比較不趕', edits: [{ op: 'change', stop: 's3', ...none, time: '16:30', by: '' }] }] });
const code = (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof ReportError ? e.status : 500));
const q = (more: Record<string, unknown> = {}) => ({ plan: PLAN, question: '第二天輕鬆一點', ...more });
const coins = async (): Promise<number> => (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL").bind(ME).first<{ n: number }>())!.n;
const spent = async (): Promise<number> => (await env.DB.prepare("SELECT micro FROM woof_spend WHERE month = 'plan:2026-12'").first<{ micro: number }>())?.micro ?? 0;
const give = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at) VALUES (?, 'coin', ?, ?)").bind(ME, `t${i}`, NOW).run();
};
beforeEach(async () => {
  for (const t of ['item_grants', 'woof_spend']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('給 AI 看的行程', () => {
  const p = readPlan(PLAN, () => true);
  it('每一站有代號、星期幾、路上多久、趕不上的', () => {
    const { text, codes } = planLines(p, { go: { aaaa: { by: 'car', min: 12.4 } }, late: { bbbb: '趕不上：18:20 才到' } }, NOW, '2026-12-28 13:05');
    expect(text).toContain('今天是 2026/12/28（週一），使用者那邊現在是 2026-12-28 13:05');
    expect(text).toContain('第 1 天是 2027/1/3（週日）');
    expect(text).toContain('第 2 天 2027/1/4（週一）');
    expect(text).toContain('- （完成）訂大象（2026-12-31）');
    expect(text).toMatch(/\[s1\] 10:00｜帕辛寺｜.*停留 60 分｜備註：穿長褲 ／ 脫鞋｜位置 18\.7885,98\.9822 泰國 清邁\n {2}↓ 搭車 12 分\n\[s2\] 18:00｜夜市/);
    expect(text).toContain('⚠ 趕不上：18:20 才到');
    expect(codes.get('s3')?.id).toBe('cccc');
  });
});

describe('讀回答', () => {
  const p = readPlan(PLAN, () => true);
  const { codes } = planLines(p, { go: {}, late: {} }, NOW, null);
  const read = (edits: unknown[], more: unknown[] = []) => readAnswer(JSON.stringify({ answer: '好', items: [{ why: '為什麼', edits }, ...more] }), codes, 2)!;
  it('代號換成那一站，空的欄位是不改', () => {
    expect(read([{ op: 'change', stop: 's1', ...none, stay: 90, by: '' }]).items[0].edits).toEqual([{ op: 'change', id: 'aaaa', stay: 90 }]);
    expect(read([{ op: 'move', stop: 's2', day: 2, after: '', time: '' }]).items[0].edits).toEqual([{ op: 'move', id: 'bbbb', day: 2, after: null }]);
    expect(read([{ op: 'swap', stop: 's3', ...none, name: '帕邢寺', type: 'temple', find: ['Wat Phra Singh', '', 3] }]).items[0].edits).toEqual([{ op: 'swap', id: 'cccc', name: '帕邢寺', type: 'temple', find: ['Wat Phra Singh'] }]);
    expect(read([{ op: 'add', day: 1, after: 's1', ...none, time: '12:00', name: '咖啡', type: '沒有這種', find: [] }]).items[0].edits).toEqual([{ op: 'add', day: 1, after: 'aaaa', name: '咖啡', type: 'other', find: [], time: '12:00' }]);
    expect(read([{ op: 'todo', text: '訂位', due: '2026-02-31' }]).items[0].edits).toEqual([{ op: 'todo', text: '訂位', due: null }]);
  });
  it('有一個動作讀不懂，那一項整個不要；別項照舊', () => {
    const ok = { why: '', edits: [{ op: 'remove', stop: 's2' }] };
    for (const bad of [{ op: 'remove', stop: 's9' }, { op: 'move', stop: 's1', day: 3, after: '', time: '' }, { op: 'move', stop: 's1', day: 1, after: 's1', time: '' }, { op: 'move', stop: 's1', day: 1, after: 's9', time: '' }, { op: 'change', stop: 's1', ...none, time: '25:00', by: '' }, { op: 'boom' }])
      expect(read([{ op: 'remove', stop: 's1' }, bad], [ok]).items).toEqual([{ why: '', edits: [{ op: 'remove', id: 'bbbb' }] }]);
  });
  it('不是 JSON、沒有回答的讀不出來', () => {
    expect(readAnswer('{"answer": "講到一半', codes, 2)).toBeNull();
    expect(readAnswer('{"answer": "", "items": []}', codes, 2)).toBeNull();
  });
});

describe('問一次', () => {
  it('管理者也要一枚順幣，不限一天幾次，看得到這個月額度剩幾 %', async () => {
    const boss = { dev: ME, admin: true };
    expect(await code(askPlan(env, q(), boss, NOW, GOOD))).toBe(400);
    await give(ASK_PER_DAY + 2);
    for (let i = 0; i <= ASK_PER_DAY; i++) expect((await askPlan(env, q(), boss, NOW + i, GOOD)).left).toBeGreaterThan(80);
    expect(await coins()).toBe(1);
  });
  it('回答的樣子、花了多少', async () => {
    const r = await askPlan(env, q(), BOSS, NOW, GOOD);
    expect(r).toEqual({ answer: '第二天可以晚一點。', items: [{ why: '比較不趕', edits: [{ op: 'change', id: 'cccc', time: '16:30' }] }], left: 99 });
    expect(await spent()).toBe(5000 * 2 + 2000 * 10);
  });
  it('其他人扣一枚，不回額度；沒有順幣不能問，也不花錢', async () => {
    expect(await code(askPlan(env, q(), MINE, NOW, GOOD))).toBe(400);
    expect(await spent()).toBe(0);
    await give(2);
    expect((await askPlan(env, q(), MINE, NOW, GOOD)).left).toBeUndefined();
    expect(await coins()).toBe(1);
  });
  it('連不上、讀不出來、不肯回答：順幣退回，連不上的不算錢', async () => {
    await give(1);
    expect(await code(askPlan(env, q(), MINE, NOW, async () => Promise.reject(new Error('down'))))).toBe(503);
    expect([await coins(), await spent()]).toEqual([1, 0]);
    expect(await code(askPlan(env, q(), MINE, NOW, reply('不是 JSON', 'max_tokens')))).toBe(422);
    expect(await code(askPlan(env, q(), MINE, NOW, reply('', 'refusal')))).toBe(422);
    expect(await coins()).toBe(1);
    expect(await spent()).toBe(2 * 30_000);
  });
  it('同一個代碼再問一次不再收，只有一次', async () => {
    await give(3);
    const token = 'abcdefgh12345678';
    await askPlan(env, q({ token }), MINE, NOW, GOOD);
    await askPlan(env, q({ token }), MINE, NOW + 5, GOOD);
    expect(await coins()).toBe(2);
    await askPlan(env, q({ token }), MINE, NOW + 9, GOOD);
    expect(await coins()).toBe(1);
  });
  it('上一個還在想不能再問；中斷太久的順幣退回', async () => {
    await give(2);
    let go: () => void = () => {};
    const slow: PlanAsk = (e, p) => new Promise<void>((r) => (go = r)).then(() => GOOD(e, p));
    const first = askPlan(env, q(), MINE, NOW, slow);
    while ((await coins()) === 2) await new Promise((r) => setTimeout(r, 5));
    expect(await code(askPlan(env, q(), MINE, NOW + 1, GOOD))).toBe(409);
    while (go.toString() === '() => {}') await new Promise((r) => setTimeout(r, 5));
    go();
    await first;
    await env.DB.prepare("UPDATE item_grants SET used_for = 'planask:wait:zzzzzzzz' WHERE used_for LIKE 'planask:%'").run();
    await askPlan(env, q(), MINE, NOW + 400, GOOD);
    expect(await coins()).toBe(1);
  });
  it('一天最多幾次、這個月的額度用完就停（順幣退回）', async () => {
    await give(ASK_PER_DAY + 2);
    for (let i = 0; i < ASK_PER_DAY; i++) await askPlan(env, q(), MINE, NOW + i, GOOD);
    expect(await code(askPlan(env, q(), MINE, NOW + 60, GOOD))).toBe(429);
    await env.DB.prepare("UPDATE woof_spend SET micro = ? WHERE month = 'plan:2026-12'").bind(ASK_MONTH_CAP - 1000).run();
    expect(await code(askPlan(env, q(), BOSS, NOW + 60, GOOD))).toBe(402);
    expect(await code(askPlan(env, q(), MINE, NOW + 90_000, GOOD))).toBe(402);
    expect(await coins()).toBe(2);
  });
  it('沒寫問題、沒有站的不能問；還沒取名稱的可以', async () => {
    expect(await code(askPlan(env, q({ question: ' ' }), BOSS, NOW, GOOD))).toBe(400);
    expect(await code(askPlan(env, q({ plan: { ...PLAN, stops: undefined } }), BOSS, NOW, GOOD))).toBe(400);
    expect(await code(askPlan(env, q({ plan: { ...PLAN, title: '' } }), BOSS, NOW, GOOD))).toBe(200);
  });
});

describe('接著問', () => {
  const turn = (n: number, items: unknown = []) => ({ q: `問題${n}`, a: `回答${n}`, items });
  it('前幾次的問答、每項放進去了沒有跟新的問題一起送；沒有前面的照舊', async () => {
    const sent: string[] = [];
    const spy: PlanAsk = (e, p) => {
      sent.push(p.user);
      return GOOD(e, p);
    };
    await askPlan(env, q(), BOSS, NOW, spy);
    await askPlan(env, q({ question: '第二個換近一點的', past: [turn(1, [{ text: '比較不趕：改 按摩', put: true }, { text: '換 夜市 → 瓦洛洛\n市場', put: false }])] }), BOSS, NOW, spy);
    expect(sent[0]).toMatch(/\n\n使用者說：「第二天輕鬆一點」$/);
    expect(sent[1]).toMatch(/前面問過的（舊的在前）：\n使用者：「問題1」\n你：回答1\n你建議的：\n {2}1\. （放進去了）比較不趕：改 按摩\n {2}2\. （沒有放）換 夜市 → 瓦洛洛 ／ 市場\n\n使用者現在說：「第二個換近一點的」$/);
  });
  it('只帶最後 5 次，太長的切短，亂寫的不要', () => {
    const t = pastLines([...Array.from({ length: 7 }, (_, i) => turn(i + 1)), turn(8, [{ text: '長'.repeat(900) }, null])]);
    expect(t).not.toContain('問題3');
    expect(t.match(/使用者：/g)).toHaveLength(5);
    expect(t.length).toBeLessThan(400);
    for (const bad of [undefined, null, 'x', [], [null, 3, {}, { q: '只有問題' }]]) expect(pastLines(bad)).toBe('');
  });
});

describe('從零排', () => {
  const st = (name: string, more: Record<string, unknown> = {}) => ({ time: '10:00', stay: 60, name, type: 'temple', find: ['Wat'], what: '', note: '', ...more });
  const DRAFT = {
    answer: '第一天古城，第二天尼曼。',
    title: '清邁兩天',
    note: '建議住古城',
    todos: [{ text: '換泰銖', due: '' }, { text: '', due: '' }],
    days: [
      { lat: 18.7883, lng: 98.9853, note: '', stops: [st('帕辛寺', { what: '拜拜' }), st('週日步行街', { time: '18:00', type: '沒有這種', find: ['Sunday Walking Street', 3] }), st('')] },
      { lat: 18.8, lng: 98.97, note: '走路就好', stops: [st('One Nimman', { time: '25:00', stay: 0 })] },
      { lat: 0, lng: 0, note: '', stops: [st('多的一天')] },
    ],
  };
  const blank = (more: Record<string, unknown> = {}) => ({ plan: { title: '', days: 2, startDate: '2027-01-03', stops: [], ...more }, question: '清邁，喜歡寺廟' });
  it('還沒有任何一站：排成每一天的草稿，多的天數、沒名字的站不要', async () => {
    let sent = '';
    const r = await askPlan(env, blank(), BOSS, NOW, (e, p) => {
      sent = p.user;
      return reply(DRAFT)(e, p);
    });
    expect(sent).toContain('去 2 天，每天的日期：第 1 天 2027/1/3（週日）、第 2 天 2027/1/4（週一）');
    expect(sent).toContain('使用者說：「清邁，喜歡寺廟」');
    expect(r).toMatchObject({ answer: '第一天古城，第二天尼曼。', items: [], left: 99 });
    expect(r.draft).toEqual({
      title: '清邁兩天',
      days: 2,
      startDate: '2027-01-03',
      note: '建議住古城',
      dayNotes: [null, '走路就好'],
      todos: [{ text: '換泰銖', due: null }],
      near: [{ lat: 18.79, lng: 98.99 }, { lat: 18.8, lng: 98.97 }],
      stops: [
        { day: 1, time: '10:00', stay: 60, name: '帕辛寺', type: 'temple', find: ['Wat'], what: '拜拜', note: null },
        { day: 1, time: '18:00', stay: 60, name: '週日步行街', type: 'other', find: ['Sunday Walking Street'], what: null, note: null },
        { day: 2, time: null, stay: null, name: 'One Nimman', type: 'temple', find: ['Wat'], what: null, note: null },
      ],
    });
  });
  it('一樣一枚順幣；AI 說還缺什麼的，把那句話給使用者、順幣退回', async () => {
    await give(2);
    await askPlan(env, blank(), MINE, NOW, reply(DRAFT));
    expect(await coins()).toBe(1);
    await expect(askPlan(env, blank(), MINE, NOW + 1, reply({ ...DRAFT, answer: '想去哪個城市？', days: [] }))).rejects.toThrow('想去哪個城市？（順幣退回了）');
    expect(await code(askPlan(env, blank(), MINE, NOW + 2, reply('{"answer": "', 'max_tokens')))).toBe(422);
    expect(await coins()).toBe(1);
  });
  it('天數、日期亂寫的當 1 天、沒有日期；沒寫想去哪裡的不能問', async () => {
    let sent = '';
    await askPlan(env, blank({ days: 30, startDate: '2027-02-31' }), BOSS, NOW, (e, p) => {
      sent = p.user;
      return reply(DRAFT)(e, p);
    });
    expect(sent).toContain('去 1 天，還沒定出發日期');
    expect(await code(askPlan(env, { ...blank(), question: '' }, BOSS, NOW, GOOD))).toBe(400);
  });
});
