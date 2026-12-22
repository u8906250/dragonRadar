import Anthropic from '@anthropic-ai/sdk';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import X from '../../web/public/earth3d/xinyi.json';
import { toLL } from '../../web/src/woof-land';
import items from '../migrations/0046_report_rewards.sql?raw';
import wishes from '../migrations/0048_wishes.sql?raw';
import builds from '../migrations/0073_woof_builds.sql?raw';
import builder from '../migrations/0075_woof_builder.sql?raw';
import coins from '../migrations/0076_woof_builder_coins.sql?raw';
import civic from '../migrations/0079_civic_proposals.sql?raw';
import { decideProposal, listProposals, rateProposal } from '../src/civicProposals';
import type { Env } from '../src/env';
import { askBuilder, type Ask, builderState, type Check, CREATURE_EXAMPLE, PHOTO_WAIT, stepBuilder } from '../src/woofBuilder';
import { listBuilds, ownBuildAct } from '../src/woofbuilds';

/** 地球的市政小幫手（2026-12-22）：信義區行人遮陽傘 2514 */
const get = async (path: string): Promise<unknown> => (path === 'earth:xinyi.json' ? X : Promise.reject(new Error(`no ${path}`)));
const mf = new Miniflare({ modules: true, script: 'export default { fetch: () => new Response() }', d1Databases: ['DB'] });
let env: Env;
/** 審核（Workers AI）：照 verdict 回答 */
let verdict = 'none';
beforeAll(async () => {
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const tables = [
    'CREATE TABLE admin_push_subscriptions (endpoint TEXT, p256dh TEXT, auth TEXT)',
    'CREATE TABLE posts (id TEXT PRIMARY KEY, text TEXT, module TEXT)',
    'CREATE TABLE events (id INTEGER PRIMARY KEY, post_id TEXT, title TEXT, place_text TEXT, lat REAL, lng REAL, kind TEXT, merged_into INTEGER, extra TEXT)',
    'CREATE TABLE issue_updates (id INTEGER PRIMARY KEY, event_id INTEGER, post_id TEXT, place_key TEXT, status TEXT, title TEXT, posted_at INTEGER)',
  ];
  for (const sql of [items, wishes, builds, builder, coins, civic, ...tables]) for (const s of sql.replace(/^--.*$/gm, '').split(';')) if (s.trim()) await DB.prepare(s.trim()).run();
  const AI = { run: async () => ({ response: JSON.stringify({ category: verdict, reason: verdict === 'none' ? '' : '不行' }) }) };
  env = { DB, AI, AI_MODEL: '@cf/test/model' } as unknown as Env;
  await DB.prepare("INSERT INTO posts VALUES ('p1', '信義區行人遮陽傘一座 744 萬，醜又擋路', 'party'), ('p2', '大安區某條路的坑洞', 'party'), ('p3', '活動', 'current')").run();
  await DB.prepare(
    `INSERT INTO events VALUES (2514, 'p1', '信義區行人遮陽傘', '台北市信義區 遠雄金融中心南側', 25.0392, 121.5642, 'store', NULL, NULL), (2513, 'p2', '坑洞', '大安區', 25.027, 121.5474, 'store', NULL, NULL),
      (3000, 'p3', '活動', '市府', 25.0392, 121.5642, 'activity', NULL, NULL), (2772, 'p2', '沒寫地點的', '沒寫地點（先放在台北市政府）', 25.0375, 121.5637, 'store', NULL, '{"no_place":true}')`,
  ).run();
  await DB.prepare("INSERT INTO issue_updates VALUES (1, 2514, 'p1', 'x', 'approved', '行人遮陽傘補土已粉刷', 1765670400)").run();
}, 30_000);
afterAll(() => mf.dispose());
beforeEach(async () => {
  verdict = 'none';
  for (const t of ['woof_builds', 'woof_build_versions', 'woof_jobs', 'woof_photos', 'woof_spend', 'item_grants', 'civic_ratings', 'sqlite_sequence']) await env.DB.prepare(`DELETE FROM ${t}`).run();
});

