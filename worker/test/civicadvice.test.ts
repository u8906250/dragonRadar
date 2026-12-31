import type Anthropic from '@anthropic-ai/sdk';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import items from '../migrations/0046_report_rewards.sql?raw';
import wishes from '../migrations/0048_wishes.sql?raw';
import builds from '../migrations/0073_woof_builds.sql?raw';
import builder from '../migrations/0075_woof_builder.sql?raw';
import civic from '../migrations/0079_civic_proposals.sql?raw';
import advice from '../migrations/0080_civic_advice.sql?raw';
import { ADVICE_PER_DAY, type AdviceAsk, type AdviceCheck, askAdvice, decideAdvice, listAdvice, rateAdvice, removeAdvice } from '../src/civicAdvice';
import type { Env } from '../src/env';

/** 市政小幫手的建議（2026-12-22）：文山區低收入戶資格審查爭議（測試裡當成有寫地點）、沒寫地點的（放在市政府裡面，先不能問）、遮陽傘、結案的、別的雷達的 */
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const tables = [
    'CREATE TABLE admin_push_subscriptions (endpoint TEXT, p256dh TEXT, auth TEXT)',
    'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER)',
    'CREATE TABLE posts (id TEXT PRIMARY KEY, text TEXT, module TEXT)',
    'CREATE TABLE events (id INTEGER PRIMARY KEY, post_id TEXT, title TEXT, place_text TEXT, extra TEXT, kind TEXT, status TEXT, merged_into INTEGER)',
    'CREATE TABLE issue_updates (id INTEGER PRIMARY KEY, event_id INTEGER, post_id TEXT, place_key TEXT, status TEXT, title TEXT, posted_at INTEGER)',
  ];
  for (const sql of [items, wishes, builds, builder, civic, advice, ...tables]) for (const s of sql.replace(/^--.*$/gm, '').split(';')) if (s.trim()) await DB.prepare(s.trim()).run();
  const AI = { run: async () => ({ response: JSON.stringify({ category: 'none', reason: '' }) }) };
  env = { DB, AI, AI_MODEL: '@cf/test/model' } as unknown as Env;
  await DB.prepare(
    "INSERT INTO posts VALUES ('p1', '【台北市寒冬悲歌】公所承辦人員要求證明母親是否還活著，低收入戶改列中低收入戶', 'party'), ('p2', '信義區行人遮陽傘一座 744 萬', 'party'), ('p3', '活動', 'current')",
  ).run();
  await DB.prepare(
    `INSERT INTO events VALUES (2771, 'p1', '文山區低收入戶資格審查爭議', '文山區公所', '{"type":"other"}', 'store', 'active', NULL),
      (2772, 'p1', '沒寫地點的', '沒寫地點（先放在台北市政府）', '{"type":"other","no_place":true}', 'store', 'active', NULL),
      (2514, 'p2', '信義區行人遮陽傘', '遠雄金融中心南側', '{"type":"other"}', 'store', 'active', NULL),
      (2600, 'p2', '結案的', '某地', '{"closed_at":1}', 'store', 'active', NULL),
      (3000, 'p3', '活動', '市府', '{}', 'activity', 'active', NULL)`,
  ).run();
  await DB.prepare("INSERT INTO issue_updates VALUES (1, 2514, 'p2', 'x', 'approved', '行人遮陽傘補土已粉刷', 1765670400)").run();
}, 30_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  for (const t of ['civic_advice', 'civic_advice_ratings', 'woof_spend', 'item_grants', 'sqlite_sequence']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const T0 = Date.UTC(2026, 11, 22, 4) / 1000;
const ANSWER = {
  items: [
    { title: '戶政與社會局資料串接', detail: '請社會局和戶政事務所建立更改身分證字號後的資料比對流程，不再要求申請人自己證明。', build: false },
    { title: '區公所主動協助查證', detail: '查不到親屬資料時由承辦人員協助查詢，查證期間先照原資格發放補助。', build: false },
  ],
  note: '問題出在資料查不到時的處理流程',
};
function fake(answer: unknown = ANSWER, stop: Anthropic.StopReason = 'end_turn'): { ask: AdviceAsk; got: string[] } {
  const got: string[] = [];
  return {
    got,
    ask: async (_, __, user) => {
      got.push(user);
      return { stop_reason: stop, content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer), citations: null }], usage: { input_tokens: 2000, output_tokens: 1500 } } as Awaited<ReturnType<AdviceAsk>>;
    },
  };
}
const down: AdviceAsk = async () => {
  throw new Error('connection reset');
};
let given = 0;
const give = async (who: string, n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at) VALUES (?, 'coin', ?, 0)").bind(who, `t:${given++}`).run();
};
const coins = async (who: string): Promise<number> => (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = ? AND used_at IS NULL").bind(who).first<{ n: number }>())!.n;
const spent = async (): Promise<number> => (await env.DB.prepare('SELECT micro FROM woof_spend').first<{ micro: number }>())?.micro ?? 0;
const ok: AdviceCheck = async () => null;

describe('市政小幫手的建議', () => {
  it('問一次 1 枚順幣：他讀過問題、原貼文、後續進度後回答，大家都看得到、記實際花的', async () => {
    await give('amy', 2);
    const c = fake();
    const a = await askAdvice(env, { issue: 2771, question: '公所要人證明母親還活著，有什麼辦法改善？' }, T0, 'amy', c.ask, ok);
    expect(a).toMatchObject({ issue: 2771, status: 'done', public: true, mine: true, items: ANSWER.items, note: ANSWER.note });
    expect(await coins('amy')).toBe(1);
    // 沒寫地點的不寫「台北市政府」，給原貼文、問的問題
    expect(c.got[0]).toContain('地點：文山區公所');
    expect(c.got[0]).not.toContain('先放在台北市政府');
    expect(c.got[0]).toContain('證明母親是否還活著');
    expect(c.got[0]).toContain('市民問：「公所要人證明母親還活著，有什麼辦法改善？」');
    // 實際花的：輸入 2000 × 4 + 輸出 1500 × 20
    expect(await spent()).toBe(2000 * 4 + 1500 * 20);
    expect(await listAdvice(env, 'bob', 2771, T0)).toMatchObject([{ id: a.id, question: '公所要人證明母親還活著，有什麼辦法改善？' }]);
    expect((await listAdvice(env, 'bob', 2771, T0))[0].mine).toBeUndefined();
    // 有後續進度、之前的回答的那一則也給他看
    await give('bob', 1);
    const d = fake();
    await askAdvice(env, { issue: 2514, question: '傘太貴了有別的辦法嗎' }, T0, 'bob', d.ask, ok);
    expect(d.got[0]).toContain('行人遮陽傘補土已粉刷');
    const e = fake();
    await askAdvice(env, { issue: 2514, question: '那晚上呢' }, T0 + 10, null, e.ask, ok);
    expect(e.got[0]).toContain('「傘太貴了有別的辦法嗎」→ 戶政與社會局資料串接');
  });

  it('不能問的：別的雷達、結案的、市政府裡面的、找不到的、順幣不夠、審核沒過、一天太多次', async () => {
    const c = fake();
    await expect(askAdvice(env, { issue: 3000, question: '怎麼辦' }, T0, null, c.ask, ok)).rejects.toThrow('找不到這則市政問題');
    await expect(askAdvice(env, { issue: 2600, question: '怎麼辦' }, T0, null, c.ask, ok)).rejects.toThrow('已經結案');
    // 市政府裡面的（沒寫地點）：之後開放進去再問（2026-12-22 使用者說的）
    await expect(askAdvice(env, { issue: 2772, question: '怎麼辦' }, T0, null, c.ask, ok)).rejects.toThrow('之後開放進去');
    await expect(askAdvice(env, { issue: 2771, question: ' ' }, T0, null, c.ask, ok)).rejects.toThrow('想問他什麼');
    await expect(askAdvice(env, { issue: 2771, question: '怎麼辦' }, T0, 'amy', c.ask, ok)).rejects.toThrow('順幣不夠');
    await give('amy', ADVICE_PER_DAY + 2);
    await expect(askAdvice(env, { issue: 2771, question: '罵人的話' }, T0, 'amy', c.ask, async () => '辱罵')).rejects.toThrow('這個問題不能問：辱罵');
    expect(c.got).toHaveLength(0);
    for (let i = 0; i < ADVICE_PER_DAY; i++) await askAdvice(env, { issue: 2771, question: `問題 ${i}` }, T0 + i, 'amy', c.ask, ok);
    await expect(askAdvice(env, { issue: 2771, question: '再一個' }, T0 + 99, 'amy', c.ask, ok)).rejects.toThrow('一天最多問');
    // 管理員不用順幣、不限次數
    await askAdvice(env, { issue: 2771, question: '管理員問' }, T0 + 99, null, c.ask, ok);
    expect(await coins('amy')).toBe(2);
  });

  it('沒問成退順幣：連不上、拒絕回答、讀不出來；跟這則無關的只有自己看得到', async () => {
    await give('amy', 1);
    await expect(askAdvice(env, { issue: 2771, question: '怎麼辦' }, T0, 'amy', down, ok)).rejects.toThrow('順幣退回了');
    expect(await coins('amy')).toBe(1);
    expect(await spent()).toBe(0);
    await expect(askAdvice(env, { issue: 2771, question: '怎麼辦' }, T0, 'amy', fake(ANSWER, 'refusal').ask, ok)).rejects.toThrow('沒辦法回答');
    await expect(askAdvice(env, { issue: 2771, question: '怎麼辦' }, T0, 'amy', fake('不是 JSON').ask, ok)).rejects.toThrow('沒辦法回答');
    expect(await coins('amy')).toBe(1);
    expect(await listAdvice(env, 'amy', 2771, T0)).toEqual([]);
    const a = await askAdvice(env, { issue: 2771, question: '今天天氣好嗎' }, T0, 'amy', fake({ items: [], note: '這跟這則市政問題無關' }).ask, ok);
    expect(a).toMatchObject({ public: false, items: [], note: '這跟這則市政問題無關' });
    expect(await coins('amy')).toBe(0);
    expect(await listAdvice(env, 'bob', 2771, T0)).toEqual([]);
    // 想到一半斷掉的（伺服器中斷）：5 分鐘後當作沒問成、退順幣
    await give('amy', 1);
    const never: AdviceAsk = () => new Promise(() => undefined);
    void askAdvice(env, { issue: 2771, question: '斷掉' }, T0, 'amy', never, ok);
    // 同時跑很多測試時 0.3 秒不一定扣得完：等到扣了為止
    await expect.poll(() => coins('amy'), { timeout: 10_000 }).toBe(0);
    expect((await listAdvice(env, 'amy', 2771, T0))[0]).toMatchObject({ status: 'think' });
    await expect(askAdvice(env, { issue: 2771, question: '再問' }, T0 + 1, 'amy', fake().ask, ok)).rejects.toThrow('還在想你上一個問題');
    expect((await listAdvice(env, 'amy', 2771, T0 + 301))[0]).toMatchObject({ status: 'done' });
    expect(await coins('amy')).toBe(1);
  });

  it('評分一人一票可以改、自己問的不能評；管理員採用給問的人 100 枚（只給一次）、不採用收起來、刪掉', async () => {
    await give('amy', 1);
    const a = await askAdvice(env, { issue: 2771, question: '怎麼辦' }, T0, 'amy', fake().ask, ok);
    await expect(rateAdvice(env, a.id, 'amy', { stars: 5 }, T0)).rejects.toThrow('自己問的');
    await expect(rateAdvice(env, a.id, 'bob', { stars: 0 }, T0)).rejects.toThrow('1 到 5');
    await rateAdvice(env, a.id, 'bob', { stars: 2 }, T0);
    await rateAdvice(env, a.id, 'bob', { stars: 4 }, T0);
    expect(await rateAdvice(env, a.id, 'cat', { stars: 5 }, T0)).toMatchObject({ stars: 4.5, votes: 2, myStars: 5 });
    expect((await listAdvice(env, null, 2771, T0))[0]).toMatchObject({ asked: true, usd: 0.04 });
    expect(await decideAdvice(env, a.id, { decision: 'adopted' }, T0)).toEqual({ reward: 100 });
    expect(await coins('amy')).toBe(100);
    await decideAdvice(env, a.id, { decision: null }, T0);
    expect(await decideAdvice(env, a.id, { decision: 'adopted' }, T0)).toEqual({ reward: 0 });
    expect(await coins('amy')).toBe(100);
    await expect(decideAdvice(env, a.id, { decision: 'maybe' }, T0)).rejects.toThrow('decision');
    await decideAdvice(env, a.id, { decision: 'rejected' }, T0);
    expect(await listAdvice(env, 'bob', 2771, T0)).toEqual([]);
    expect((await listAdvice(env, 'amy', 2771, T0))[0]).toMatchObject({ decision: 'rejected' });
    await expect(rateAdvice(env, a.id, 'bob', { stars: 3 }, T0)).rejects.toThrow('找不到');
    // 管理員自己問的採用不給順幣
    const b = await askAdvice(env, { issue: 2771, question: '管理員問' }, T0, null, fake().ask, ok);
    expect(b.mine).toBe(true);
    expect(await decideAdvice(env, b.id, { decision: 'adopted' }, T0)).toEqual({ reward: 0 });
    expect(await removeAdvice(env, b.id, T0)).toBe(true);
    expect((await listAdvice(env, null, 2771, T0)).map((x) => x.id)).toEqual([a.id]);
    expect(await decideAdvice(env, 999, { decision: 'adopted' }, T0)).toBeNull();
  });
});
