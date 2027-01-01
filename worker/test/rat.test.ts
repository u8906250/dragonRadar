import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myCards } from '../src/cards';
import type { Env } from '../src/env';
import { finishRat, purgeRat, ratBoard, type RatPlayer, RUNS_PER_HOUR, RUNS_PER_IP_HOUR, settleRat, STAGE_DATA, startRat } from '../src/rat';
import { ReportError } from '../src/reports';
import { COINS_PER_IP_DAY, FIRST_COINS, PRIZES, type RatFinish, REACH_M, roundSpots, RUN_MPS, SEAL_S, WEEK_COINS, weekOf, weekStart } from '../../web/src/rat-rules';

/** 滅鼠行動（2026-12-28）：成績、順幣、排行榜用真的 D1 */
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
beforeEach(async () => {
  for (const t of ['rat_runs', 'rat_weeks', 'item_grants', 'accounts', 'card_claims']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const STAGE = 'minquan60';
const S = STAGE_DATA[STAGE];
// 2026-12-30（星期三）中午
const NOW = Date.UTC(2026, 11, 30, 4) / 1000;
const who = (dev: string | null, ip = `ip-${dev}`, account = false): RatPlayer & { account: boolean } => ({ dev, ip, admin: true, account });
/** 老實跑完一場的紀錄：照順序跑過去封洞；extra 每個洞多花幾秒 */
function honest(seed: number, rounds = 3, extra = 1): { log: Array<{ t: number; ok: 0 | 1; e: string }>; sec: number } {
  let [at, sec] = [S.start as number[], 0];
  const log = Array.from({ length: rounds }, (_, k) => {
    let t = 0;
    // 近的先去
    const todo = [...roundSpots(S, seed, k).holes];
    const far = (i: number): number => Math.hypot(S.holes[i][0] - at[0], S.holes[i][1] - at[1]);
    const e = Array.from(todo).map(() => {
      const i = todo.sort((a, b) => far(a) - far(b)).shift()!;
      const p = S.holes[i];
      t += Math.max(0, Math.hypot(p[0] - at[0], p[1] - at[1]) - REACH_M) / RUN_MPS + SEAL_S + extra;
      at = p;
      return `${Math.floor(t * 10)}s,${Math.floor(t * 10)}h${i}`;
    });
    sec += t;
    return { t: Math.ceil(t * 10), ok: 1 as const, e: e.join(',') };
  });
  return { log, sec };
}
async function play(p: RatPlayer & { account: boolean }, now: number, extra = 1, rounds = 3): Promise<RatFinish> {
  const { run } = await startRat(env, { stage: STAGE }, p, now);
  // 每場同一組鼠洞，分數才比得出快慢
  await env.DB.prepare('UPDATE rat_runs SET seed = 77 WHERE id = ?').bind(run).run();
  const h = honest(77, rounds, extra);
  return (await finishRat(env, { run, log: h.log }, p, now + Math.ceil(h.sec) + 1)) as RatFinish;
}
const fail = (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: unknown) => (e instanceof ReportError ? e.message : `!! ${String(e)}`));

describe('滅鼠行動：成績和順幣', () => {
  it('第一次過關給 3 枚，同一週再過關不給，下一週第一次給 1 枚', async () => {
    const a = await play(who('a'), NOW);
    expect(a.clear).toBe(true);
    expect([a.coins, a.have, a.rank, a.best]).toEqual([FIRST_COINS, FIRST_COINS, 1, true]);
    expect(a.board.got).toEqual({ first: true, week: true });
    const b = await play(who('a'), NOW + 4000);
    expect([b.coins, b.have]).toEqual([0, FIRST_COINS]);
    expect(b.why).toContain('這週');
    const c = await play(who('a'), NOW + 7 * 86400);
    expect([c.coins, c.have]).toEqual([WEEK_COINS, FIRST_COINS + WEEK_COINS]);
    const d = await play(who('a'), NOW + 7 * 86400 + 4000);
    expect(d.coins).toBe(0);
  });
  it('沒過關有分數、沒有順幣，之後第一次過關照樣給', async () => {
    const a = await play(who('a'), NOW, 1, 2);
    expect([a.clear, a.rounds, a.coins]).toEqual([false, 2, 0]);
    expect(a.score).toBeGreaterThan(700);
    expect((await play(who('a'), NOW + 4000)).coins).toBe(FIRST_COINS);
  });
  it('第一次過關有一張收集卡，寫第幾位；沒過關沒有、再過關不重複給，順幣拿不到的照樣有卡', async () => {
    expect((await play(who('z'), NOW, 1, 2)).card).toBeUndefined();
    const a = await play(who('a', 'same'), NOW);
    expect(a.card).toMatchObject({ card: 'rat', place: '民權東路三段60巷', serial: 1 });
    expect((await play(who('a', 'same'), NOW + 4000)).card).toBeUndefined();
    for (let i = 0; i < COINS_PER_IP_DAY - 1; i++) await play(who(`s${i}`, 'same'), NOW + i);
    const b = await play(who('b', 'same'), NOW + 100);
    expect([b.coins, b.card?.serial]).toEqual([0, COINS_PER_IP_DAY + 1]);
    expect((await myCards(env, 'a')).cards.map((c) => c.card)).toEqual(['rat']);
  });
  it('有收集卡以前就過關的人補一張（0088），照過關的先後', async () => {
    await play(who('late'), NOW + 500);
    await play(who('early'), NOW);
    await play(who('lost'), NOW, 1, 2);
    await env.DB.prepare('DELETE FROM card_claims').run();
    const sql = files['../migrations/0088_rat_card.sql'].replace(/^\s*--.*$/gm, '').trim().replace(/;$/, '');
    for (let i = 0; i < 2; i++) await env.DB.prepare(sql).run();
    expect((await myCards(env, 'early')).cards).toMatchObject([{ card: 'rat', place: '民權東路三段60巷', serial: 1 }]);
    expect((await myCards(env, 'late')).cards).toMatchObject([{ card: 'rat', serial: 2 }]);
    expect((await myCards(env, 'lost')).cards).toEqual([]);
  });
  it('同一個網路一天最多 3 次拿得到，隔天又可以', async () => {
    for (let i = 0; i < COINS_PER_IP_DAY; i++) expect((await play(who(`x${i}`, 'same'), NOW + i * 600)).coins).toBe(FIRST_COINS);
    const late = await play(who('x9', 'same'), NOW + 3000);
    expect(late.coins).toBe(0);
    expect(late.why).toContain('同一個網路');
    expect((await play(who('x9', 'same'), NOW + 86400)).coins).toBe(FIRST_COINS);
  });
  it('一場只能送一次、別人的不能送、放太久不算', async () => {
    const { run, seed } = await startRat(env, { stage: STAGE }, who('a'), NOW);
    const h = honest(seed);
    const at = NOW + Math.ceil(h.sec) + 1;
    expect(await fail(finishRat(env, { run, log: h.log }, who('b'), at))).toBe('沒有這一場');
    expect(await fail(finishRat(env, { run, log: h.log }, who('a'), NOW + 3601))).toContain('放太久');
    expect(await fail(finishRat(env, { run, log: h.log }, who('a'), NOW + 20))).toContain('時間不對');
    expect(await fail(finishRat(env, { run, log: h.log }, who('a'), at))).toBe('ok');
    expect(await fail(finishRat(env, { run, log: h.log }, who('a'), at + 5))).toContain('送過了');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM item_grants').first<{ n: number }>())?.n).toBe(FIRST_COINS);
  });
  it('亂編的紀錄不算：太快、洞不對、老鼠太多、沒封完就過關', async () => {
    const send = async (f: (log: ReturnType<typeof honest>['log'], seed: number) => unknown): Promise<string> => {
      const { run, seed } = await startRat(env, { stage: STAGE }, who('a'), NOW);
      return fail(finishRat(env, { run, log: f(honest(seed).log, seed) }, who('a'), NOW + 900));
    };
    expect(await send((l) => l)).toBe('ok');
    expect(await send((l) => l.map((r) => ({ ...r, t: 50, e: r.e.split(',').filter((x) => x.includes('h')).map((x) => x.replace(/^\d+/, '40')).join(',') })))).toContain('太快');
    expect(await send((l, seed) => [{ ...l[0], e: l[0].e.replace(/h\d+$/, `h${S.holes.findIndex((_, i) => !roundSpots(S, seed, 0).holes.includes(i))}`) }])).toContain('沒有這個鼠洞');
    expect(await send((l) => [{ ...l[0], e: `${Array.from({ length: 90 }, () => '20r').join(',')}` }])).toContain('老鼠太多');
    expect(await send((l) => [{ t: 300, ok: 1, e: '' }, l[1]])).toContain('還沒封完');
    expect(await send(() => 'x')).toContain('回合數');
    expect(await send((l) => [{ ...l[0], ok: 0 }, l[1], l[2]])).toContain('前一回合');
  });
  it('一小時最多開幾場', async () => {
    for (let i = 0; i < RUNS_PER_HOUR; i++) await startRat(env, { stage: STAGE }, who('a'), NOW + i);
    expect(await fail(startRat(env, { stage: STAGE }, who('a'), NOW + 100))).toContain('太多場');
    expect(await fail(startRat(env, { stage: 'nope' }, who('a'), NOW))).toContain('沒有這一關');
  });
  it('開放給大家：不是管理者也能玩、看排行榜；同一個網路一直換裝置開也有上限', async () => {
    const guest = (i: number) => ({ dev: `g${i}`, ip: 'same', admin: false });
    for (let i = 0; i < RUNS_PER_IP_HOUR; i++) await startRat(env, { stage: STAGE }, guest(i), NOW);
    expect(await fail(startRat(env, { stage: STAGE }, guest(999), NOW + 60))).toContain('太多場');
    expect((await startRat(env, { stage: STAGE }, { ...guest(999), ip: 'other' }, NOW + 60)).run).toHaveLength(36);
    expect((await startRat(env, { stage: STAGE }, guest(999), NOW + 3700)).run).toHaveLength(36);
    expect((await ratBoard(env, STAGE, guest(1), NOW)).week).toEqual([]);
  });
});

describe('滅鼠行動：排行榜', () => {
  it('一個人只算最好的一場，有暱稱的寫暱稱，自己標出來', async () => {
    await env.DB.prepare("INSERT INTO accounts (id, user_handle, nickname, nickname_checked, created_at) VALUES ('acc1', 'h1', '阿虎', 1, 0), ('acc2', 'h2', '沒審過', 0, 0)").run();
    await play(who('acc1'), NOW, 3);
    const top = await play(who('acc1'), NOW + 4000, 0.5);
    await play(who('acc2'), NOW, 5);
    await play(who('guest'), NOW, 2);
    const b = await ratBoard(env, STAGE, who('guest'), NOW + 8000);
    expect(b.week.map((r) => [r.rank, r.name, r.me])).toEqual([[1, '阿虎', false], [2, null, true], [3, null, false]]);
    expect(b.week[0].score).toBe(top.score);
    expect(b.players).toBe(3);
    // 下一週：這週的清空，全部的還在
    const next = await ratBoard(env, STAGE, who('guest'), NOW + 7 * 86400);
    expect([next.week.length, next.all.length]).toEqual([0, 3]);
  });
  it('星期一結算：前三名有帳號的才發，只發一次；人太少不發', async () => {
    const ends = weekStart(weekOf(NOW) + 1);
    // 台灣時間星期一 0 點
    expect(new Date((ends + 8 * 3600) * 1000).toISOString()).toBe('2027-01-04T00:00:00.000Z');
    await env.DB.prepare("INSERT INTO accounts (id, user_handle, created_at) VALUES ('acc1', 'h1', 0), ('acc3', 'h3', 0)").run();
    await play(who('acc1', 'i1'), NOW, 0.5);
    await play(who('noacc', 'i2'), NOW, 1);
    await play(who('acc3', 'i3'), NOW, 2);
    await play(who('d4', 'i4'), NOW, 3);
    const count = async (): Promise<unknown> => (await env.DB.prepare("SELECT device_id AS d, COUNT(*) AS n FROM item_grants WHERE reason LIKE '%top%' GROUP BY device_id ORDER BY d").all()).results;
    // 4 個人不發
    await settleRat(env, ends + 60);
    expect(await count()).toEqual([]);
    await env.DB.prepare('DELETE FROM rat_weeks').run();
    await play(who('d5', 'i5'), NOW, 4);
    expect(await settleRat(env, ends - 60)).toBe(0);
    await env.DB.prepare('DELETE FROM rat_weeks').run();
    expect(await settleRat(env, ends + 60)).toBe(PRIZES[0] + PRIZES[2]);
    expect(await count()).toEqual([{ d: 'acc1', n: PRIZES[0] }, { d: 'acc3', n: PRIZES[2] }]);
    expect(await settleRat(env, ends + 3700)).toBe(0);
  });
  it('30 天後只留最好的一場，網路位置清掉', async () => {
    await play(who('a'), NOW, 3);
    const best = await play(who('a'), NOW + 4000, 0.5);
    await startRat(env, { stage: STAGE }, who('a'), NOW + 5000);
    await purgeRat(env, NOW + 40 * 86400, NOW + 10 * 86400);
    const left = (await env.DB.prepare('SELECT score, ip_hash FROM rat_runs').all()).results;
    expect(left).toEqual([{ score: best.score, ip_hash: null }]);
  });
});