const T0 = Date.UTC(2026, 11, 22, 4) / 1000;
/** 人站在傘的西邊 22 公尺、面向東 */
const [lat, lng] = toLL(431.5, -14);
const HERE = { lat, lng, heading: 90, world: 'earth', issue: 2514 };
const usage = (output: number): Anthropic.Usage => ({ input_tokens: 1000, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }) as Anthropic.Usage;
const use = (name: string, input: unknown, id = 'tu1'): unknown => ({ type: 'tool_use', id, name, input });
const says = (text: string): unknown => ({ type: 'text', text, citations: null });
type Reply = { content: unknown[] };
function fake(...replies: Reply[]): { ask: Ask; got: Anthropic.MessageParam[][]; worlds: unknown[] } {
  const got: Anthropic.MessageParam[][] = [];
  const worlds: unknown[] = [];
  return {
    got,
    worlds,
    ask: async (_, messages, world) => {
      got.push(JSON.parse(JSON.stringify(messages)));
      worlds.push(world);
      const r = replies.shift();
      if (!r) throw new Error('asked too many times');
      return { stop_reason: r.content.some((b) => (b as { type: string }).type === 'tool_use') ? 'tool_use' : 'end_turn', usage: usage(2000), ...r } as Awaited<ReturnType<Ask>>;
    },
  };
}
const post = (x: number): object => ({ s: 'box', at: [x, -2.5, 0], size: [0.3, 0.3, 3], rep: { n: 2, d: [0, 5, 0] } });
/** 傘西邊廣場上的花架（4 根柱子、屋頂） */
const shade = { name: '綠蔭花架', note: '鋼柱木格柵，爬藤植物遮陽。', at: [-24, 0], heading: 90, sections: { posts: [post(-2.5), post(2.5)], roof: [{ s: 'box', at: [0, 0, 3], size: [6, 6, 0.2], mat: 'wood' }] } };
const step = (ask: Ask, at = T0): Promise<number | null> => stepBuilder(env, () => at, ask, get);
const errorOf = (c: { got: Anthropic.MessageParam[][] }, i: number): Anthropic.ToolResultBlockParam => (c.got[i][c.got[i].length - 1].content as Anthropic.ToolResultBlockParam[])[0];
let given = 0;
const give = async (who: string, n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await env.DB.prepare("INSERT INTO item_grants (device_id, item, reason, created_at) VALUES (?, 'coin', ?, 0)").bind(who, `t:${given++}`).run();
};
const ok: Check = async () => null;

