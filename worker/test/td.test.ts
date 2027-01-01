import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { finishRat, GAMES, purgeRat, ratBoard, type RatPlayer, settleRat, startRat } from '../src/rat';
import { ReportError } from '../src/reports';
import { COINS_PER_IP_DAY, FIRST_COINS, WEEK_COINS } from '../../web/src/rat-rules';
import market from '../../web/src/td-stages/market.json';
import { TD_OPEN } from '../../web/src/td-rules';
import { FASTEST, HZ } from '../../web/src/td-sim';
import { playTd } from '../../web/test/td-bot';

/** 守住果菜市場（2027-01-01）：成績、順幣跟滅鼠行動同一套，用真的 D1 */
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
const NOW = Date.UTC(2026, 11, 30, 4) / 1000;
const who = (dev: string | null, admin = true, ip = `ip-${dev}`): RatPlayer & { account: boolean } => ({ dev, ip, admin, account: false });
const fail = (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: unknown) => (e instanceof ReportError ? e.message : `!! ${String(e)}`));
const good = playTd(market, 77);
const sec = good.tick / HZ;
async function play(p: RatPlayer & { account: boolean }, now: number, log = good.log.join(','), took = sec / FASTEST + 1): ReturnType<typeof finishRat> {
  const { run } = await startRat(env, { stage: 'market' }, p, now);
  await env.DB.prepare('UPDATE rat_runs SET seed = 77 WHERE id = ?').bind(run).run();
  return finishRat(env, { run, log }, p, Math.ceil(now + took));
}

describe('守住果菜市場：成績和順幣', () => {
  it('分數由伺服器重算；第一次過關 3 枚、同一週不再給、下一週 1 枚；沒有收集卡', async () => {
    expect(good.phase).toBe('won');
    const a = await play(who('a'), NOW);
    expect([a.score, a.clear, a.coins, a.have, a.rank, a.best, a.card]).toEqual([good.score, true, FIRST_COINS, FIRST_COINS, 1, true, undefined]);
    expect((await play(who('a'), NOW + 4000)).coins).toBe(0);
    expect((await play(who('a'), NOW + 7 * 86400)).coins).toBe(WEEK_COINS);
  });
  it('沒守住有分數、沒有順幣', async () => {
    const lost = playTd(market, 77, ['0p']);
    const r = await play(who('a'), NOW, lost.log.join(','), lost.tick / HZ);
    expect([r.clear, r.coins, r.score, r.why]).toEqual([false, 0, lost.score, '5 波都守住才有順幣']);
  });
  it('比兩倍速還快、亂編的不算', async () => {
    expect(await fail(play(who('a'), NOW, good.log.join(','), sec / FASTEST - 10))).toContain('時間不對');
    expect(await fail(play(who('b'), NOW, '0n,5d'))).toContain('成績不算');
  });
  it('跟滅鼠行動的排行榜、順幣分開；同一個網路一天的上限一起算', async () => {
    await play(who('a'), NOW);
    expect((await ratBoard(env, 'market', who('a'), NOW)).week).toHaveLength(1);
    expect((await ratBoard(env, 'minquan60', who('a'), NOW)).week).toHaveLength(0);
    for (let i = 1; i < COINS_PER_IP_DAY; i++) expect((await play(who(`d${i}`, true, 'ip-a'), NOW + i)).coins).toBe(FIRST_COINS);
    expect((await play(who('z', true, 'ip-a'), NOW + 9)).why).toContain('同一個網路');
  });
  it('還沒開放：不是管理者不能玩、不結算；沒有這一關的 404', async () => {
    expect(GAMES.market.open).toBe(TD_OPEN);
    if (!TD_OPEN) {
      expect(await fail(startRat(env, { stage: 'market' }, who('a', false), NOW))).toBe('「守住果菜市場」還沒開放');
      await play(who('a'), NOW);
      await settleRat(env, NOW + 7 * 86400);
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM rat_weeks WHERE stage = 'market'").first('n')).toBe(0);
    }
    for (const s of ['constructor', 'x', null]) expect(await fail(startRat(env, { stage: s }, who('a'), NOW))).toBe('沒有這一關');
    expect(await purgeRat(env, NOW + 40 * 86400, NOW + 10 * 86400)).toBeGreaterThanOrEqual(0);
  });
});