describe('地球的市政小幫手', { timeout: 30_000 }, () => {
  it('管理員請他：看得到問題、後續進度、現在畫了什麼和附近的街道；蓋好就公開，汪星看不到', async () => {
    const c = fake({ content: [use('put_build', shade)] }, { content: [says('在傘的西邊蓋了綠蔭花架。')] });
    await askBuilder(env, { text: '幫我想辦法讓這裡涼一點', ...HERE }, T0, null, get);
    expect(await step(c.ask)).toBe(PHOTO_WAIT);
    // 草稿：還沒公開
    expect((await listProposals(env, 'someone'))).toEqual([]);
    expect(await step(c.ask, T0 + PHOTO_WAIT)).toBeNull();
    expect(c.worlds).toEqual(['earth', 'earth']);
    const first = JSON.stringify(c.got[0][0]);
    for (const s of ['信義區行人遮陽傘', '744 萬', '行人遮陽傘補土已粉刷', '遠雄金融中心南側 2 座', 'The street within 60 m', 'face 90°']) expect(first).toContain(s);
    const s = await builderState(env, T0 + 100);
    expect(s.job).toMatchObject({ world: 'earth', issue: 2514, status: 'done', build: 1 });
    const [p] = await listProposals(env, 'someone', 2514);
    expect(p).toMatchObject({ id: 1, name: '綠蔭花架', public: true, issue: 2514, decision: null, replaces: true, stars: 0, votes: 0 });
    expect(await listProposals(env, 'someone', 2513)).toEqual([]);
    expect(await listBuilds(env, true)).toEqual([]);
  });

  it('只能蓋地球做得到的：生物、浮著、太遠、蓋進大樓都不行；提案一律取代現在的傘，可以蓋在傘的位置', async () => {
    const tries = [
      { ...shade, sections: { ...shade.sections, cat: [{ ...CREATURE_EXAMPLE, at: [5, 0, 0] }] } },
      { ...shade, sections: { ...shade.sections, cloud: [{ s: 'ball', at: [0, 0, 8], size: [2, 2, 1] }] } },
      { ...shade, at: [80, 0] },
      { ...shade, at: [0, 35] },
    ];
    const c = fake(...tries.map((t, i) => ({ content: [use('put_build', t, `t${i}`)] })), { content: [use('put_build', { ...shade, at: [0, 0] }, 'ok')] }, { content: [says('好')] });
    await askBuilder(env, { text: '把傘換掉', ...HERE }, T0, null, get);
    for (let i = 0; i < tries.length; i++) expect(await step(c.ask)).toBe(0);
    expect(await step(c.ask)).toBe(PHOTO_WAIT);
    const why = tries.map((_, i) => String(errorOf(c, i + 1).content));
    expect(why[0]).toContain('No creatures');
    expect(why[1]).toContain('cloud[0]');
    expect(why[2]).toContain('more than 60 m');
    expect(why[3]).toContain('inside a real building');
    expect(await step(c.ask, T0 + PHOTO_WAIT)).toBeNull();
    expect((await listProposals(env, null))[0]).toMatchObject({ replaces: true, public: true });
  });

  it('只收公民雷達、3D 走得到那一塊裡的市政問題', async () => {
    await expect(askBuilder(env, { text: '修好', ...HERE, issue: 2513 }, T0, null, get)).rejects.toThrow('找不到這則市政問題');
    await expect(askBuilder(env, { text: '修好', ...HERE, issue: 3000 }, T0, null, get)).rejects.toThrow('找不到這則市政問題');
  });

  it('別人用順幣請他：審核過才公開、評分一人一票可以改、自己的不能評；管理員不採用就收起來，決定了不能再改', async () => {
    await give('amy', 10);
    const c = fake({ content: [use('put_build', shade)] }, { content: [says('好')] });
    await askBuilder(env, { text: '種樹', ...HERE }, T0, 'amy', get, ok);
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    const [mine] = await listProposals(env, 'amy');
    expect(mine).toMatchObject({ public: true, mine: true });
    await expect(rateProposal(env, 1, 'amy', { stars: 5 }, T0)).rejects.toThrow('自己請小幫手提的');
    await expect(rateProposal(env, 1, 'bob', { stars: 6 }, T0)).rejects.toThrow('1 到 5');
    await rateProposal(env, 1, 'bob', { stars: 2 }, T0);
    await rateProposal(env, 1, 'bob', { stars: 4 }, T0);
    expect(await rateProposal(env, 1, 'cat', { stars: 5 }, T0)).toMatchObject({ stars: 4.5, votes: 2, myStars: 5 });
    expect((await listProposals(env, 'bob'))[0]).toMatchObject({ stars: 4.5, votes: 2, myStars: 4 });
    expect(await decideProposal(env, 1, { decision: 'rejected' }, T0)).toEqual({ reward: 0 });
    expect(await decideProposal(env, 99, { decision: 'rejected' }, T0)).toBeNull();
    expect(await listProposals(env, 'bob')).toEqual([]);
    expect((await listProposals(env, 'amy'))[0]).toMatchObject({ decision: 'rejected' });
    expect((await listProposals(env, null))[0]).toMatchObject({ decision: 'rejected', asked: true });
    expect(await ownBuildAct(env, 1, 'remove', 'amy', T0, get)).toBe('管理員已經決定了，不能再改');
    await give('amy', 10);
    await expect(askBuilder(env, { text: '改一下', ...HERE, build: 1 }, T0 + 200, 'amy', get, ok)).rejects.toThrow('管理員已經決定了');
    // 採用：給請他提的人 100 枚順幣，只給一次（取消再採用不會再給、也不收回）
    const coins = async (): Promise<number> => (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = 'amy' AND used_at IS NULL").first<{ n: number }>())!.n;
    const had = await coins();
    expect(await decideProposal(env, 1, { decision: 'adopted' }, T0)).toEqual({ reward: 100 });
    expect((await listProposals(env, 'bob'))[0]).toMatchObject({ decision: 'adopted' });
    expect(await coins()).toBe(had + 100);
    await decideProposal(env, 1, { decision: null }, T0);
    expect(await decideProposal(env, 1, { decision: 'adopted' }, T0)).toEqual({ reward: 0 });
    expect(await coins()).toBe(had + 100);
  });

  it('市政府裡面的（沒寫地點）：之後開放進去再請他蓋', async () => {
    await expect(askBuilder(env, { text: '想辦法', ...HERE, issue: 2772 }, T0, null, get)).rejects.toThrow('之後開放進去');
  });

  it('一般人一週提一個新提案、每個提案請他改 2 次（沒改成的不算），改別的提案要打開那一個', async () => {
    await give('amy', 80);
    const c = fake({ content: [use('put_build', shade)] }, { content: [says('好')] });
    await askBuilder(env, { text: '種樹', ...HERE }, T0, 'amy', get, ok);
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    const WEEK = 7 * 86_400;
    expect((await builderState(env, T0 + 100, 'amy')).nextProposal).toBe(T0 + WEEK);
    expect((await builderState(env, T0 + 100, null)).nextProposal).toBeUndefined();
    expect((await listProposals(env, 'amy'))[0]).toMatchObject({ editsLeft: 2 });
    expect((await listProposals(env, 'bob'))[0].editsLeft).toBeUndefined();
    await expect(askBuilder(env, { text: '再蓋一個', ...HERE }, T0 + 200, 'amy', get, ok)).rejects.toThrow('一週只能提一個新提案，12/29 12:00 以後可以再提');
    // 沒改成（他只回話）：不算
    const no = fake({ content: [says('這樣改不了')] });
    await askBuilder(env, { text: '改成飛起來', ...HERE, build: 1 }, T0 + 300, 'amy', get, ok);
    await step(no.ask, T0 + 300);
    expect((await listProposals(env, 'amy'))[0]).toMatchObject({ editsLeft: 2 });
    for (const [k, t] of [[1, T0 + 400], [2, T0 + 400 + PHOTO_WAIT * 2]]) {
      const e = fake({ content: [use('put_build', { id: 1, name: `綠蔭花架${k}` })] }, { content: [says('改好了')] });
      await askBuilder(env, { text: '改名字', ...HERE, build: 1 }, t, 'amy', get, ok);
      await step(e.ask, t);
      await step(e.ask, t + PHOTO_WAIT);
    }
    expect((await listProposals(env, 'amy'))[0]).toMatchObject({ name: '綠蔭花架2', editsLeft: 0 });
    await expect(askBuilder(env, { text: '再改', ...HERE, build: 1 }, T0 + 4000, 'amy', get, ok)).rejects.toThrow('每個提案只能請他改 2 次');
    // 一週後可以再提；這一次不能順便改上一個
    const d = fake({ content: [use('put_build', { id: 1, name: '偷改' })] }, { content: [says('好')] });
    await askBuilder(env, { text: '把上一個改掉', ...HERE }, T0 + WEEK + 1, 'amy', get, ok);
    await step(d.ask, T0 + WEEK + 1);
    await step(d.ask, T0 + WEEK + 2);
    expect(String(errorOf(d, 1).content)).toContain('for a new proposal');
    expect((await listProposals(env, 'amy'))[0].name).toBe('綠蔭花架2');
  });

  it('名字、說明沒通過審核：留草稿等管理員', async () => {
    await give('amy', 10);
    const c = fake({ content: [use('put_build', shade)] }, { content: [says('好')] });
    await askBuilder(env, { text: '種樹', ...HERE }, T0, 'amy', get, ok);
    verdict = 'attack';
    await step(c.ask);
    await step(c.ask, T0 + PHOTO_WAIT);
    expect(await listProposals(env, 'bob')).toEqual([]);
    expect((await listProposals(env, 'amy'))[0]).toMatchObject({ public: false });
  });
});
